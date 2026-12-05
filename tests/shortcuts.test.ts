// Prüft die fertigen Kurzbefehle (scripts/shortcuts/definitions.mjs) auf Fehler, die die Kurzbefehle-App
// beim Importieren oder Ausführen stolpern ließen: offene Wenn-/Menü-Blöcke, Verweise auf fehlende Ergebnisse,
// falsch gesetzte Variablen im Text, unbekannte Aktionen, Aufrufe von Kiepe-Routen, die es nicht gibt.
import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { missingParams } from './support/shortcut-sim';

type Action = { WFWorkflowActionIdentifier: string; WFWorkflowActionParameters: Record<string, any> };
type Sc = { name: string; actions: Action[]; plist(): Record<string, any> };

const defs: any = await import(/* @vite-ignore */ new URL('../scripts/shortcuts/definitions.mjs', import.meta.url).href);
const kit: any = await import(/* @vite-ignore */ new URL('../scripts/shortcuts/kit.mjs', import.meta.url).href);
const all: Sc[] = defs.buildAll();

/** Aktionen, die es seit iOS 15 gibt (Kennungen ohne „is.workflow.actions.“). */
const KNOWN = new Set([
  'comment', 'gettext', 'setvariable', 'exit', 'detect.dictionary', 'getitemtype', 'detect.link', 'text.combine', 'text.replace', 'urlencode',
  'base64encode', 'gettextfrompdf', 'image.resize', 'image.convert', 'takephoto', 'format.date', 'getclipboard', 'setclipboard',
  'documentpicker.open', 'documentpicker.save', 'ask', 'choosefromlist', 'alert', 'notification', 'showresult', 'speaktext', 'openurl', 'share',
  'downloadurl', 'conditional', 'choosefrommenu', 'setitemname', 'getvalueforkey',
]);
const ROUTES = new Set(['hello', 'lists', 'add', 'list', 'check', 'notify', 'today', 'week', 'recipes', 'recipe', 'share', 'menu']);

/** Alle Verweise (attachments, WFInput-Variablen) in einem Parameterbaum. */
function refs(x: any, out: any[] = []): any[] {
  if (Array.isArray(x)) x.forEach((y) => refs(y, out));
  else if (x && typeof x === 'object') {
    if (x.Type === 'ActionOutput' || x.Type === 'Variable' && typeof x.VariableName === 'string') out.push(x);
    Object.values(x).forEach((y) => refs(y, out));
  }
  return out;
}
function tokenStrings(x: any, out: any[] = []): any[] {
  if (Array.isArray(x)) x.forEach((y) => tokenStrings(y, out));
  else if (x && typeof x === 'object') {
    if (x.WFSerializationType === 'WFTextTokenString' && x.Value?.attachmentsByRange) out.push(x.Value);
    Object.values(x).forEach((y) => tokenStrings(y, out));
  }
  return out;
}

describe.each(all.map((sc) => [sc.name, sc] as const))('Kurzbefehl „%s“', (_name, sc) => {
  const acts = sc.actions;
  const short = (a: Action) => a.WFWorkflowActionIdentifier.replace(/^is\.workflow\.actions\./, '');

  it('nutzt nur bekannte Aktionen', () => {
    for (const a of acts) expect(KNOWN.has(short(a)), short(a)).toBe(true);
  });

  it('setzt bei jeder Aktion alle Pflichtparameter (sonst: „Wähle einen Wert für jeden Parameter“)', () => {
    for (const [i, a] of acts.entries()) expect(missingParams(a), `${short(a)} #${i}`).toEqual([]);
  });

  it('braucht keine Dateien, Ordner oder iCloud: der Code kommt aus der Einrichtungsfrage', () => {
    expect(acts.filter((a) => short(a).startsWith('documentpicker'))).toEqual([]);
    const q = sc.plist().WFWorkflowImportQuestions;
    expect(q).toHaveLength(1);
    expect(acts[q[0].ActionIndex].WFWorkflowActionParameters).toHaveProperty(q[0].ParameterKey, '');
  });

  it('schließt jeden Wenn- und Menü-Block und hat passende Menüeinträge', () => {
    const stack: Array<{ g: string; id: string; items?: string[]; seen: string[] }> = [];
    for (const a of acts) {
      const p = a.WFWorkflowActionParameters;
      if (!['conditional', 'choosefrommenu'].includes(short(a))) continue;
      if (p.WFControlFlowMode === 0) stack.push({ g: p.GroupingIdentifier, id: short(a), items: p.WFMenuItems, seen: [] });
      else {
        const top = stack[stack.length - 1];
        expect(top?.g).toBe(p.GroupingIdentifier);
        expect(top.id).toBe(short(a));
        if (p.WFControlFlowMode === 1 && top.id === 'choosefrommenu') top.seen.push(p.WFMenuItemTitle);
        if (p.WFControlFlowMode === 1 && top.id === 'conditional') { expect(top.seen).not.toContain('else'); top.seen.push('else'); }
        if (p.WFControlFlowMode === 2) {
          stack.pop();
          if (top.id === 'choosefrommenu') expect(top.seen).toEqual(top.items);
        }
      }
    }
    expect(stack).toEqual([]);
  });

  it('wählt nie in einem „Sonst“-Zweig (Vorsicht nach Mac-Fehler: erst einfachen Fall erledigen und enden)', () => {
    const stack: boolean[] = [];
    for (const [i, a] of acts.entries()) {
      const p = a.WFWorkflowActionParameters;
      if (short(a) === 'conditional') {
        if (p.WFControlFlowMode === 0) stack.push(false);
        if (p.WFControlFlowMode === 1) stack[stack.length - 1] = true;
        if (p.WFControlFlowMode === 2) stack.pop();
      }
      if (short(a) === 'choosefromlist') expect(stack.includes(true), `Auswahl #${i} im Sonst-Zweig`).toBe(false);
    }
  });

  it('verweist nur auf Ergebnisse, die vorher entstehen, und auf gesetzte Variablen', () => {
    const uuids = new Map<string, number>();
    const vars = new Set<string>();
    acts.forEach((a, i) => {
      const p = a.WFWorkflowActionParameters;
      for (const r of refs(p)) {
        if (r.Type === 'ActionOutput') {
          expect(uuids.has(r.OutputUUID), `${short(a)} #${i} → ${r.OutputName}`).toBe(true);
          expect(r.OutputName).toBeTruthy();
        } else expect(vars.has(r.VariableName), `Variable ${r.VariableName} in ${short(a)} #${i}`).toBe(true);
      }
      if (p.UUID) { expect(uuids.has(p.UUID)).toBe(false); uuids.set(p.UUID, i); }
      if (short(a) === 'setvariable') vars.add(p.WFVariableName);
    });
  });

  it('setzt Variablen im Text genau an die Platzhalter', () => {
    for (const a of acts) {
      for (const t of tokenStrings(a.WFWorkflowActionParameters)) {
        const marks = [...t.string].reduce((n: number[], ch: string, i: number) => n, []);
        const positions = Array.from(t.string as string).length && [...(t.string as string).matchAll(/￼/g)].map((m) => m.index);
        expect(Object.keys(t.attachmentsByRange).map((k) => Number(/^\{(\d+), 1\}$/.exec(k)![1])).sort((x, y) => x - y)).toEqual(positions);
      }
    }
  });

  it('ruft nur vorhandene Kiepe-Routen auf, immer mit Token', () => {
    const calls = acts.filter((a) => short(a) === 'downloadurl');
    expect(calls.length).toBeGreaterThan(0);
    for (const a of calls) {
      const p = a.WFWorkflowActionParameters;
      const path = /\/api\/shortcut\/([a-z]+)/.exec(p.WFURL.Value.string)?.[1];
      expect(ROUTES.has(path!), path).toBe(true);
      expect(p.WFURL.Value.attachmentsByRange['{0, 1}']).toEqual({ Type: 'Variable', VariableName: 'Adresse' });
      const auth = p.WFHTTPHeaders.Value.WFDictionaryFieldValueItems.find((x: any) => x.WFKey.Value.string === 'Authorization');
      expect(auth.WFValue.Value.string).toBe('Bearer ￼');
      expect(['GET', 'POST']).toContain(p.WFHTTPMethod);
      if (p.WFHTTPMethod === 'POST') expect(p.WFHTTPBodyType).toBe('JSON');
    }
  });

  it('enthält weder Adresse noch Token und ist eine gültige Property List', () => {
    const xml = kit.toPlist(sc.plist());
    expect(xml).not.toMatch(/kp_[A-Za-z0-9]{8,}/);
    expect(xml).toMatch(/^<\?xml[\s\S]*<plist version="1.0">[\s\S]*<\/plist>\n$/);
    // jedes geöffnete Element wird geschlossen
    const opens = (xml.match(/<(dict|array)>/g) ?? []).length;
    const closes = (xml.match(/<\/(dict|array)>/g) ?? []).length;
    expect(opens).toBe(closes);
  });

  it('ist in shortcuts/unsigned aktuell (sonst `node scripts/build-shortcuts.mjs`)', async () => {
    const file = await readFile(new URL(`../shortcuts/unsigned/${encodeURIComponent(sc.name)}.shortcut`, import.meta.url));
    expect(new TextDecoder().decode(file)).toBe(kit.toPlist(sc.plist()));
  });
});

describe('Kurzbefehle insgesamt', () => {
  it('haben eindeutige Namen und die Version passt zur Schnittstelle', async () => {
    expect(new Set(all.map((s) => s.name)).size).toBe(all.length);
    const { SHORTCUT_VERSION, SHORTCUT_FILES } = await import('../shared/shortcut');
    expect([...SHORTCUT_FILES]).toEqual(all.map((s) => s.name));
    expect(defs.VERSION).toBe(SHORTCUT_VERSION);
  });

  it('sind signiert und passen zum aktuellen Bau (sonst `node scripts/sign-shortcuts.mjs`)', async () => {
    const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const signed = JSON.parse(new TextDecoder().decode(await readFile(new URL('../public/kurzbefehle/manifest.json', import.meta.url))));
    expect(signed.shortcuts.map((s: any) => s.name)).toEqual(all.map((s) => s.name));
    for (const s of signed.shortcuts) {
      const unsigned = await readFile(new URL(`../shortcuts/unsigned/${encodeURIComponent(s.file)}`, import.meta.url));
      expect(s.source, `${s.name} neu signieren`).toBe(await sha(unsigned));
      const file = await readFile(new URL(`../public/kurzbefehle/${encodeURIComponent(s.file)}`, import.meta.url));
      expect(new TextDecoder('latin1').decode(file.subarray(0, 4))).toBe('AEA1');
    }
  });

  it('Mac-Skripte laufen auch mit der alten Bash 3.2 von macOS', async () => {
    // Bash 3.2 liest „$name“ samt folgendem Nicht-ASCII-Zeichen als Variablennamen („step“: unbound variable)
    for (const f of ['e2e.sh', 'experiment.sh']) {
      const src = new TextDecoder().decode(await readFile(new URL(`../scripts/shortcuts/macos/${f}`, import.meta.url)));
      const bad = src.split('\n').flatMap((l, i) => (/\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]/.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : []));
      expect(bad, 'Variablen vor Umlauten/Anführungszeichen in ${…} setzen').toEqual([]);
    }
  });
});
