// Ein kleiner Nachbau der Kurzbefehle-App für Tests: führt die Aktionen eines erzeugten Kurzbefehls
// (scripts/shortcuts/definitions.mjs) der Reihe nach aus. Webabfragen gehen an den echten Worker, Antworten auf
// Fragen und Menüs kommen aus einem Drehbuch. So lassen sich ganze Abläufe (Einrichten, Teilen, Liste, Rezepte)
// prüfen, ohne iPhone.
type Action = { WFWorkflowActionIdentifier: string; WFWorkflowActionParameters: Record<string, any> };

export interface SimInput { type: 'Text' | 'URL' | 'PDF' | 'Image' | 'Safari web page'; text?: string; bytes?: Uint8Array; pdfText?: string }
export interface SimEnv {
  fetch: (req: Request) => Promise<Response>;
  files: Map<string, string>;
  clipboard?: string;
  /** Antworten für Fragen, Menüs und Auswahllisten, in Reihenfolge */
  answers?: Array<string | string[]>;
  photo?: Uint8Array;
}
export interface SimResult { shown: Array<{ kind: string; text: string; title?: string }>; opened: string[]; requests: Array<{ method: string; url: string; body?: any }>; shared: string[]; /** gezeigte Auswahllisten (Karten mit Unterzeile) */ lists: Array<{ prompt: string; items: Array<{ name: string; sub?: string; photo?: boolean }> }> }

const OBJ = '￼';
const short = (a: Action) => a.WFWorkflowActionIdentifier.replace(/^is\.workflow\.actions\./, '');
const b64 = (bytes: Uint8Array) => { let s = ''; bytes.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };

/**
 * Kurzbefehl „hinzufügen“ wie die Kurzbefehle-App: Antworten auf die Einrichtungsfragen (WFWorkflowImportQuestions)
 * werden in die jeweilige Aktion geschrieben. Ergebnis: die Aktionen des eingerichteten Kurzbefehls.
 */
export function install(plist: { WFWorkflowActions: Action[]; WFWorkflowImportQuestions: Array<{ ActionIndex: number; ParameterKey: string }> }, answers: string[]): Action[] {
  const actions: Action[] = JSON.parse(JSON.stringify(plist.WFWorkflowActions));
  plist.WFWorkflowImportQuestions.forEach((q, i) => {
    const a = actions[q.ActionIndex];
    if (!a || !(q.ParameterKey in a.WFWorkflowActionParameters)) throw new Error(`Einrichtungsfrage ${i} zeigt ins Leere`);
    a.WFWorkflowActionParameters[q.ParameterKey] = answers[i] ?? '';
  });
  return actions;
}

/** Parameter, ohne die eine Aktion nicht läuft (so wie die Kurzbefehle-App sie selbst immer schreibt). */
export const REQUIRED: Record<string, string[]> = {
  'documentpicker.open': ['WFFile', 'WFGetFilePath'],
  'documentpicker.save': ['WFFolder', 'WFInput', 'WFFileDestinationPath'],
  setvariable: ['WFVariableName', 'WFInput'], gettext: ['WFTextActionText'], 'detect.dictionary': ['WFInput'], getitemtype: ['WFInput'],
  'detect.link': ['WFInput'], 'text.combine': ['text'], 'text.replace': ['WFInput', 'WFReplaceTextFind'], urlencode: ['WFInput'],
  base64encode: ['WFInput'], gettextfrompdf: ['WFInput'], 'image.resize': ['WFImage'], 'image.convert': ['WFInput', 'WFImageFormat'],
  'format.date': ['WFDate'], setclipboard: ['WFInput'], choosefromlist: ['WFInput'], alert: ['WFAlertActionMessage'],
  notification: ['WFNotificationActionBody'], showresult: ['Text'], speaktext: ['WFText'], openurl: ['WFInput'], share: ['WFInput'],
  downloadurl: ['WFURL', 'WFHTTPMethod'], ask: ['WFAskActionPrompt'],
  setitemname: ['WFInput', 'WFName'], getvalueforkey: ['WFInput', 'WFDictionaryKey'],
};

/** Eine Karte aus „Kiepe.vcf“ (so wie die Kurzbefehle-App sie als Kontakt zeigt). */
export interface SimCard { __contact: string; sub: string; photo: boolean }
const unescape = (s: string) => s.replace(/\\([\\,;])/g, '$1');
/** vCard-Text → Karten (wie „Als Kontakte“). Wirft bei kaputten Karten, wie die App sie nicht anzeigen würde. */
export function parseCards(text: string): SimCard[] {
  const blocks = text.split(/^BEGIN:VCARD$/m).slice(1);
  if (!blocks.length) throw new Error('Keine Karten im vCard-Text');
  return blocks.map((b) => {
    if (!/^END:VCARD$/m.test(b)) throw new Error('Karte ohne END:VCARD');
    const field = (k: string) => b.match(new RegExp(`^${k}(?:;[^:\\n]*)?:(.*)$`, 'm'))?.[1];
    const n = field('N');
    const fn = field('FN');
    if (n === undefined || fn === undefined) throw new Error(`Karte ohne N/FN: ${b.slice(0, 80)}`);
    const name = unescape(fn);
    if (unescape(n.replace(/;;;;$/, '')) !== name) throw new Error(`N und FN passen nicht: ${n} / ${fn}`);
    return { __contact: name, sub: unescape((field('ORG') ?? '').replace(/;$/, '')), photo: /^PHOTO;ENCODING=b/m.test(b) };
  });
}
export function missingParams(a: Action): string[] {
  const id = short(a);
  const p = a.WFWorkflowActionParameters;
  const need = [...(REQUIRED[id] ?? [])];
  if (id === 'conditional' && p.WFControlFlowMode === 0) {
    need.push('WFInput', 'WFCondition', ...([4, 5, 8, 99].includes(p.WFCondition) ? ['WFConditionalActionString'] : []));
    // Textvergleich auf rohem „Wörterbuchwert“: auf dem Mac nachgestellt → „Wähle einen Wert für jeden Parameter“
    const r = p.WFInput?.Variable?.Value;
    if ([4, 5, 8, 99].includes(p.WFCondition) && r?.Type === 'ActionOutput' && r.OutputName === 'Dictionary Value' && !r.Aggrandizements?.length) return ['WFInput: Wörterbuchwert erst in Text umwandeln'];
    // ebenso ein Schlüssel einer Antwort (Wörterbuchwert über Variable): auf dem Mac „Wähle einen Wert…“ vor jeder Anzeige
    if ([4, 5, 8, 99].includes(p.WFCondition) && r?.Aggrandizements?.some((x: any) => x.Type === 'WFDictionaryValueVariableAggrandizement')) return ['WFInput: Wörterbuchwert erst als Text holen'];
  }
  if (id === 'choosefrommenu' && p.WFControlFlowMode === 0) need.push('WFMenuItems');
  if (id === 'choosefrommenu' && p.WFControlFlowMode === 1) need.push('WFMenuItemTitle');
  if (id === 'documentpicker.save' && p.WFAskWhereToSave !== false) return ['WFAskWhereToSave: false'];
  if (id === 'documentpicker.open' && p.WFShowFilePicker !== false) return ['WFShowFilePicker: false'];
  // leere Text-Aktion ist erlaubt (die Einrichtungsfrage füllt sie beim Hinzufügen; ohne Antwort bleibt sie leer)
  return need.filter((k) => p[k] === undefined || p[k] === null || (p[k] === '' && !(id === 'gettext' && k === 'WFTextActionText')));
}

export async function runShortcut(actions: Action[], env: SimEnv, input?: SimInput): Promise<SimResult> {
  const out = new Map<string, unknown>();
  const vars = new Map<string, unknown>();
  const res: SimResult = { shown: [], opened: [], requests: [], shared: [], lists: [] };
  const answers = [...(env.answers ?? [])];
  const next = (what: string) => {
    if (!answers.length) throw new Error(`Keine Antwort mehr für: ${what}`);
    return answers.shift()!;
  };

  // Blöcke: Anfang → Mitte(n) → Ende
  const groups = new Map<string, number[]>();
  actions.forEach((a, i) => {
    const g = a.WFWorkflowActionParameters.GroupingIdentifier;
    if (g) groups.set(g, [...(groups.get(g) ?? []), i]);
  });

  const inputValue = () => input ? (input.type === 'PDF' || input.type === 'Image' ? { __file: input } : input.text ?? '') : null;
  const deref = (r: any): unknown => {
    let val: any;
    if (r.Type === 'ActionOutput') { if (!out.has(r.OutputUUID)) throw new Error(`Ergebnis fehlt: ${r.OutputName}`); val = out.get(r.OutputUUID); }
    else if (r.Type === 'Variable') val = vars.get(r.VariableName);
    else if (r.Type === 'ExtensionInput') val = inputValue();
    else if (r.Type === 'Clipboard') val = env.clipboard ?? '';
    else if (r.Type === 'CurrentDate') val = new Date('2026-12-07T10:00:00Z');
    else throw new Error(`unbekannter Verweis ${r.Type}`);
    for (const ag of r.Aggrandizements ?? []) {
      if (ag.Type === 'WFDictionaryValueVariableAggrandizement') val = val && typeof val === 'object' ? (val as any)[ag.DictionaryKey] : undefined;
      else if (ag.Type === 'WFCoercionVariableAggrandizement' && ag.CoercionItemClass === 'WFContactContentItem') {
        if (!val || !(val as any).__named?.endsWith('.vcf')) throw new Error('Als Kontakte nur aus einer .vcf-Datei');
        val = parseCards(asText((val as any).value));
      } else if (ag.Type === 'WFCoercionVariableAggrandizement' && ag.CoercionItemClass === 'WFStringContentItem') val = asText(val);
      else if (ag.Type === 'WFPropertyVariableAggrandizement' && ag.PropertyName === 'Name') val = Array.isArray(val) ? val.map((x: any) => x?.__contact ?? x?.__named ?? '') : (val as any)?.__contact ?? (val as any)?.__named ?? '';
      else throw new Error(`Umwandlung ${ag.Type} kann der Simulator nicht`);
    }
    return val;
  };
  const asText = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    if (Array.isArray(val)) return val.map(asText).join('\n');
    if (val instanceof Date) return val.toISOString();
    if (typeof val === 'object' && (val as any).__contact !== undefined) return (val as any).__contact;
    if (typeof val === 'object' && (val as any).__named !== undefined) return asText((val as any).value);
    if (typeof val === 'object') return (val as any).__file ? ((val as any).__file.text ?? '') : JSON.stringify(val);
    return String(val);
  };
  const text = (p: any): string => {
    if (p === undefined || p === null) return '';
    if (typeof p === 'string') return p;
    if (p.WFSerializationType === 'WFTextTokenAttachment') return asText(deref(p.Value));
    if (p.WFSerializationType === 'WFTextTokenString') {
      const s: string = p.Value.string;
      const at = p.Value.attachmentsByRange ?? {};
      let o = '';
      for (let i = 0; i < s.length; i++) o += s[i] === OBJ ? asText(deref(at[`{${i}, 1}`])) : s[i];
      return o;
    }
    throw new Error(`Text nicht lesbar: ${JSON.stringify(p).slice(0, 100)}`);
  };
  const value = (p: any): unknown => p?.WFSerializationType === 'WFTextTokenAttachment' ? deref(p.Value) : text(p);
  const dict = (p: any) => Object.fromEntries((p?.Value?.WFDictionaryFieldValueItems ?? []).map((it: any) => [it.WFKey.Value.string, it.WFItemType === 4 ? it.WFValue.Value : text(it.WFValue)]));
  const hasValue = (val: unknown) => !(val === null || val === undefined || val === '' || (Array.isArray(val) && !val.length));

  let i = 0;
  let steps = 0;
  const jumpToEnd = (g: string) => { const idx = groups.get(g)!; i = idx[idx.length - 1]; };
  while (i < actions.length) {
    if (++steps > 5000) throw new Error('Endlosschleife?');
    const a = actions[i];
    const p = a.WFWorkflowActionParameters;
    const id = short(a);
    let result: unknown;
    // wie die Kurzbefehle-App: fehlt ein Pflichtparameter, bricht der Kurzbefehl ab
    const missing = missingParams(a);
    if (missing.length) throw new Error(`Wähle einen Wert für jeden Parameter in dieser Aktion: ${id} (${missing.join(', ')})`);
    switch (id) {
      case 'comment': break;
      case 'documentpicker.open': result = env.files.get(text(p.WFGetFilePath)) ?? null; break;
      case 'documentpicker.save': env.files.set(text(p.WFFileDestinationPath), asText(value(p.WFInput))); result = text(p.WFFileDestinationPath); break;
      case 'detect.dictionary': {
        const val = value(p.WFInput);
        if (val && typeof val === 'object' && !(val as any).__file) result = val;
        else { try { result = JSON.parse(asText(val)); } catch { result = {}; } }
        break;
      }
      case 'setvariable': vars.set(p.WFVariableName, value(p.WFInput)); break;
      case 'gettext': result = text(p.WFTextActionText); break;
      case 'getitemtype': { const val = value(p.WFInput) as any; result = val?.__file ? val.__file.type : input && val === inputValue() ? input.type : 'Text'; break; }
      case 'detect.link': result = [...text(p.WFInput).matchAll(/https?:\/\/\S+/g)].map((m) => m[0]); break;
      case 'text.combine': { const val = value(p.text); result = Array.isArray(val) ? val.map(asText).join('\n') : asText(val); break; }
      case 'text.replace': result = text(p.WFInput).replace(new RegExp(p.WFReplaceTextFind, p.WFReplaceTextCaseSensitive ? 'g' : 'gi'), p.WFReplaceTextReplace ?? ''); break;
      case 'urlencode': result = encodeURIComponent(text(p.WFInput)); break;
      case 'base64encode': { const val = value(p.WFInput) as any; result = val?.__file ? b64(val.__file.bytes) : val?.__photo ? b64(val.__photo) : btoa(unescape(encodeURIComponent(asText(val)))); break; }
      case 'gettextfrompdf': { const val = value(p.WFInput) as any; result = val?.__file?.pdfText ?? ''; break; }
      case 'image.resize': case 'image.convert': result = value(p.WFImage ?? p.WFInput); break;
      case 'takephoto': result = { __photo: env.photo ?? new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) }; break;
      case 'format.date': result = '2026-12-07'; break;
      case 'getclipboard': result = env.clipboard ?? ''; break;
      case 'setclipboard': env.clipboard = asText(value(p.WFInput)); break;
      case 'ask': { const ans = next(`Frage „${text(p.WFAskActionPrompt)}“`); result = ans; break; }
      case 'choosefromlist': {
        const list = value(p.WFInput);
        if (!Array.isArray(list) || !list.length) throw new Error(`Auswahlliste leer: ${text(p.WFChooseFromListActionPrompt)}`);
        const prompt = text(p.WFChooseFromListActionPrompt);
        const names = list.map(asText);
        res.lists.push({ prompt, items: list.map((x: any) => (x?.__contact !== undefined ? { name: x.__contact, sub: x.sub, photo: x.photo } : { name: asText(x) })) });
        const ans = next(`Auswahl „${prompt}“ (${names.join(' | ')})`);
        const pickOne = (x: string) => {
          let k = names.indexOf(x);
          if (k < 0) { const ks = names.flatMap((n, j) => (n.includes(x) ? [j] : [])); if (ks.length === 1) k = ks[0]; }
          if (k < 0) throw new Error(`„${x}“ steht nicht zur Auswahl: ${names.join(', ')}`);
          return list[k];
        };
        const picked = [].concat(ans as any).map(pickOne);
        result = p.WFChooseFromListActionSelectMultiple ? picked : picked[0];
        break;
      }
      case 'setitemname': result = { __named: text(p.WFName), value: value(p.WFInput) }; break;
      case 'getvalueforkey': { const d = value(p.WFInput) as any; result = d && typeof d === 'object' ? d[text(p.WFDictionaryKey)] : undefined; break; }
      case 'alert': res.shown.push({ kind: 'alert', text: text(p.WFAlertActionMessage), title: text(p.WFAlertActionTitle) }); break;
      case 'notification': res.shown.push({ kind: 'notification', text: text(p.WFNotificationActionBody) }); break;
      case 'showresult': res.shown.push({ kind: 'result', text: text(p.Text) }); break;
      case 'speaktext': res.shown.push({ kind: 'speak', text: text(p.WFText) }); break;
      case 'openurl': res.opened.push(text(p.WFInput)); break;
      case 'share': res.shared.push(asText(value(p.WFInput))); break;
      case 'exit': return res;
      case 'downloadurl': {
        const url = text(p.WFURL);
        const headers = dict(p.WFHTTPHeaders);
        let body: any;
        if (p.WFHTTPBodyType === 'JSON') { body = dict(p.WFJSONValues); headers['content-type'] = 'application/json'; }
        res.requests.push({ method: p.WFHTTPMethod, url, body });
        const r = await env.fetch(new Request(url, { method: p.WFHTTPMethod, headers, body: body ? JSON.stringify(body) : undefined }));
        const t = await r.text();
        try { result = JSON.parse(t); } catch { result = t; }
        break;
      }
      case 'conditional': {
        if (p.WFControlFlowMode === 0) {
          const val = deref(p.WFInput.Variable.Value);
          const s = asText(val).toLowerCase();
          const cmp = p.WFConditionalActionString !== undefined ? text(p.WFConditionalActionString).toLowerCase() : '';
          const ok = p.WFCondition === 100 ? hasValue(val) : p.WFCondition === 101 ? !hasValue(val) : p.WFCondition === 99 ? s.includes(cmp) : p.WFCondition === 4 ? s === cmp : p.WFCondition === 5 ? s !== cmp : p.WFCondition === 8 ? s.startsWith(cmp) : (() => { throw new Error(`Bedingung ${p.WFCondition}`); })();
          if (!ok) {
            const idx = groups.get(p.GroupingIdentifier)!;
            i = idx.length === 3 ? idx[1] : idx[idx.length - 1]; // zum „Sonst“ bzw. Ende
          }
        } else if (p.WFControlFlowMode === 1) jumpToEnd(p.GroupingIdentifier); // Ende des Dann-Teils
        break;
      }
      case 'choosefrommenu': {
        if (p.WFControlFlowMode === 0) {
          const ans = next(`Menü „${text(p.WFMenuPrompt)}“ (${p.WFMenuItems.join(' | ')})`) as string;
          const hit = (p.WFMenuItems as string[]).find((x) => x === ans || x.includes(ans));
          if (!hit) throw new Error(`Menüpunkt „${ans}“ fehlt: ${p.WFMenuItems.join(' | ')}`);
          i = groups.get(p.GroupingIdentifier)!.find((k) => actions[k].WFWorkflowActionParameters.WFMenuItemTitle === hit)!;
        } else if (p.WFControlFlowMode === 1) jumpToEnd(p.GroupingIdentifier); // nächster Fall: Menü zu Ende
        break;
      }
      default: throw new Error(`Aktion ${id} kann der Simulator nicht`);
    }
    if (p.UUID) out.set(p.UUID, result);
    i++;
  }
  return res;
}
