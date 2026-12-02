// MCP-Server (Model Context Protocol) über "Streamable HTTP": POST /mcp mit JSON-RPC 2.0,
// Antwort als application/json. Zustandslos, Authentifizierung per Bearer-Token (Personal Access Token).
import type { Context } from 'hono';
import type { AppEnv, AuthInfo } from './env';
import { resolveToken } from './auth';
import { addItems, createList, deleteItem, listDetail, listsForUser, notifyMembers, setItemStatus } from './lists';
import { loadCatalog } from './catalog';
import { parseInput } from '../shared/parser';
import { normalize } from '../shared/normalize';
import { recipeToList } from './routes/me';
import { importRecipe } from './recipes';
import { HttpError, now, randomId } from './util';
import { ICON_STYLE, createIcon, deleteIcon, listIcons } from './icons';
import { fullStats, purchaseHistory, repurchase } from './insights';
import pkg from '../package.json';

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  scope: 'read' | 'write';
  run: (a: AuthInfo, args: any, c: Context<AppEnv>) => Promise<unknown>;
}

const str = (description: string) => ({ type: 'string', description });

async function findItem(c: Context<AppEnv>, a: AuthInfo, listId: string, ref: string) {
  const d = await listDetail(c.env, a.user.id, listId);
  const n = normalize(ref);
  return d.items.find((i) => i.id === ref) ?? d.items.find((i) => normalize(i.name) === n && i.status === 'open') ?? d.items.find((i) => normalize(i.name) === n);
}

const tools: Tool[] = [
  {
    name: 'get_icon_style',
    description: 'Design-Vorlage für Kiepe-Icons (Format, Farben, Stilregeln, Beispiel-SVG). Vor create_icon aufrufen und im Kiepe-Stil zeichnen, außer die Nutzerin oder der Nutzer will ausdrücklich einen anderen Stil.',
    inputSchema: { type: 'object', properties: {} },
    scope: 'read',
    run: async () => ICON_STYLE,
  },
  {
    name: 'create_icon',
    description: 'Eigenes Icon anlegen oder hochladen und einem Artikel zuordnen. Entweder svg (Text, bereinigt, höchstens 40 KB) oder png_base64/webp_base64/jpeg_base64 (höchstens 150 KB, am besten 256x256, der Server verkleinert nicht). Mit for_item (Artikelname) nutzt Kiepe das Icon künftig automatisch für diesen Artikel und setzt es bei offenen Artikeln mit gleichem Namen.',
    inputSchema: { type: 'object', properties: { label: str('Anzeigename des Icons'), for_item: str('Artikelname, für den das Icon gilt (z. B. "Hafermilch")'), svg: str('SVG-Quelltext'), png_base64: str('PNG als Base64'), webp_base64: str('WebP als Base64'), jpeg_base64: str('JPEG als Base64') }, required: ['label'] },
    scope: 'write',
    run: async (a, args, c) => createIcon(c.env, a.user.id, { label: String(args.label ?? args.for_item ?? ''), forName: args.for_item ? String(args.for_item) : null, svg: args.svg ? String(args.svg) : undefined, base64: args.png_base64 || args.webp_base64 || args.jpeg_base64 ? String(args.png_base64 || args.webp_base64 || args.jpeg_base64) : undefined, source: 'mcp' }),
  },
  {
    name: 'list_icons',
    description: 'Eigene Icons des Kontos mit Zuordnung zu Artikeln.',
    inputSchema: { type: 'object', properties: {} },
    scope: 'read',
    run: async (a, _args, c) => ({ icons: await listIcons(c.env, a.user.id) }),
  },
  {
    name: 'delete_icon',
    description: 'Eigenes Icon löschen (Artikel fallen auf das normale Icon zurück).',
    inputSchema: { type: 'object', properties: { icon_id: str('ID des Icons, beginnt mit ci_') }, required: ['icon_id'] },
    scope: 'write',
    run: async (a, args, c) => { await deleteIcon(c.env, a.user.id, String(args.icon_id)); return { ok: true }; },
  },
  {
    name: 'get_stats',
    description: 'Statistiken über das Einkaufsverhalten: Gesamtkäufe, Ausgaben, häufigste Artikel, Bereiche, Monate, Wochentage, Läden, Budgets, Artikel pro Einkauf. Grundlage, um eine fertige Einkaufsliste zu bauen. / Shopping statistics.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'Zeitraum in Tagen (Standard 365)' } } },
    scope: 'read',
    run: async (a, args, c) => fullStats(c.env, a.user.id, Math.min(Math.max(Number(args.days) || 365, 7), 3650)),
  },
  {
    name: 'get_purchase_history',
    description: 'Kaufverlauf (neueste zuerst) mit Name, Angabe, Bereich, Preis, Laden und Zeit.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'Zeitraum in Tagen (Standard 90)' }, limit: { type: 'number', description: 'max. Einträge (Standard 200, höchstens 2000)' } } },
    scope: 'read',
    run: async (a, args, c) => ({ purchases: await purchaseHistory(c.env, a.user.id, Math.min(Math.max(Number(args.days) || 90, 1), 3650), Number(args.limit) || 200) }),
  },
  {
    name: 'get_repurchase_suggestions',
    description: 'Artikel, die voraussichtlich bald wieder gebraucht werden, mit Vertrauen (0 bis 1), Muster (weekly, regular, alternating) und Begründung. Liefert in den ersten Wochen bewusst nichts (learning=true). Offene Artikel sind ausgenommen. Gute Basis für eine fertige Einkaufsliste mit add_items.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'max. Vorschläge (Standard 8)' }, min_confidence: { type: 'number', description: 'Mindest-Vertrauen 0 bis 1 (Standard 0,5)' } } },
    scope: 'read',
    run: async (a, args, c) => repurchase(c.env, a.user.id, { limit: Number(args.limit) || undefined, minConfidence: Number(args.min_confidence) || undefined }),
  },
  {
    name: 'list_lists',
    description: 'Alle Einkaufslisten des Kontos mit Anzahl offener Artikel. / All shopping lists of the account.',
    inputSchema: { type: 'object', properties: {} },
    scope: 'read',
    run: async (a, _args, c) => (await listsForUser(c.env, a.user.id)).map((l) => ({ id: l.id, name: l.name, kind: l.kind, openItems: l.openCount, members: l.memberCount, role: l.role })),
  },
  {
    name: 'get_list',
    description: 'Eine Liste mit offenen Artikeln (Name, Angabe, Kategorie). Optional auch zuletzt gekaufte Artikel.',
    inputSchema: { type: 'object', properties: { list_id: str('ID der Liste'), include_done: { type: 'boolean', description: 'auch gekaufte/zuletzt verwendete Artikel' } }, required: ['list_id'] },
    scope: 'read',
    run: async (a, args, c) => {
      const d = await listDetail(c.env, a.user.id, String(args.list_id));
      return {
        id: d.list.id, name: d.list.name, members: d.members.map((m) => m.name),
        items: d.items.filter((i) => args.include_done || i.status === 'open').map((i) => ({ id: i.id, name: i.name, spec: i.spec, category: i.category, status: i.status, due: i.dueDate })),
      };
    },
  },
  {
    name: 'create_list',
    description: 'Neue Liste anlegen.',
    inputSchema: { type: 'object', properties: { name: str('Name der Liste'), kind: { type: 'string', enum: ['shopping', 'pantry', 'template'] } }, required: ['name'] },
    scope: 'write',
    run: async (a, args, c) => ({ id: await createList(c.env, a.user, { name: String(args.name).slice(0, 60), kind: args.kind }) }),
  },
  {
    name: 'add_items',
    description: 'Artikel hinzufügen. Versteht Freitext wie "2 kg Äpfel, 3x Milch fettarm und Brot" und erkennt Katalogartikel, Mengen und Angaben automatisch.',
    inputSchema: {
      type: 'object',
      properties: {
        list_id: str('ID der Liste'),
        items: { type: 'array', items: { type: 'string' }, description: 'einzelne Einträge, z. B. ["2 kg Äpfel", "Milch fettarm"]' },
        text: str('alternativ: Freitext mit mehreren Artikeln'),
      },
      required: ['list_id'],
    },
    scope: 'write',
    run: async (a, args, c) => {
      const { matcher } = await loadCatalog(c.env);
      const input = [...(Array.isArray(args.items) ? args.items.map(String) : []), ...(args.text ? [String(args.text)] : [])].join('\n');
      const parsed = parseInput(input, matcher).slice(0, 100);
      if (!parsed.length) throw new HttpError(400, 'empty', 'Keine Artikel angegeben');
      const added = await addItems(c.env, a.user, String(args.list_id), parsed.map((p) => ({ name: p.name, catalogId: p.item?.id ?? null, icon: p.item?.i ?? p.hint?.i ?? null, category: p.item?.c ?? p.hint?.c ?? null, spec: p.spec })), 'mcp');
      return { added: added.map((i) => ({ id: i.id, name: i.name, spec: i.spec, category: i.category })) };
    },
  },
  {
    name: 'remove_items',
    description: 'Artikel von der Liste löschen (per ID oder Name).',
    inputSchema: { type: 'object', properties: { list_id: str('ID der Liste'), items: { type: 'array', items: { type: 'string' }, description: 'Artikel-IDs oder Namen' } }, required: ['list_id', 'items'] },
    scope: 'write',
    run: async (a, args, c) => {
      const removed: string[] = [];
      const missing: string[] = [];
      for (const ref of (args.items ?? []).map(String).slice(0, 100)) {
        const it = await findItem(c, a, String(args.list_id), ref);
        if (!it) { missing.push(ref); continue; }
        await deleteItem(c.env, a.user, String(args.list_id), it.id);
        removed.push(it.name);
      }
      return { removed, missing };
    },
  },
  {
    name: 'complete_item',
    description: 'Artikel als gekauft abhaken (oder mit reopen=true zurück auf die Liste).',
    inputSchema: { type: 'object', properties: { list_id: str('ID der Liste'), item: str('Artikel-ID oder Name'), reopen: { type: 'boolean' } }, required: ['list_id', 'item'] },
    scope: 'write',
    run: async (a, args, c) => {
      const it = await findItem(c, a, String(args.list_id), String(args.item));
      if (!it) throw new HttpError(404, 'not_found', `„${args.item}“ steht nicht auf der Liste`);
      await setItemStatus(c.env, a.user, String(args.list_id), it.id, args.reopen ? 'open' : 'done');
      return { item: it.name, status: args.reopen ? 'open' : 'done' };
    },
  },
  {
    name: 'search_catalog',
    description: 'Im Artikelkatalog suchen (tolerant gegenüber Tippfehlern, Synonymen, Plural, Dialekt).',
    inputSchema: { type: 'object', properties: { query: str('Suchbegriff'), limit: { type: 'number' } }, required: ['query'] },
    scope: 'read',
    run: async (_a, args, c) => {
      const { matcher } = await loadCatalog(c.env);
      return matcher.search(String(args.query), Math.min(Number(args.limit) || 10, 50)).map((r) => ({ id: r.item.id, de: r.item.de, en: r.item.en, category: r.item.c, score: Math.round(r.score * 100) / 100 }));
    },
  },
  {
    name: 'list_recipes',
    description: 'Gespeicherte Rezepte des Kontos.',
    inputSchema: { type: 'object', properties: {} },
    scope: 'read',
    run: async (a, _args, c) => (await c.env.DB.prepare('SELECT id, title, servings, ingredients FROM recipes WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 200').bind(a.user.id).all<any>()).results.map((r) => ({ id: r.id, title: r.title, servings: r.servings, ingredients: JSON.parse(r.ingredients) })),
  },
  {
    name: 'import_recipe',
    description: 'Rezept von einer Webseite (schema.org/Recipe) importieren und speichern.',
    inputSchema: { type: 'object', properties: { url: str('Adresse der Rezeptseite') }, required: ['url'] },
    scope: 'write',
    run: async (a, args, c) => {
      const r = await importRecipe(String(args.url));
      const id = randomId();
      await c.env.DB.prepare('INSERT INTO recipes (id, owner_id, title, source_url, image_url, servings, ingredients, instructions, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, a.user.id, r.title, r.sourceUrl, r.imageUrl, r.servings, JSON.stringify(r.ingredients), r.instructions, JSON.stringify(r.tags), now(), now()).run();
      return { id, title: r.title, servings: r.servings, ingredients: r.ingredients };
    },
  },
  {
    name: 'add_recipe_to_list',
    description: 'Zutaten eines gespeicherten Rezepts (auf Portionen skaliert) auf eine Liste setzen.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), list_id: str('ID der Liste'), servings: { type: 'number', description: 'gewünschte Portionen' } }, required: ['recipe_id', 'list_id'] },
    scope: 'write',
    run: async (a, args, c) => {
      const items = await recipeToList(c.env, a.user, String(args.recipe_id), String(args.list_id), args.servings ? Number(args.servings) : undefined);
      return { added: items.map((i) => `${i.name}${i.spec ? ` (${i.spec})` : ''}`) };
    },
  },
  {
    name: 'notify_list',
    description: 'Mitglieder einer Liste benachrichtigen: going (ich gehe einkaufen), done (Einkauf erledigt), add_request (fehlt noch was?), message (eigener Text).',
    inputSchema: { type: 'object', properties: { list_id: str('ID der Liste'), type: { type: 'string', enum: ['going', 'done', 'add_request', 'changed', 'message'] }, message: str('Text bei type=message') }, required: ['list_id', 'type'] },
    scope: 'write',
    run: async (a, args, c) => notifyMembers(c.env, a.user, String(args.list_id), args.type, args.message ? String(args.message).slice(0, 200) : undefined),
  },
];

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
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'kiepe', title: 'Kiepe Einkaufslisten', version: pkg.version },
        instructions: 'Kiepe verwaltet geteilte Einkaufslisten. Nutze list_lists, um die list_id zu finden, und add_items mit Freitext wie "2 kg Äpfel, Milch".',
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: tools.filter((t) => a.scopes.includes(t.scope)).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === req.params?.name);
      if (!tool) return fail(-32602, `Unbekanntes Werkzeug: ${req.params?.name}`);
      if (!a.scopes.includes(tool.scope)) return reply({ isError: true, content: [{ type: 'text', text: `Das Token hat nicht den Bereich „${tool.scope}“.` }] });
      try {
        const result = await tool.run(a, req.params?.arguments ?? {}, c);
        return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: Array.isArray(result) ? { items: result } : result });
      } catch (e) {
        return reply({ isError: true, content: [{ type: 'text', text: (e as Error).message }] });
      }
    }
    case 'resources/list':
      return reply({ resources: [] });
    case 'prompts/list':
      return reply({ prompts: [] });
    default:
      return fail(-32601, `Methode nicht gefunden: ${req.method}`);
  }
}

export async function mcpHandler(c: Context<AppEnv>): Promise<Response> {
  if (c.req.method !== 'POST') return c.json({ error: 'Nur POST (Streamable HTTP, JSON-Antworten)' }, 405, { allow: 'POST' });
  const authz = c.req.header('authorization') ?? '';
  const a = authz.toLowerCase().startsWith('bearer ') ? await resolveToken(c.env, authz.slice(7).trim()) : null;
  if (!a) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Bearer-Token fehlt oder ist ungültig' } }, 401, { 'www-authenticate': 'Bearer realm="kiepe"' });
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
