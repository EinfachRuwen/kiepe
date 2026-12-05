// Baukasten für Apple-Kurzbefehle (.shortcut = Property List „WFWorkflow“).
//
// Aktionen, Parameter und Kodierungen folgen dem Format, das die Kurzbefehle-App selbst schreibt (iOS 15 bis 26).
// Abgeglichen mit dem freien Compiler Cherri (github.com/electrikmilk/cherri, GPL-2.0, nur als Nachschlagewerk
// genutzt, kein Code übernommen). Nur Aktionen, die es seit iOS 15 gibt.
//
// Kurz zum Format:
// - jede Aktion: { WFWorkflowActionIdentifier: 'is.workflow.actions.…', WFWorkflowActionParameters: {…} }
// - Ergebnisse einer Aktion bekommen eine UUID; andere Aktionen verweisen darauf ("ActionOutput")
// - Text mit Variablen: Zeichenkette mit U+FFFC an jeder Variablenstelle, dazu attachmentsByRange {"{pos, 1}": Verweis}
//   (pos zählt UTF-16-Einheiten, wie JavaScript-Strings)
// - Wenn / Menü: drei Aktionen (Anfang, Mitte, Ende) mit gleicher GroupingIdentifier und WFControlFlowMode 0/1/2
import { createHash } from 'node:crypto';

const OBJ = '￼';
const A = (id) => `is.workflow.actions.${id}`;

/** Verweis auf einen Wert (Aktionsergebnis, Variable, Kurzbefehl-Eingabe …). */
export class Ref {
  constructor(base, aggr = []) { this.base = base; this.aggr = aggr; }
  /** Wert eines Schlüssels, wenn der Wert ein Wörterbuch ist (z. B. die JSON-Antwort von Kiepe). */
  key(k) { return new Ref(this.base, [...this.aggr, { Type: 'WFDictionaryValueVariableAggrandizement', DictionaryKey: k }]); }
  /** als bestimmter Typ (z. B. WFStringContentItem für Text). */
  as(cls) { return new Ref(this.base, [...this.aggr, { Type: 'WFCoercionVariableAggrandizement', CoercionItemClass: cls }]); }
  /** Eigenschaft eines Inhalts (z. B. 'Name' eines Kontakts). */
  prop(name) { return new Ref(this.base, [...this.aggr, { Type: 'WFPropertyVariableAggrandizement', PropertyName: name }]); }
  value() { return this.aggr.length ? { ...this.base, Aggrandizements: this.aggr } : { ...this.base }; }
}

export const input = new Ref({ Type: 'ExtensionInput' });
export const clipboard = new Ref({ Type: 'Clipboard' });
export const currentDate = new Ref({ Type: 'CurrentDate' });
export const v = (name) => new Ref({ Type: 'Variable', VariableName: name });

/** Text mit eingebetteten Verweisen: txt`Hallo ${v('Name')}` oder txt('a', ref, 'b'). */
export function txt(...parts) {
  if (Array.isArray(parts[0]) && parts[0].raw) {
    const [strings, ...vals] = parts;
    parts = strings.flatMap((s, i) => (i < vals.length ? [s, vals[i]] : [s]));
  }
  let string = '';
  const attachments = {};
  for (const p of parts) {
    if (p instanceof Ref) { attachments[`{${string.length}, 1}`] = p.value(); string += OBJ; }
    else if (p !== undefined && p !== null) string += String(p);
  }
  if (!Object.keys(attachments).length) return string;
  return { Value: { string, attachmentsByRange: attachments }, WFSerializationType: 'WFTextTokenString' };
}
/** Text als Wert mit Serialisierung (in Wörterbüchern nötig, auch ohne Variablen). */
function tokenString(x) {
  const t = typeof x === 'string' || x instanceof Ref ? txt(x) : x;
  return typeof t === 'string' ? { Value: { string: t }, WFSerializationType: 'WFTextTokenString' } : t;
}
/** Der Ordner „Kurzbefehle“ in iCloud Drive (bzw. auf dem Gerät). */
export const SHORTCUTS_FOLDER = { fileLocation: { WFFileLocationType: 'Shortcuts', relativeSubpath: '', appContainerBundleIdentifier: 'com.apple.shortcuts' }, filename: 'Documents', displayName: 'Shortcuts' };
const attachment = (ref) => ({ Value: ref.value(), WFSerializationType: 'WFTextTokenAttachment' });

/** Wörterbuch-Parameter (JSON-Körper, Kopfzeilen). Werte: Text/Verweis/txt(…) oder true/false. */
export function dict(obj) {
  const items = Object.entries(obj).filter(([, val]) => val !== undefined).map(([k, val]) => {
    const WFKey = { Value: { string: k }, WFSerializationType: 'WFTextTokenString' };
    if (typeof val === 'boolean') return { WFItemType: 4, WFKey, WFValue: { Value: val, WFSerializationType: 'WFNumberSubstitutableState' } };
    return { WFItemType: 0, WFKey, WFValue: tokenString(val) };
  });
  return { Value: { WFDictionaryFieldValueItems: items }, WFSerializationType: 'WFDictionaryFieldValue' };
}

/** Bedingungen der Aktion „Wenn“ (Zahlen wie in der Kurzbefehle-App). */
export const COND = { is: 4, isNot: 5, beginsWith: 8, contains: 99, any: 100, empty: 101 };
/** Bedingungen, die mit Text vergleichen */
export const TEXT_CONDS = [4, 5, 8, 99];

export class Shortcut {
  constructor(name, opts = {}) {
    this.name = name;
    this.actions = [];
    this.n = 0;
    this.opts = opts;
    this.usesInput = false;
    this.questions = [];
  }
  /**
   * Text, den die Kurzbefehle-App beim Hinzufügen einmal abfragt („Kurzbefehl einrichten“) und dann fest im
   * Kurzbefehl behält (WFWorkflowImportQuestions). Ergebnis: Verweis auf den Text.
   */
  question(prompt, name = 'Text') {
    const index = this.actions.length;
    const ref = this.text('', name);
    this.questions.push({ ActionIndex: index, Category: 'Parameter', ParameterKey: 'WFTextActionText', Text: prompt, DefaultValue: '' });
    return ref;
  }
  uuid(salt = '') {
    const h = createHash('sha1').update(`${this.name}\u0000${this.n++}\u0000${salt}`).digest('hex').toUpperCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-A${h.slice(17, 20)}-${h.slice(20, 32)}`;
  }
  /** Aktion anhängen; mit name bekommt sie eine UUID und liefert einen Verweis auf ihr Ergebnis. */
  act(id, params = {}, name) {
    const p = { ...params };
    let ref;
    if (name) {
      const uuid = this.uuid(id);
      p.UUID = uuid;
      ref = new Ref({ Type: 'ActionOutput', OutputUUID: uuid, OutputName: name });
    }
    const s = JSON.stringify(p);
    if (s.includes('"ExtensionInput"')) this.usesInput = true;
    this.actions.push({ WFWorkflowActionIdentifier: id.includes('.') && id.split('.').length > 3 ? id : A(id), WFWorkflowActionParameters: p });
    return ref;
  }

  // ---------- Grundlagen ----------
  comment(text) { this.act('comment', { WFCommentActionText: text }); }
  text(t, name = 'Text') { return this.act('gettext', { WFTextActionText: txt(...[].concat(t)) }, name); }
  set(name, ref) { this.act('setvariable', { WFVariableName: name, WFInput: attachment(ref) }); return v(name); }
  /** Text in eine Variable schreiben (über eine Text-Aktion). */
  setText(name, ...parts) { return this.set(name, this.text(parts)); }
  stop() { this.act('exit'); }
  /** Wert aus einem Wörterbuch mit berechnetem Schlüssel („Wörterbuchwert abrufen“). */
  getValue(dictRef, ...key) { return this.act('getvalueforkey', { WFInput: attachment(dictRef), WFGetDictionaryValueType: 'Value', WFDictionaryKey: txt(...key) }, 'Dictionary Value'); }
  dictionary(ref) { return this.act('detect.dictionary', { WFInput: attachment(ref) }, 'Dictionary'); }
  typeOf(ref) { return this.act('getitemtype', { WFInput: attachment(ref) }, 'Type'); }
  urls(ref) { return this.act('detect.link', { WFInput: txt(ref) }, 'URLs'); }
  join(ref) { return this.act('text.combine', { text: attachment(ref), WFTextSeparator: 'New Lines', 'Show-text': true }, 'Combined Text'); }
  /** Text ersetzen, find als regulärer Ausdruck. */
  replace(ref, find, replacement = '') {
    return this.act('text.replace', { WFInput: txt(ref), WFReplaceTextFind: find, WFReplaceTextReplace: replacement, WFReplaceTextRegularExpression: true, WFReplaceTextCaseSensitive: false }, 'Updated Text');
  }
  urlEncode(ref) { return this.act('urlencode', { WFInput: txt(ref), WFEncodeMode: 'Encode' }, 'URL Encoded Text'); }
  base64(ref) { return this.act('base64encode', { WFInput: attachment(ref), WFEncodeMode: 'Encode', WFBase64LineBreakMode: 'None' }, 'Base64 Encoded'); }
  pdfText(ref) { return this.act('gettextfrompdf', { WFInput: attachment(ref), WFGetTextFromPDFTextType: 'Text', WFCombinePages: true }, 'Text from PDF'); }
  /** Foto verkleinern (längste Seite) und als JPEG ohne Metadaten. */
  jpeg(ref, edge = 2000) {
    const small = this.act('image.resize', { WFImage: attachment(ref), WFImageResizeKey: 'Longest Edge', WFImageResizeLength: String(edge) }, 'Resized Image');
    return this.act('image.convert', { WFInput: attachment(small), WFImageFormat: 'JPEG', WFImageCompressionQuality: 0.75, WFImagePreserveMetadata: false }, 'Converted Image');
  }
  takePhoto() { return this.act('takephoto', { WFCameraCaptureShowPreview: true, WFPhotoCount: 1, WFCameraCaptureDevice: 'Back' }, 'Photo'); }
  today() { return this.act('format.date', { WFDate: attachment(currentDate), WFDateFormatStyle: 'Custom', WFTimeFormatStyle: 'None', WFDateFormat: 'yyyy-MM-dd' }, 'Formatted Date'); }
  clipboard() { return this.act('getclipboard', {}, 'Clipboard'); }
  setClipboard(ref) { this.act('setclipboard', { WFInput: attachment(ref), WFLocalOnly: true }); }

  // ---------- Dateien (Ordner „Kurzbefehle“ in iCloud Drive bzw. auf dem Gerät) ----------
  // Beide Aktionen brauchen den Ordner als Parameter (WFFile bzw. WFFolder). Fehlt er, bricht der Kurzbefehl ab:
  // auf dem iPhone mit „Wähle einen Wert für jeden Parameter in dieser Aktion“, auf dem Mac mit „the selected
  // location doesn't exist“ (beides auf echten Geräten gesehen). Ordner wie von der App geschrieben, ohne die
  // gerätespezifischen Kennungen (fileProviderDomainID, crossDeviceItemID).
  getFile(path) { return this.act('documentpicker.open', { WFFile: SHORTCUTS_FOLDER, WFGetFilePath: tokenString(path), WFFileErrorIfNotFound: false, WFShowFilePicker: false }, 'File'); }
  saveFile(ref, path) { this.act('documentpicker.save', { WFFolder: SHORTCUTS_FOLDER, WFInput: attachment(ref), WFAskWhereToSave: false, WFFileDestinationPath: tokenString(path), WFSaveFileOverwrite: true }, 'Saved File'); }

  // ---------- Ein- und Ausgabe ----------
  ask(prompt, { def, type = 'Text' } = {}) {
    return this.act('ask', { WFAskActionPrompt: txt(...[].concat(prompt)), WFInputType: type, ...(def !== undefined ? { WFAskActionDefaultAnswer: txt(...[].concat(def)) } : {}), WFAllowsMultilineText: false }, 'Provided Input');
  }
  /** Einem Inhalt einen Namen (mit Endung) geben, z. B. Text → „Kiepe.vcf“. */
  setName(ref, name) { return this.act('setitemname', { WFInput: attachment(ref), WFName: txt(...[].concat(name)), WFDontIncludeFileExtension: false }, 'Renamed Item'); }
  /**
   * Auswahl aus Karten: vCard-Text → „Kiepe.vcf“ → als Kontakte wählen (Symbol, Titel, Unterzeile).
   * Ergebnis: gewählte Karte(n); als Text (.as(TEXT)) ist das ihr Name.
   */
  chooseCards(vcardRef, prompt, multiple = false) {
    const f = this.setName(this.text([vcardRef], 'Karten'), 'Kiepe.vcf');
    return this.chooseList(f.as(CLS.contact), prompt, multiple);
  }
  chooseList(ref, prompt, multiple = false) {
    return this.act('choosefromlist', { WFInput: attachment(ref), WFChooseFromListActionPrompt: txt(...[].concat(prompt)), WFChooseFromListActionSelectMultiple: multiple, ...(multiple ? { WFChooseFromListActionSelectAll: false } : {}) }, 'Chosen Item');
  }
  alert(message, title) {
    this.act('alert', { WFAlertActionMessage: txt(...[].concat(message)), ...(title ? { WFAlertActionTitle: txt(...[].concat(title)) } : {}), WFAlertActionCancelButtonShown: false });
  }
  notify(body, title = 'Kiepe') {
    this.act('notification', { WFNotificationActionBody: txt(...[].concat(body)), WFNotificationActionTitle: txt(...[].concat(title)), WFNotificationActionSound: false });
  }
  /** „Ergebnis anzeigen“: Siri liest es vor, in der App erscheint es als Karte. */
  show(t) { this.act('showresult', { Text: txt(...[].concat(t)) }); }
  speak(t) { this.act('speaktext', { WFText: txt(...[].concat(t)), WFSpeakTextWait: true }); }
  openUrl(...parts) { this.act('openurl', { WFInput: txt(...parts), 'Show-WFInput': true }); }
  share(ref) { this.act('share', { WFInput: attachment(ref) }); }

  /** Webabfrage. Für JSON-Körper body als Objekt (Werte: Text, Verweis, txt, Boolean). */
  request(url, { method = 'GET', headers = {}, body } = {}) {
    const p = { WFURL: txt(...[].concat(url)), WFHTTPMethod: method, ShowHeaders: true, WFHTTPHeaders: dict(headers) };
    if (body) { p.WFHTTPBodyType = 'JSON'; p.WFJSONValues = dict(body); }
    return this.act('downloadurl', p, 'Contents of URL');
  }

  // ---------- Ablauf ----------
  /** Wenn ref <cond> [wert] … sonst … */
  if(ref, cond, value, then, otherwise) {
    // Textvergleich auf einem nachgeschlagenen Wörterbuchwert: die App kennt dessen Typ nicht und verlangt dann ein
    // anderes Vergleichsfeld („Wähle einen Wert für jeden Parameter“, auf dem Mac nachgestellt) → erst in Text umwandeln
    if (TEXT_CONDS.includes(COND[cond]) && ref.base.Type === 'ActionOutput' && ref.base.OutputName === 'Dictionary Value' && !ref.aggr.length) ref = ref.as(CLS.text);
    // dasselbe für Schlüssel einer Antwort (antwort.key('state')): Wert erst über eine Text-Aktion als Text holen
    if (TEXT_CONDS.includes(COND[cond]) && ref.aggr.some((a) => a.Type === 'WFDictionaryValueVariableAggrandizement')) ref = this.text([ref]);
    const g = this.uuid('if');
    const start = { GroupingIdentifier: g, WFControlFlowMode: 0, WFCondition: COND[cond], WFInput: { Type: 'Variable', Variable: attachment(ref) } };
    if (value !== undefined && value !== null) start.WFConditionalActionString = txt(...[].concat(value));
    this.act('conditional', start);
    then();
    if (otherwise) { this.act('conditional', { GroupingIdentifier: g, WFControlFlowMode: 1 }); otherwise(); }
    this.act('conditional', { GroupingIdentifier: g, WFControlFlowMode: 2 }, 'If Result');
  }
  /** Menü: cases = [[Titel, () => {…}], …] */
  menu(prompt, cases) {
    const g = this.uuid('menu');
    const titles = cases.map(([t]) => t);
    this.act('choosefrommenu', { GroupingIdentifier: g, WFControlFlowMode: 0, WFMenuPrompt: txt(...[].concat(prompt)), WFMenuItems: titles });
    for (const [title, fn] of cases) {
      this.act('choosefrommenu', { GroupingIdentifier: g, WFControlFlowMode: 1, WFMenuItemTitle: title });
      fn();
    }
    this.act('choosefrommenu', { GroupingIdentifier: g, WFControlFlowMode: 2 }, 'Menu Result');
  }

  /** Die fertige Property List. */
  plist() {
    const o = this.opts;
    return {
      WFWorkflowMinimumClientVersion: 900,
      WFWorkflowMinimumClientVersionString: '900',
      WFWorkflowClientVersion: '2106.0.3',
      WFWorkflowIcon: { WFWorkflowIconStartColor: o.color ?? 4292093695, WFWorkflowIconGlyphNumber: o.glyph ?? 59828 },
      WFWorkflowImportQuestions: this.questions,
      WFWorkflowTypes: o.types ?? [],
      WFQuickActionSurfaces: [],
      WFWorkflowInputContentItemClasses: o.inputs ?? [],
      WFWorkflowOutputContentItemClasses: [],
      WFWorkflowHasShortcutInputVariables: this.usesInput,
      WFWorkflowHasOutputFallback: false,
      ...(o.noInput ? { WFWorkflowNoInputBehavior: o.noInput } : {}),
      WFWorkflowActions: this.actions,
    };
  }
}

// ---------- XML-Property-List ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function node(x, ind) {
  const pad = '\t'.repeat(ind);
  if (x === true) return `${pad}<true/>`;
  if (x === false) return `${pad}<false/>`;
  if (typeof x === 'number') return Number.isInteger(x) ? `${pad}<integer>${x}</integer>` : `${pad}<real>${x}</real>`;
  if (typeof x === 'string') return `${pad}<string>${esc(x)}</string>`;
  if (Array.isArray(x)) return x.length ? `${pad}<array>\n${x.map((y) => node(y, ind + 1)).join('\n')}\n${pad}</array>` : `${pad}<array/>`;
  if (x && typeof x === 'object') {
    const keys = Object.keys(x).filter((k) => x[k] !== undefined);
    if (!keys.length) return `${pad}<dict/>`;
    return `${pad}<dict>\n${keys.map((k) => `${pad}\t<key>${esc(k)}</key>\n${node(x[k], ind + 1)}`).join('\n')}\n${pad}</dict>`;
  }
  throw new Error(`Wert nicht darstellbar: ${x}`);
}
export const toPlist = (obj) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${node(obj, 0)}\n</plist>\n`;

/** Farben (WFWorkflowIconStartColor) und Symbole (WFWorkflowIconGlyphNumber), die es seit iOS 13 gibt. */
export const COLOR = { red: 4282601983, orange: 4271458815, yellow: 4274264319, green: 4292093695, teal: 431817727, lightblue: 1440408063, blue: 463140863, violet: 2071128575, pink: 3980825855, gray: 3031607807 };
export const GLYPH = { cart: 59828, utensils: 59863, list: 59445, book: 59465, document: 59726, euro: 59448, walking: 59812, sun: 59845, check: 59690, text: 61465 };
/** Eingabetypen fürs Teilen-Menü */
export const CLS = { contact: 'WFContactContentItem', url: 'WFURLContentItem', text: 'WFStringContentItem', rich: 'WFRichTextContentItem', web: 'WFSafariWebPageContentItem', pdf: 'WFPDFContentItem', image: 'WFImageContentItem', file: 'WFGenericFileContentItem', article: 'WFArticleContentItem' };
