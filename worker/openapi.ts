import pkg from '../package.json';
// OpenAPI 3.1 Beschreibung der REST-API (für Personal Access Tokens).
type Op = [method: string, path: string, summary: string, scope: 'read' | 'write' | 'session' | 'admin' | 'public', body?: Record<string, unknown>];

const S = (props: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties: props, required });
const s = { type: 'string' };
const n = { type: 'integer' };
const b = { type: 'boolean' };

const itemBody = S({ name: s, catalogId: s, icon: s, category: s, spec: { ...s, description: 'Menge/Angabe, z. B. "2 kg · bio"' }, priceCents: n, dueDate: { ...s, format: 'date' }, recurDays: n, photoId: s, stock: n }, ['name']);

const lines = { type: 'array', items: s };
const recipeBody = S({
  title: s, description: s, servings: n, yieldText: s, prepMin: n, cookMin: n, totalMin: n,
  ingredients: { ...lines, description: 'Eine Zutat pro Eintrag, Menge zuerst ("200 g Mehl"); Abschnitte als "# Für den Teig"' },
  steps: { ...lines, description: 'Ein Schritt pro Eintrag; Abschnitte als "# Soße"' },
  notes: s, nutrition: { type: 'object' }, tags: lines, sourceUrl: s, sourceName: s, author: s, imageUrl: s, rating: n, favorite: b, cookbookId: s, folderIds: lines,
}, ['title']);

const ops: Op[] = [
  ['get', '/api/instance', 'Instanz-Infos (Name, Registrierung offen, VAPID-Schlüssel, Rechtliches)', 'public'],
  ['get', '/api/legal/{kind}', 'Impressum (imprint) bzw. Datenschutzerklärung (privacy): Link oder Markdown', 'public'],
  ['post', '/api/setup', 'Ersteinrichtung: erstes Konto wird Admin', 'public', S({ name: s, email: s, password: s, instanceName: s }, ['name', 'email', 'password'])],
  ['post', '/api/auth/register', 'Registrieren (offen oder mit Einladung)', 'public', S({ name: s, email: s, password: s, invite: s }, ['name', 'email', 'password'])],
  ['post', '/api/auth/login', 'Anmelden (setzt Sitzungs-Cookie); mit invite wird eine Listen-Einladung gleich angenommen', 'public', S({ email: s, password: s, invite: s }, ['email', 'password'])],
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
  ['post', '/api/lists/{id}/invite', 'Liste teilen (Link, E-Mail oder Konto aus der Personensuche); bestehende Konten bekommen eine Einladung in der App', 'write', S({ email: s, userId: s, role: s, maxUses: n, days: n })],
  ['get', '/api/invitations', 'Eigene offene Einladungen (Listen, Kochbücher, Haushalt)', 'read'],
  ['post', '/api/invitations', 'Jemanden einladen: kind = list | cookbook | household', 'write', S({ kind: s, targetId: s, userId: s, email: s, role: s }, ['kind', 'targetId'])],
  ['get', '/api/invitations/sent', 'Offene Einladungen zu einem Ziel, ?kind=&id=', 'read'],
  ['delete', '/api/invitations/{id}', 'Einladung zurückziehen', 'write'],
  ['post', '/api/recipes/{id}/share-person', 'Rezept mit einer Person teilen (gemeinsames Kochbuch, wird bei Bedarf angelegt)', 'write', S({ userId: s, email: s })],
  ['post', '/api/invitations/{id}/accept', 'Einladung annehmen', 'write'],
  ['post', '/api/invitations/{id}/decline', 'Einladung ablehnen', 'write'],
  ['get', '/api/users/search', 'Personen per Name/E-Mail finden (nur wenn der Admin die Personensuche eingeschaltet hat), ?q= und optional &kind=&id= für den Status', 'read'],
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
  ['get', '/api/recipes', 'Bibliothek: Rezepte aller Kochbücher, Kochbücher, Ordner (auch intelligente) und Tag-Farben', 'read'],
  ['post', '/api/recipes', 'Rezept anlegen. Zutaten und Schritte als Zeilen, Abschnitte als "# Name"', 'write', recipeBody],
  ['post', '/api/recipes/bulk', 'Bis zu 25 Rezepte auf einmal anlegen (Import). Doppelte per sourceUid bzw. Link+Titel: überspringen, aktualisieren oder kopieren', 'write', S({ cookbookId: s, duplicates: { type: 'string', enum: ['skip', 'update', 'copy'] }, recipes: { type: 'array', items: recipeBody } }, ['recipes'])],
  ['post', '/api/recipes/import', 'Rezept von einer Webseite oder aus einem Social-Media-Beitrag (Instagram, TikTok, YouTube, Pinterest, Facebook, Threads, X) lesen, ohne zu speichern. Optional html = Seiteninhalt, auf dem eigenen Gerät abgerufen (wenn die Plattform Server aussperrt); ai = auto|force|off', 'write', S({ url: s, html: s, ai: { type: 'string', enum: ['auto', 'force', 'off'] } }, ['url'])],
  ['get', '/api/recipes/image-proxy', 'Bild einer fremden Seite abrufen (?url=), z. B. zum Verkleinern im Browser', 'read'],
  ['get', '/api/recipes/{id}', 'Rezept mit Rolle, Kochverlauf und öffentlichem Link', 'read'],
  ['patch', '/api/recipes/{id}', 'Rezept ändern (nur übergebene Felder), folderIds setzt die Ordner', 'write', recipeBody],
  ['delete', '/api/recipes/{id}', 'Rezept löschen', 'write'],
  ['post', '/api/recipes/{id}/duplicate', 'Rezept duplizieren (optional in anderes Kochbuch)', 'write', S({ cookbookId: s, title: s })],
  ['post', '/api/recipes/{id}/move', 'In ein anderes Kochbuch verschieben', 'write', S({ cookbookId: s }, ['cookbookId'])],
  ['get', '/api/recipes/{id}/image', 'Titelbild', 'read'],
  ['put', '/api/recipes/{id}/image', 'Titelbild hochladen (Rohdaten JPEG/PNG/WebP/GIF/AVIF, max. 1,2 MB)', 'write'],
  ['post', '/api/recipes/{id}/image-from-url', 'Titelbild von einer Adresse übernehmen', 'write', S({ url: s }, ['url'])],
  ['delete', '/api/recipes/{id}/image', 'Titelbild entfernen', 'write'],
  ['post', '/api/recipes/{id}/cooked', 'Als gekocht vermerken (Kochverlauf), optional Notiz und Bewertung', 'write', S({ servings: n, note: s, rating: n })],
  ['post', '/api/recipes/{id}/to-list', 'Zutaten (skaliert) auf eine Liste; only = Zeilennummern der Zutaten', 'write', S({ listId: s, servings: n, only: { type: 'array', items: n } }, ['listId'])],
  ['post', '/api/recipes/{id}/share', 'Öffentlichen Link erstellen (ohne Konto lesbar)', 'write'],
  ['delete', '/api/recipes/{id}/share', 'Öffentlichen Link widerrufen', 'write'],
  ['get', '/api/public/recipes/{token}', 'Öffentlich geteiltes Rezept', 'public'],
  ['post', '/api/recipe-folders', 'Ordner anlegen; mit rule ein intelligenter Ordner (tags, anyTags, maxMinutes, minRating, favorite, query, notCookedDays, neverCooked)', 'write', S({ cookbookId: s, name: s, rule: { type: 'object' } }, ['name'])],
  ['patch', '/api/recipe-folders/{id}', 'Ordner ändern', 'write', S({ name: s, rule: { type: 'object' }, position: n })],
  ['delete', '/api/recipe-folders/{id}', 'Ordner löschen (Rezepte bleiben)', 'write'],
  ['post', '/api/recipe-folders/{id}/recipes', 'Rezepte in einen Ordner legen bzw. herausnehmen', 'write', S({ add: { type: 'array', items: s }, remove: { type: 'array', items: s } })],
  ['put', '/api/recipe-tags', 'Tag-Farbe setzen (color null entfernt sie)', 'write', S({ cookbookId: s, name: s, color: s }, ['cookbookId', 'name'])],
  ['post', '/api/recipe-tags/rename', 'Tag in allen Rezepten eines Kochbuchs umbenennen oder löschen (to null)', 'write', S({ cookbookId: s, from: s, to: s }, ['cookbookId', 'from'])],
  ['get', '/api/cookbooks', 'Kochbücher (eigene und gemeinsame)', 'read'],
  ['post', '/api/cookbooks', 'Kochbuch anlegen', 'write', S({ name: s, color: s }, ['name'])],
  ['patch', '/api/cookbooks/{id}', 'Kochbuch umbenennen / Farbe', 'write', S({ name: s, color: s })],
  ['delete', '/api/cookbooks/{id}', 'Kochbuch samt Rezepten löschen (Besitz)', 'write'],
  ['get', '/api/cookbooks/{id}/members', 'Mitglieder und offene Einladungen', 'read'],
  ['patch', '/api/cookbooks/{id}/members/{userId}', 'Rolle ändern (editor, viewer)', 'write', S({ role: s }, ['role'])],
  ['delete', '/api/cookbooks/{id}/members/{userId}', 'Mitglied entfernen bzw. Kochbuch verlassen', 'write'],
  ['post', '/api/cookbooks/{id}/invites', 'Einladungslink erstellen', 'write', S({ role: s, days: n })],
  ['get', '/api/cookbook-invites/{token}', 'Einladung ansehen', 'read'],
  ['post', '/api/cookbook-invites/{token}/accept', 'Einladung annehmen', 'write'],
  ['get', '/api/mealplan', 'Essensplan (?from=&to=), eigene und gemeinsame Einträge', 'read'],
  ['post', '/api/mealplan', 'Mahlzeit planen', 'write', S({ day: s, slot: s, recipeId: s, title: s, servings: n, note: s }, ['day'])],
  ['patch', '/api/mealplan/{id}', 'Mahlzeit verschieben / ändern', 'write', S({ day: s, slot: s, servings: n, note: s })],
  ['delete', '/api/mealplan/{id}', 'Mahlzeit entfernen', 'write'],
  ['post', '/api/mealplan/to-list', 'Zutaten eines Zeitraums auf Liste', 'write', S({ listId: s, from: s, to: s, ids: { type: 'array', items: s } }, ['listId', 'from', 'to'])],
  ['get', '/api/today', 'Startbildschirm „Heute“: Notiz (Textstücke mit Links), Gericht des Abends, Stand der Standardliste; ?day=YYYY-MM-DD (Datum des Geräts)', 'read'],
  ['get', '/api/ai', 'Ist Workers AI eingerichtet? Mit Kontingent für KI-Bilder', 'read'],
  ['get', '/api/ai/images', 'Kontingent für KI-Bilder (Tageslimit, verbraucht, übrig; passt sich automatisch an)', 'read'],
  ['post', '/api/ai/image', 'KI-Bild erstellen (Icon, Rezeptfoto, Produktfoto); Antwort: data:-URL, wird nicht gespeichert', 'write', S({ kind: { type: 'string', enum: ['icon', 'recipe', 'photo'] }, subject: s, details: s }, ['kind', 'subject'])],
  ['get', '/api/cards', 'Kundenkarten', 'read'],
  ['post', '/api/cards', 'Kundenkarte anlegen', 'write', S({ name: s, code: s, format: { type: 'string', enum: ['ean13', 'code128', 'qr'] }, color: s, note: s }, ['name', 'code', 'format'])],
  ['delete', '/api/cards/{id}', 'Kundenkarte löschen', 'write'],
  ['get', '/api/stores', 'Geschäfte mit Gang-Reihenfolge', 'read'],
  ['delete', '/api/stores/{id}/learned', 'Gelernte Bereichs-Reihenfolge eines Geschäfts vergessen', 'write'],
  ['post', '/api/stores', 'Geschäft anlegen', 'write', S({ name: s, sectionOrder: { type: 'array', items: s } }, ['name'])],
  ['post', '/api/lists/{id}/receipt', 'Kassenbon lesen (Workers AI): Foto als data:-URL; Antwort mit Positionen, Preisen und Zuordnung zu Artikeln der Liste, speichert nichts', 'write', S({ image: s, storeId: s }, ['image'])],
  ['post', '/api/lists/{id}/receipt/apply', 'Kassenbon übernehmen: gewählte Artikel abhaken, Preise speichern', 'write', S({ lines: { type: 'array', items: S({ itemId: s, name: s, priceCents: n, check: { type: 'boolean' }, quantity: n }, ['name', 'priceCents', 'check']) }, storeId: s, date: s }, ['lines'])],
  ['get', '/api/prices', 'Letzte Preise je Laden für einen Artikel (?name= oder ?catalogId=)', 'read'],
  ['get', '/api/prices/trends', 'Preisentwicklung der Artikel (Veränderung in Prozent, ?days=90)', 'read'],
  ['get', '/api/stats', 'Statistik (Top-Artikel, Monate, Ausgaben)', 'read'],
  ['get', '/api/learned', 'Gelernte Begriffe', 'read'],
  ['post', '/api/learned', 'Korrektur lernen', 'write', S({ term: s, catalogId: s, name: s, icon: s, category: s }, ['term'])],
  ['get', '/api/tokens', 'Eigene API-Tokens', 'session'],
  ['post', '/api/tokens', 'API-Token erzeugen', 'session', S({ name: s, scopes: { type: 'array', items: { type: 'string', enum: ['read', 'write'] } }, days: n }, ['name', 'scopes'])],
  ['delete', '/api/tokens/{id}', 'API-Token widerrufen', 'session'],
  ['get', '/api/admin/users', 'Admin: Nutzer', 'admin'],
  ['get', '/api/admin/settings', 'Admin: Einstellungen', 'admin'],
  ['get', '/api/admin/audit', 'Admin: Protokoll', 'admin'],
  ['get', '/api/admin/ai', 'Admin: KI-Verbrauch und Limits der KI-Bilder', 'admin'],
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
