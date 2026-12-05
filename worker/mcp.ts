// MCP-Server (Model Context Protocol) über "Streamable HTTP": POST /mcp mit JSON-RPC 2.0,
// Antwort als application/json. Zustandslos, Authentifizierung per Bearer-Token (Personal Access Token).
// Werkzeuge: mcp-lists.ts (Listen, Artikel, Preise, Läden, Icons), mcp-plan.ts (Heute, Essensplan, Vorschläge),
// mcp-recipes.ts (Rezepte, Kochbücher). Dazu Prompts (fertige Abläufe) und Ressourcen (Listen, Rezepte, Heute).
import type { Context } from 'hono';
import type { AppEnv, AuthInfo } from './env';
import { resolveToken } from './auth';
import { listsForUser } from './lists';
import { recipeTools, RECIPE_INSTRUCTIONS } from './mcp-recipes';
import { listTools } from './mcp-lists';
import { planTools } from './mcp-plan';
import type { McpTool } from './mcp-kit';
import pkg from '../package.json';

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

export const tools: McpTool[] = [...listTools, ...planTools, ...recipeTools];

const annotations = (t: McpTool) => ({ title: t.title, readOnlyHint: t.scope === 'read', destructiveHint: !!t.destructive, idempotentHint: t.scope === 'read', openWorldHint: !!t.openWorld });

// ---------- Prompts: fertige Abläufe, die Clients als Befehl anbieten ----------
interface Prompt { name: string; title: string; description: string; arguments: Array<{ name: string; description: string; required?: boolean }>; text: (args: Record<string, string>) => string }
const opt = (v: string | undefined, pre: string) => (v?.trim() ? `${pre}${v.trim()}` : '');
const prompts: Prompt[] = [
  {
    name: 'wocheneinkauf', title: 'Wocheneinkauf vorbereiten', description: 'Essensplan, Nachkauf-Vorschläge und offene Artikel zu einer fertigen Einkaufsliste zusammenführen.',
    arguments: [{ name: 'liste', description: 'Name der Einkaufsliste (optional)' }],
    text: (a) => `Bereite meinen Wocheneinkauf in Kiepe vor${opt(a.liste, ' auf der Liste ')}.
1. list_lists, um die Liste zu finden, und get_list, um zu sehen, was schon draufsteht.
2. get_meal_plan für die nächsten 7 Tage. Wenn Gerichte geplant sind: nenne sie und frag, ob ihre Zutaten mit meal_plan_to_list auf die Liste sollen.
3. get_repurchase_suggestions für Artikel, die bald wieder fällig sind (nur die, die nicht schon auf der Liste stehen).
4. Zeig mir einen kurzen Vorschlag und füge erst nach meinem Okay mit add_items hinzu.`,
  },
  {
    name: 'woche_planen', title: 'Woche planen', description: 'Freie Abende der Woche mit Rezepten aus der eigenen Sammlung füllen.',
    arguments: [{ name: 'wuensche', description: 'Wünsche, z. B. „wenig Fleisch, Freitag Pizza“ (optional)' }],
    text: (a) => `Plan mit mir die nächsten 7 Tage in Kiepe${opt(a.wuensche, '. Meine Wünsche: ')}.
1. get_meal_plan ab heute, um zu sehen, was schon geplant ist.
2. Für die freien Abende suggest_meals (ohne KI) oder bei Wünschen suggest_week_ai; ergänze bei Bedarf mit what_can_i_cook und get_seasonal.
3. Zeig mir den Vorschlag als kurze Tagesliste. Erst nach meinem Okay mit plan_meal eintragen.
4. Biete danach an, die Zutaten mit meal_plan_to_list auf die Einkaufsliste zu setzen.`,
  },
  {
    name: 'rezept_erfassen', title: 'Rezept erfassen', description: 'Rezept aus Link, Foto, PDF oder Text sauber in Kiepe speichern.',
    arguments: [{ name: 'quelle', description: 'Link oder Text des Rezepts (oder Foto/PDF im Gespräch anhängen)' }],
    text: (a) => `Speichere dieses Rezept in Kiepe${opt(a.quelle, ':\n')}
- Bei einem Link zuerst import_recipe. Klappt das nicht, lies die Seite selbst und nutze create_recipe.
- Bei Foto, PDF oder Text: create_recipe mit Zutaten als Liste (Menge zuerst, „200 g Mehl“), Schritten ohne Nummer, Abschnitten als „# Name“, Zeiten und Temperaturen ausgeschrieben, sinnvollen Schlagwörtern und Portionen.
- Prüfe vorher mit list_recipes, ob es das Rezept schon gibt.
- Nenne mir am Ende Titel, Portionen und Zeit.`,
  },
  {
    name: 'was_koche_ich', title: 'Was koche ich heute?', description: 'Vorschläge aus dem, was da ist, was Saison hat und was lange nicht dran war.',
    arguments: [{ name: 'zutat', description: 'Zutat, die weg muss (optional)' }],
    text: (a) => `Was soll ich heute kochen?${opt(a.zutat, ' Ich möchte ')}${a.zutat?.trim() ? ' verbrauchen.' : ''}
Nutze get_today (vielleicht ist schon etwas geplant), what_can_i_cook${a.zutat?.trim() ? ' mit uses' : ''} und get_seasonal. Schlag mir höchstens drei Rezepte vor, jeweils mit Zeit und was noch fehlt. Wenn ich eins wähle: mit plan_meal für heute eintragen und anbieten, die fehlenden Zutaten mit add_recipe_to_list auf die Liste zu setzen.`,
  },
  {
    name: 'einkauf_abschliessen', title: 'Einkauf abschließen', description: 'Kassenbon übernehmen, Liste aufräumen und die anderen informieren.',
    arguments: [{ name: 'liste', description: 'Name der Einkaufsliste (optional)' }],
    text: (a) => `Ich war einkaufen${opt(a.liste, ' (Liste: ')}${a.liste?.trim() ? ')' : ''}.
1. Wenn ich einen Kassenbon anhänge: lies ihn selbst (nicht scan_receipt, das kostet Kiepe-KI) und schick alle Positionen mit Text und Preis sowie Datum und Laden vom Bon an apply_receipt (bei mehreren Bons: einen Aufruf pro Bon), zuerst mit preview=true. Auch Rabatte (negativ), Pfand und Pfandrückgabe mitschicken, Kiepe verrechnet sie selbst. Kiepe ordnet die Zeilen den Artikeln der Liste zu; wo du sicher bist, gib item an. Lass den Bon-Text, wie er ist, und gib pro Produkt article an: das Wort, das ich auf den Zettel schreiben würde (z. B. „Wasser“ für Mineralwasser, „Aufschnitt“ für veganen Spicker), am besten eines aus vocabulary der Vorschau. Zeig mir kurz die Zuordnung, frag bei „unsicher“ nach und übernimm dann ohne preview.
2. Ohne Bon: frag, was ich bekommen habe, und hake es mit complete_items ab.
3. Räum danach mit complete_items (clear_done) auf und frag, ob die anderen per notify_list (done) Bescheid bekommen sollen.`,
  },
  {
    name: 'produkte_zuordnen', title: 'Produkte zuordnen', description: 'Produkte von Kassenbons den eigenen Wörtern zuordnen („Saskia Mineralwasser medium“ → „Wasser“), damit Bald wieder nötig, Preise und Statistik stimmen.',
    arguments: [],
    text: () => `Hilf mir, meine Kiepe-Artikel aufzuräumen. Hol mit get_articles meine Wörter und mit list_unassigned_products die Produkte ohne Wort (danach auch mit include_guesses=true die automatischen Vermutungen).
Schlag für jedes Produkt das Wort vor, das ich auf den Einkaufszettel schreiben würde: kurz und allgemein („Wasser“, „Aufschnitt“, „Joghurt“), bei Marken, die ich als Gattung nutze, die Marke („Nutella“ auch für die Eigenmarke), vorhandene Wörter bevorzugt. Zeig mir eine kurze Tabelle (Produkt, Laden, vorgeschlagenes Wort), frag bei Zweifeln nach und ordne nach meinem OK mit assign_products zu (gleiche Wörter in einem Aufruf). Doppelte Wörter (z. B. „Mineralwasser“ und „Wasser“) mit merge_articles zusammenlegen.`,
  },
  {
    name: 'bons_ablegen', title: 'Bons ablegen', description: 'Angehängte Kassenbons und Rechnungen in die Bon-Ablage legen (ohne Kiepe-KI).',
    arguments: [],
    text: () => `Leg die angehängten Kassenbons/Rechnungen in meine Kiepe-Bon-Ablage, einen save_receipt-Aufruf pro Bon. Lies jeden Bon selbst: Händler, Datum, Endbetrag und alle Positionen mit Zeilenpreis (auch Rabatte und Pfandrückgabe, negativ), bei Lebensmitteln pro Zeile article = das Wort, das ich auf den Zettel schreiben würde (siehe get_articles); schick das Foto/PDF als image_base64 mit.
Art: Supermarkt-Einkäufe kind "groceries", alles andere (Drogerie-Nonfood, Elektronik, Kleidung, Baumarkt, Restaurant …) kind "other". Bei Elektronik und Haushaltsgeräten warranty_until = Kaufdatum + 2 Jahre; steht ein Umtauschrecht auf dem Bon, return_until setzen. Gibt es eine Bon-Nummer, als external_id "<händler>:<nummer>" (verhindert Doppelte).
Zum Schluss: kurze Tabelle (Datum, Händler, Betrag, Art) und ob etwas doppelt war (duplicate=true).`,
  },
];

// ---------- Ressourcen: Listen, Rezepte, Heute und Wochenplan zum Anhängen als Kontext ----------
async function callTool(c: Context<AppEnv>, a: AuthInfo, name: string, args: Record<string, unknown>): Promise<any> {
  const t = tools.find((x) => x.name === name)!;
  return t.run(a, args, c);
}
async function readResource(c: Context<AppEnv>, a: AuthInfo, uri: string) {
  if (!a.scopes.includes('read')) throw new Error('Das Token hat nicht den Bereich „read“.');
  const text = (t: string, mimeType = 'text/markdown') => ({ contents: [{ uri, mimeType, text: t }] });
  const json = (v: unknown) => text(JSON.stringify(v, null, 2), 'application/json');
  let m: RegExpMatchArray | null;
  if ((m = uri.match(/^kiepe:\/\/list\/([\w-]+)$/))) {
    const l = await callTool(c, a, 'get_list', { list_id: m[1] });
    return text(`# ${l.name}\n\n${l.items.map((i: any) => `- [ ] ${i.name}${i.spec ? ` (${i.spec})` : ''}`).join('\n') || '_leer_'}\n`);
  }
  if ((m = uri.match(/^kiepe:\/\/recipe\/([\w-]+)$/))) return text((await callTool(c, a, 'export_recipe', { recipe_id: m[1], format: 'markdown' })).content);
  if (uri === 'kiepe://today') return json(await callTool(c, a, 'get_today', {}));
  if (uri === 'kiepe://mealplan/week') {
    const from = new Date().toISOString().slice(0, 10);
    return json(await callTool(c, a, 'get_meal_plan', { from, to: new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10) }));
  }
  throw new Error(`Unbekannte Ressource: ${uri}`);
}

type RpcReq = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: any };

async function handle(c: Context<AppEnv>, a: AuthInfo, req: RpcReq): Promise<unknown | null> {
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: req.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: req.id ?? null, error: { code, message } });
  if (req.id === undefined) return null; // Notification
  switch (req.method) {
    case 'initialize': {
      const requested = req.params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: 'kiepe', title: 'Kiepe Einkaufslisten und Rezepte', version: pkg.version },
        instructions: `Kiepe verwaltet geteilte Einkaufslisten, Vorräte, Rezepte und den Essensplan. Schnell etwas notieren: quick_add (Liste per Name). Sonst list_lists für die list_id, dann get_list/add_items/update_item/complete_items. Was heute ansteht: get_today. Planen: get_meal_plan, suggest_meals, plan_meal, meal_plan_to_list. Was kochen: what_can_i_cook, get_seasonal. ${RECIPE_INSTRUCTIONS} Vor dem Löschen und vor Einladungen nachfragen.`,
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: tools.filter((t) => a.scopes.includes(t.scope)).map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: annotations(t) })) });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === req.params?.name);
      if (!tool) return fail(-32602, `Unbekanntes Werkzeug: ${req.params?.name}`);
      if (!a.scopes.includes(tool.scope)) return reply({ isError: true, content: [{ type: 'text', text: `Das Token hat nicht den Bereich „${tool.scope}“.` }] });
      try {
        const result = await tool.run(a, req.params?.arguments ?? {}, c);
        if (result && typeof result === 'object' && Array.isArray((result as any).mcpContent)) { // z. B. Bild eines Bons
          const { mcpContent, ...data } = result as any;
          return reply({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }, ...mcpContent], structuredContent: data });
        }
        return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: Array.isArray(result) ? { items: result } : result });
      } catch (e) {
        return reply({ isError: true, content: [{ type: 'text', text: (e as Error).message }] });
      }
    }
    case 'resources/list': {
      const lists = await listsForUser(c.env, a.user.id);
      return reply({ resources: [
        { uri: 'kiepe://today', name: 'today', title: 'Heute', description: 'Gericht des Abends, Einkaufsstand, Fälliges', mimeType: 'application/json' },
        { uri: 'kiepe://mealplan/week', name: 'mealplan-week', title: 'Essensplan (7 Tage)', mimeType: 'application/json' },
        ...lists.map((l) => ({ uri: `kiepe://list/${l.id}`, name: `list-${l.id}`, title: l.name, description: `${l.openCount} offen`, mimeType: 'text/markdown' })),
      ] });
    }
    case 'resources/templates/list':
      return reply({ resourceTemplates: [
        { uriTemplate: 'kiepe://recipe/{recipe_id}', name: 'recipe', title: 'Rezept', description: 'Rezept als Markdown (ID aus list_recipes)', mimeType: 'text/markdown' },
        { uriTemplate: 'kiepe://list/{list_id}', name: 'list', title: 'Liste', description: 'Offene Artikel einer Liste', mimeType: 'text/markdown' },
      ] });
    case 'resources/read':
      try { return reply(await readResource(c, a, String(req.params?.uri ?? ''))); } catch (e) { return fail(-32002, (e as Error).message); }
    case 'prompts/list':
      return reply({ prompts: prompts.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) });
    case 'prompts/get': {
      const p = prompts.find((x) => x.name === req.params?.name);
      if (!p) return fail(-32602, `Unbekannter Prompt: ${req.params?.name}`);
      const args = Object.fromEntries(Object.entries(req.params?.arguments ?? {}).map(([k, v]) => [k, String(v ?? '').slice(0, 2000)]));
      return reply({ description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(args) } }] });
    }
    default:
      return fail(-32601, `Methode nicht gefunden: ${req.method}`);
  }
}

export async function mcpHandler(c: Context<AppEnv>): Promise<Response> {
  if (c.req.method !== 'POST') return c.json({ error: 'Nur POST (Streamable HTTP, JSON-Antworten)' }, 405, { allow: 'POST' });
  const authz = c.req.header('authorization') ?? '';
  const a = authz.toLowerCase().startsWith('bearer ') ? await resolveToken(c.env, authz.slice(7).trim()) : null;
  if (!a) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Bearer-Token fehlt oder ist ungültig' } }, 401, { 'www-authenticate': 'Bearer realm="kiepe"' });
  // Erweiterungs-Tokens gelten nur für die REST-API mit den Rechten aus ihrem Manifest
  if (a.extension) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Erweiterungs-Tokens gelten nicht für MCP' } }, 403);
  let body: RpcReq | RpcReq[];
  try { body = await c.req.json(); } catch { return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
  if (Array.isArray(body)) {
    if (body.length > 20) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Höchstens 20 Anfragen pro Batch' } }, 400);
    const out = (await Promise.all(body.map((r) => handle(c, a, r)))).filter(Boolean);
    return out.length ? c.json(out) : c.body(null, 202);
  }
  const res = await handle(c, a, body);
  return res ? c.json(res) : c.body(null, 202);
}
