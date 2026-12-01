import pkg from '../package.json';
// OpenAPI 3.1 Beschreibung der REST-API (für Personal Access Tokens).
type Op = [method: string, path: string, summary: string, scope: 'read' | 'write' | 'session' | 'admin' | 'public', body?: Record<string, unknown>];

const S = (props: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties: props, required });
const s = { type: 'string' };
const n = { type: 'integer' };
const b = { type: 'boolean' };

const itemBody = S({ name: s, catalogId: s, icon: s, category: s, spec: { ...s, description: 'Menge/Angabe, z. B. "2 kg · bio"' }, priceCents: n, dueDate: { ...s, format: 'date' }, recurDays: n, photoId: s, stock: n }, ['name']);

const ops: Op[] = [
  ['get', '/api/instance', 'Instanz-Infos (Name, Registrierung offen, VAPID-Schlüssel, Rechtliches)', 'public'],
  ['get', '/api/legal/{kind}', 'Impressum (imprint) bzw. Datenschutzerklärung (privacy): Link oder Markdown', 'public'],
  ['post', '/api/setup', 'Ersteinrichtung: erstes Konto wird Admin', 'public', S({ name: s, email: s, password: s, instanceName: s }, ['name', 'email', 'password'])],
  ['post', '/api/auth/register', 'Registrieren (offen oder mit Einladung)', 'public', S({ name: s, email: s, password: s, invite: s }, ['name', 'email', 'password'])],
  ['post', '/api/auth/login', 'Anmelden (setzt Sitzungs-Cookie)', 'public', S({ email: s, password: s }, ['email', 'password'])],
  ['post', '/api/auth/logout', 'Abmelden', 'public'],
  ['post', '/api/auth/forgot', 'Passwort-Link anfordern', 'public', S({ email: s }, ['email'])],
  ['post', '/api/auth/reset', 'Passwort mit Token setzen', 'public', S({ token: s, password: s }, ['token', 'password'])],
  ['get', '/api/me', 'Eigenes Konto', 'read'],
  ['patch', '/api/me', 'Konto-Einstellungen ändern', 'write', S({ name: s, lang: s, theme: s, notifyPush: b, notifyDigest: b, defaultListId: s })],
  ['get', '/api/me/export', 'Datenexport (DSGVO) als JSON', 'read'],
  ['post', '/api/me/import', 'Kiepe-Export importieren', 'write'],
  ['get', '/api/lists', 'Eigene Listen', 'read'],
  ['post', '/api/lists', 'Liste anlegen', 'write', S({ name: s, kind: { type: 'string', enum: ['shopping', 'pantry', 'template'] }, theme: s, icon: s }, ['name'])],
  ['get', '/api/lists/{id}', 'Liste mit Artikeln und Mitgliedern', 'read'],
  ['patch', '/api/lists/{id}', 'Liste ändern (Name, Thema, Sortierung, Budget, Geschäft)', 'write', S({ name: s, theme: s, icon: s, sortMode: s, sectionOrder: { type: 'array', items: s }, storeId: s, budgetCents: n, currency: s })],
  ['delete', '/api/lists/{id}', 'Liste löschen (Besitzer) bzw. verlassen', 'write'],
  ['post', '/api/lists/{id}/items', 'Artikel hinzufügen (mehrere). Optionaler Header Idempotency-Key verhindert Doppel bei Wiederholungen', 'write', S({ items: { type: 'array', items: itemBody } }, ['items'])],
  ['patch', '/api/lists/{id}/items/{itemId}', 'Artikel ändern / abhaken (status)', 'write', S({ ...itemBody.properties, status: { type: 'string', enum: ['open', 'done'] } })],
  ['post', '/api/add', 'Schnell hinzufügen (Siri/Kurzbefehle): Freitext, Liste per ID oder Name, ohne Liste die Standardliste. ?format=text liefert nur den Satz zum Vorlesen', 'write', S({ list: s, text: s, items: { type: 'array', items: s } })],
  ['post', '/api/lists/{id}/items/reorder', 'Eigene Reihenfolge (Sortierung „manual“): Artikel-IDs in der neuen Reihenfolge', 'write', S({ ids: { type: 'array', items: s } }, ['ids'])],
  ['post', '/api/lists/{id}/items/{itemId}/quantity', 'Menge um delta Schritte ändern (+1/−1, relativ). Optionaler Header Idempotency-Key', 'write', S({ delta: n }, ['delta'])],
  ['post', '/api/lists/{id}/items/{itemId}/toggle', 'Artikel abhaken bzw. zurückholen', 'write'],
  ['delete', '/api/lists/{id}/items/{itemId}', 'Artikel löschen', 'write'],
  ['post', '/api/lists/{id}/bulk', 'Sammelaktion: complete_all, clear_recent, complete_ids, reopen_ids, delete_ids', 'write', S({ action: s, ids: { type: 'array', items: s } }, ['action'])],
  ['post', '/api/lists/{id}/apply', 'Artikel einer Vorlage/Liste übernehmen', 'write', S({ sourceListId: s, onlyOpen: b }, ['sourceListId'])],
  ['post', '/api/lists/{id}/invite', 'Liste teilen (Link oder E-Mail)', 'write', S({ email: s, role: s, maxUses: n, days: n })],
  ['post', '/api/lists/{id}/notify', 'Mitglieder benachrichtigen', 'write', S({ type: { type: 'string', enum: ['going', 'done', 'add_request', 'changed', 'message'] }, message: s }, ['type'])],
  ['get', '/api/lists/{id}/activity', 'Aktivitätsverlauf', 'read'],
  ['get', '/api/lists/{id}/history', 'Einkaufsverlauf', 'read'],
  ['get', '/api/lists/{id}/live', 'WebSocket für Echtzeit-Änderungen', 'read'],
  ['get', '/api/lists/{id}/guest-links', 'Aktive Gast-Links der Liste (Besitzer)', 'read'],
  ['post', '/api/lists/{id}/guest-links', 'Gast-Link erstellen (Besitzer): permission read|check|edit, expiry 24h|7d|30d|never', 'write', S({ permission: s, expiry: s, label: s })],
  ['delete', '/api/lists/{id}/guest-links/{linkId}', 'Gast-Link widerrufen (Besitzer)', 'write'],
  ['get', '/api/guest', 'Gast: Liste über Gast-Token (Header X-Guest-Token)', 'public'],
  ['post', '/api/guest/items', 'Gast: Artikel hinzufügen (Recht edit, optional Idempotency-Key)', 'public', S({ items: { type: 'array', items: itemBody } }, ['items'])],
  ['post', '/api/guest/items/{itemId}/status', 'Gast: abhaken/zurückholen (Recht check)', 'public', S({ status: { type: 'string', enum: ['open', 'done'] } }, ['status'])],
  ['delete', '/api/guest/items/{itemId}', 'Gast: Artikel löschen (Recht edit)', 'public'],
  ['get', '/api/catalog/search', 'Katalogsuche (?q=)', 'read'],
  ['get', '/api/recipes', 'Rezepte', 'read'],
  ['post', '/api/recipes', 'Rezept anlegen', 'write', S({ title: s, servings: n, ingredients: { type: 'array', items: s }, instructions: s, sourceUrl: s, imageUrl: s, tags: { type: 'array', items: s } }, ['title'])],
  ['post', '/api/recipes/import', 'Rezept von URL lesen (schema.org JSON-LD), ohne zu speichern', 'write', S({ url: s }, ['url'])],
  ['get', '/api/recipes/{id}', 'Rezept', 'read'],
  ['patch', '/api/recipes/{id}', 'Rezept ändern', 'write'],
  ['delete', '/api/recipes/{id}', 'Rezept löschen', 'write'],
  ['post', '/api/recipes/{id}/to-list', 'Zutaten auf Liste (skaliert)', 'write', S({ listId: s, servings: n, only: { type: 'array', items: n } }, ['listId'])],
  ['get', '/api/mealplan', 'Essensplan (?from=&to=)', 'read'],
  ['post', '/api/mealplan', 'Mahlzeit planen', 'write', S({ day: s, slot: s, recipeId: s, title: s, servings: n }, ['day'])],
  ['delete', '/api/mealplan/{id}', 'Mahlzeit entfernen', 'write'],
  ['post', '/api/mealplan/to-list', 'Zutaten eines Zeitraums auf Liste', 'write', S({ listId: s, from: s, to: s }, ['listId', 'from', 'to'])],
  ['get', '/api/cards', 'Kundenkarten', 'read'],
  ['post', '/api/cards', 'Kundenkarte anlegen', 'write', S({ name: s, code: s, format: { type: 'string', enum: ['ean13', 'code128', 'qr'] }, color: s, note: s }, ['name', 'code', 'format'])],
  ['delete', '/api/cards/{id}', 'Kundenkarte löschen', 'write'],
  ['get', '/api/stores', 'Geschäfte mit Gang-Reihenfolge', 'read'],
  ['delete', '/api/stores/{id}/learned', 'Gelernte Bereichs-Reihenfolge eines Geschäfts vergessen', 'write'],
  ['post', '/api/stores', 'Geschäft anlegen', 'write', S({ name: s, sectionOrder: { type: 'array', items: s } }, ['name'])],
  ['get', '/api/stats', 'Statistik (Top-Artikel, Monate, Ausgaben)', 'read'],
  ['get', '/api/learned', 'Gelernte Begriffe', 'read'],
  ['post', '/api/learned', 'Korrektur lernen', 'write', S({ term: s, catalogId: s, name: s, icon: s, category: s }, ['term'])],
  ['get', '/api/tokens', 'Eigene API-Tokens', 'session'],
  ['post', '/api/tokens', 'API-Token erzeugen', 'session', S({ name: s, scopes: { type: 'array', items: { type: 'string', enum: ['read', 'write'] } }, days: n }, ['name', 'scopes'])],
  ['delete', '/api/tokens/{id}', 'API-Token widerrufen', 'session'],
  ['get', '/api/admin/users', 'Admin: Nutzer', 'admin'],
  ['get', '/api/admin/settings', 'Admin: Einstellungen', 'admin'],
  ['get', '/api/admin/audit', 'Admin: Protokoll', 'admin'],
];

export function openApiSpec(server: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, path, summary, scope, body] of ops) {
    const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: s }));
    paths[path] ??= {};
    paths[path][method] = {
      summary,
      tags: [path.split('/')[2]],
      ...(params.length ? { parameters: params } : {}),
      ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
      security: scope === 'public' ? [] : scope === 'session' || scope === 'admin' ? [{ session: [] }] : [{ bearer: [scope] }, { session: [] }],
      'x-scope': scope,
      responses: { 200: { description: 'OK' }, 400: { description: 'Ungültige Eingabe' }, 401: { description: 'Nicht angemeldet' }, 403: { description: 'Keine Berechtigung' }, 404: { description: 'Nicht gefunden' } },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Kiepe API', version: pkg.version,
      description: 'REST-API von Kiepe. Authentifizierung mit persönlichem Zugangstoken: `Authorization: Bearer kp_…`. Tokens haben die Bereiche `read` und/oder `write`. Der MCP-Server liegt unter `/mcp`.',
    },
    servers: [{ url: server }],
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'Persönliches Zugangstoken (Einstellungen → API & MCP)' },
        session: { type: 'apiKey', in: 'cookie', name: 'kiepe_session', description: 'Browser-Sitzung; schreibende Anfragen brauchen zusätzlich X-CSRF-Token' },
      },
    },
    paths,
  };
}
