import { Hono } from 'hono';
import { migrateProducts } from './products-backfill';
import { todayRoutes } from './routes/today';
import { aiWeekRoutes } from './routes/aiweek';
import { articleRoutes } from './routes/articles';
import { receiptRoutes } from './routes/receipt';
import { bonReminders } from './bons';
import { iconResponse } from './icons';
import type { AppEnv, Env } from './env';
import { ensureSchema, getSetting, getSettings } from './db';
import { authenticate } from './auth';
import { HttpError, baseUrl, escapeHtml } from './util';
import { publicRoutes } from './routes/public';
import { meRoutes } from './routes/me';
import { invitationRoutes } from './routes/invitations';
import { listRoutes } from './routes/lists';
import { adminRoutes } from './routes/admin';
import { quickAddRoutes } from './routes/quickadd';
import { shortcutFile, shortcutRoutes } from './routes/shortcut';
import { recipeRoutes, publicRecipe } from './routes/recipes';
import { extraRoutes, mealPlanIcs } from './routes/extras';
import { formatMinutes, makeAheadStep } from '../shared/recipe/steps';
import { totalTime } from '../shared/recipe/model';
import { pushToUsers } from './push';
import { sha256 } from './util';
import { photoResponse } from './photos';
import { mcpHandler } from './mcp';
import { setRestApp } from './mcp-kit';
import { guestRoutes } from './guest';
import { openApiSpec } from './openapi';
import { sendMail } from './email';
import { bumpLibraryRev, mayChangeLibrary } from './etag';
import { blockedAt, budgetsFrom, guardDb, guardError, guardOf } from './d1guard';
import { kindOfException, normalizePath, recordError } from './errors';
import { dailyMaintenance } from './maintenance';
import { oauthRoutes, oauthTokenRoutes } from './routes/oauth';
import { extensionExchange, extensionRoutes } from './routes/extensions';
import { withRequestContext } from './extensions';

export { ListHub } from './hub';

const app = new Hono<AppEnv>();
setRestApp(app);
/** Zuletzt gesehene Stufe der D1-Schutzschaltung in diesem Isolate (nur ein Wechsel nach oben kommt in die Fehlerübersicht). */
let lastSaverLevel = 0;

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.code, message: err.message }, err.status as 400);
  console.error(err);
  // Fehlerübersicht (gedrosselt, siehe worker/errors.ts); Pfad ohne IDs, Meldung gekürzt
  const rec = recordError(c.env, { kind: kindOfException(err), code: 'internal', message: String((err as Error)?.message ?? err), path: `${c.req.method} ${normalizePath(c.req.path)}`, userId: c.get('auth')?.user.id });
  try { c.executionCtx.waitUntil(rec); } catch { void rec; }
  return c.json({ error: 'internal', message: 'Da ist etwas schiefgelaufen. Bitte versuch es gleich noch einmal.' }, 500);
});

// Erweiterungen: welche Erweiterung handelt (kein Webhook-Echo) und Zustellungen, die nach der Antwort weiterlaufen
app.use('*', async (c, next) => {
  const { ctx, run } = withRequestContext(() => next());
  try { await run; } finally {
    if (ctx.tasks.length) { const all = Promise.allSettled(ctx.tasks); try { c.executionCtx.waitUntil(all); } catch { void all; } }
  }
});

app.use('*', async (c, next) => {
  await ensureSchema(c.env);
  // D1-Schutzschaltung: Stufe aus dem Isolate-Zähler (höchstens alle 60 s eine Abfrage), bei Bedarf Sparmodus / Sperre
  const guard = guardOf(c.env.DB);
  let level = 0;
  if (guard) {
    await guard.refresh();
    const st = guard.status(budgetsFrom(await getSettings(c.env)));
    level = st.level;
    if (level) c.header('x-kiepe-saver', String(level));
    if (level > lastSaverLevel) {
      const rec = recordError(c.env, { kind: 'd1', code: level === 2 ? 'critical' : 'saver', message: level === 2 ? `D1-Tageslimit fast erreicht (${Math.round(st.pct * 100)} %): kritischer Modus` : `D1-Tageskontingent zu ${Math.round(st.pct * 100)} % verbraucht: Sparmodus`, path: '' });
      try { c.executionCtx.waitUntil(rec); } catch { void rec; }
    }
    lastSaverLevel = level;
    const blocked = blockedAt(st.level, c.req.method, c.req.path);
    if (blocked) { c.header('retry-after', '3600'); throw guardError(st.level, blocked); }
  }
  try {
    await next();
  } finally {
    try { guard?.flushIfDue((p) => c.executionCtx.waitUntil(p)); } catch { guard?.flushIfDue(); }
  }
  // Rezept-Bibliothek: jede mögliche Änderung zählt die Revision hoch, damit GET /api/recipes per ETag 304 antworten kann
  if (c.res.status < 400 && mayChangeLibrary(c.req.method, c.req.path)) await bumpLibraryRev(c.env).catch(() => undefined);
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'strict-origin-when-cross-origin');
  c.header('x-frame-options', 'DENY');
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});

app.get('/api/health', (c) => c.json({ ok: true }));
app.get('/api/openapi.json', (c) => c.json(openApiSpec(baseUrl(c.req.raw, c.env))));
app.all('/mcp', mcpHandler);
// Teilen-Ziel ohne Service Worker (erster Start): Text/Link weiterreichen, Dateien landen beim nächsten Mal über den Service Worker
app.post('/share', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const q = new URLSearchParams();
  for (const k of ['title', 'text', 'url']) { const v = form?.get(k); if (typeof v === 'string' && v) q.set(k, v.slice(0, 4000)); }
  const file = form?.get('file');
  return c.redirect(file && typeof file !== 'string' ? '/bons' : `/share?${q}`, 303);
});
app.get('/api/icons/:id', (c) => iconResponse(c.env, c.req.param('id')));
app.get('/api/shortcut/file/:name', shortcutFile);

// Öffentliche Rezept-Links: ohne Anmeldung lesbar
app.get('/api/public/recipes/:token', async (c) => {
  const r = await publicRecipe(c.env, c.req.param('token'));
  if (!r) throw new HttpError(404, 'not_found', 'Dieses Rezept ist nicht (mehr) geteilt.');
  const { imageId: _i, ...recipe } = r;
  c.env.DB.prepare('UPDATE recipe_shares SET views = views + 1 WHERE token = ?').bind(c.req.param('token')).run().catch(() => undefined);
  return c.json({ recipe, instance: (await getSetting(c.env, 'instance_name')) ?? 'Kiepe' });
});
app.get('/api/public/recipes/:token/image', async (c) => {
  const r = await publicRecipe(c.env, c.req.param('token'));
  if (!r?.imageId) throw new HttpError(404, 'not_found', 'Kein Bild');
  return photoResponse(c.env, r.imageId, 'public, max-age=86400');
});
/** Vorschau in Messengern: Titel, Beschreibung und Bild als Open-Graph-Tags in die App-Seite schreiben. */
app.get('/r/:token', async (c) => {
  const page = await c.env.ASSETS.fetch(new Request(new URL('/', c.req.url)));
  let html = await page.text();
  const r = await publicRecipe(c.env, c.req.param('token')).catch(() => null);
  if (r) {
    const base = baseUrl(c.req.raw, c.env);
    const token = c.req.param('token');
    const inst = (await getSetting(c.env, 'instance_name').catch(() => null)) ?? 'Kiepe';
    const img = r.imageId ? `${base}/api/public/recipes/${token}/image` : r.imageUrl;
    const n = r.ingredients.filter((l) => !l.startsWith('#') && l.trim()).length;
    const t = totalTime(r);
    // „12 Zutaten · 55 Min. · 4 Portionen“, danach die Beschreibung oder die ersten Zutaten
    const facts = [n ? `${n} ${n === 1 ? 'Zutat' : 'Zutaten'}` : '', t ? formatMinutes(t, 'de') : '', r.servings ? `${r.servings} Portionen` : ''].filter(Boolean).join(' · ');
    const lead = (r.description || r.ingredients.filter((l) => !l.startsWith('#')).slice(0, 6).map((l) => l.replace(/^[\d.,/½¼¾\s]+(?:g|kg|ml|l|EL|TL|Stück|Prise|Bund)?\s*/i, '')).join(', ')).replace(/\s+/g, ' ').trim();
    const desc = (facts && lead ? `${facts} – ${lead}` : facts || lead).slice(0, 200);
    const url = `${base}/r/${token}`;
    const tags = [
      `<title>${escapeHtml(r.title)}</title>`,
      `<meta property="og:type" content="article">`,
      `<meta property="og:site_name" content="${escapeHtml(inst)}">`,
      `<meta property="og:locale" content="de_DE">`,
      `<meta property="og:title" content="${escapeHtml(r.title)}">`,
      `<meta property="og:description" content="${escapeHtml(desc)}">`,
      `<meta name="description" content="${escapeHtml(desc)}">`,
      `<meta property="og:url" content="${escapeHtml(url)}">`,
      `<link rel="canonical" href="${escapeHtml(url)}">`,
      `<meta name="twitter:title" content="${escapeHtml(r.title)}">`,
      `<meta name="twitter:description" content="${escapeHtml(desc)}">`,
      img ? `<meta property="og:image" content="${escapeHtml(img)}"><meta property="og:image:alt" content="${escapeHtml(r.title)}"><meta name="twitter:image" content="${escapeHtml(img)}"><meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`,
    ].join('');
    html = html.replace(/<title>[^<]*<\/title>/, tags);
  }
  return c.html(html, 200, { 'cache-control': 'no-store' });
});

// Kalender-Abo des Essensplans: geheimer Link statt Anmeldung (Kalender-Apps können keine Cookies)
app.get('/api/mealplan/calendar.ics', async (c) => {
  const t = c.req.query('t') ?? '';
  const row = /^[A-Za-z0-9]{20,40}$/.test(t) ? await c.env.DB.prepare('SELECT user_id FROM calendar_tokens WHERE token_hash = ?').bind(await sha256(t)).first<{ user_id: string }>() : null;
  if (!row) return c.text('Kalender-Link ungültig', 404);
  return c.body(await mealPlanIcs(c.env, row.user_id, baseUrl(c.req.raw, c.env)), 200, { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=900' });
});

// Gast-Links: eigene Authentifizierung per Token-Header, daher vor der Sitzungs-/CSRF-Prüfung
app.route('/api/guest', guestRoutes);
// Erweiterung tauscht ihren Verbinden-Code gegen Token und Webhook-Schlüssel (ohne Sitzung)
app.route('/api', extensionExchange);
// Kiepe-App: Tokens holen und erneuern (ohne Sitzung)
app.route('/api', oauthTokenRoutes);
app.use('/api/*', authenticate);
app.route('/api', publicRoutes);
app.route('/api', meRoutes);
app.route('/api', todayRoutes);
app.route('/api', aiWeekRoutes);
app.route('/api', receiptRoutes);
app.route('/api', articleRoutes);
app.route('/api', invitationRoutes);
app.route('/api', recipeRoutes);
app.route('/api', extraRoutes);
app.route('/api', extensionRoutes);
app.route('/api', oauthRoutes);
app.route('/api/lists', listRoutes);
app.route('/api', quickAddRoutes);
app.route('/api/shortcut', shortcutRoutes);
app.route('/api/admin', adminRoutes);
app.all('/api/*', (c) => c.json({ error: 'not_found', message: 'Unbekannter Endpunkt' }, 404));

/** Tägliche Aufgaben: Aufräumen und E-Mail-Tagesüberblick für Mitglieder, die ihn aktiviert haben. */
async function daily(env: Env) {
  await ensureSchema(env);
  const guard = guardOf(env.DB);
  if (guard) await guard.refresh(true);
  const critical = !!guard && guard.status(budgetsFrom(await getSettings(env))).level === 2;
  const t = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
    env.DB.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(t),
    env.DB.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').bind(t - 864e5),
    env.DB.prepare('DELETE FROM app_logins WHERE expires_at < ?').bind(t),
    env.DB.prepare('DELETE FROM app_inbox WHERE created_at < ?').bind(t - 7 * 864e5),
    env.DB.prepare('DELETE FROM email_tokens WHERE expires_at < ?').bind(t),
    env.DB.prepare('DELETE FROM idempotency_keys WHERE created_at < ?').bind(t - 7 * 864e5),
    env.DB.prepare('DELETE FROM guest_links WHERE (revoked = 1 OR (expires_at IS NOT NULL AND expires_at < ?)) AND created_at < ?').bind(t - 30 * 864e5, t - 30 * 864e5),
    env.DB.prepare('DELETE FROM activity WHERE created_at < ?').bind(t - 90 * 864e5),
    env.DB.prepare('DELETE FROM audit_log WHERE created_at < ?').bind(t - 365 * 864e5),
    env.DB.prepare('DELETE FROM photos WHERE r2 = 0 AND created_at < ? AND id NOT IN (SELECT photo_id FROM list_items WHERE photo_id IS NOT NULL) AND id NOT IN (SELECT image_id FROM recipes WHERE image_id IS NOT NULL) AND id NOT IN (SELECT photo_id FROM recipe_photos) AND id NOT IN (SELECT file_id FROM receipts WHERE file_id IS NOT NULL)').bind(t - 7 * 864e5),
    env.DB.prepare("DELETE FROM settings WHERE key LIKE 'rev_d1_:%' AND substr(key, 9) < ?").bind(new Date(t - 3 * 864e5).toISOString().slice(0, 10)),
    env.DB.prepare('DELETE FROM cookbook_invites WHERE (revoked = 1 OR (expires_at IS NOT NULL AND expires_at < ?)) AND created_at < ?').bind(t - 30 * 864e5, t - 30 * 864e5),
  ]);
  await makeAheadReminders(env).catch((e) => console.error('Vorbereiten-Erinnerung', e));
  await bonReminders(env).catch((e) => console.error('Bon-Erinnerung', e));
  await migrateProducts(env, 5000).catch((e) => console.error('Produkte übernehmen', e));
  await dailyMaintenance(env, critical); // Kaufhistorie, Fehlerübersicht, Sicherung nach R2
  if (critical) return; // Tageslimit fast erreicht: Tagesüberblick-Mails entfallen heute
  const settings = await getSettings(env);
  const url = env.PUBLIC_URL ?? '';
  const { results: users } = await env.DB.prepare('SELECT id, email, name FROM users WHERE notify_digest = 1 AND disabled = 0').all<{ id: string; email: string; name: string }>();
  for (const u of users) {
    const { results } = await env.DB.prepare(
      `SELECT a.type, a.payload, l.name AS list_name, us.name AS user_name FROM activity a JOIN lists l ON l.id = a.list_id JOIN list_members m ON m.list_id = a.list_id AND m.user_id = ?
       LEFT JOIN users us ON us.id = a.user_id WHERE a.created_at > ? AND (a.user_id IS NULL OR a.user_id != ?) ORDER BY a.created_at DESC LIMIT 30`,
    ).bind(u.id, t - 864e5, u.id).all<{ type: string; payload: string; list_name: string; user_name: string | null }>();
    if (!results.length) continue;
    const rows = results.map((r) => {
      const p = JSON.parse(r.payload);
      const what = r.type === 'items_added' ? `hat ${(p.names ?? []).slice(0, 4).join(', ')} hinzugefügt`
        : r.type === 'item_done' ? `hat ${p.name} gekauft`
        : r.type === 'notify_going' ? 'ging einkaufen'
        : r.type === 'notify_done' ? 'hat den Einkauf erledigt'
        : r.type === 'member_joined' ? 'ist der Liste beigetreten'
        : 'hat die Liste geändert';
      const who = r.user_name ?? (p.guest ? (p.guest === true ? 'Ein Gast' : `${p.guest} (Gast)`) : 'Jemand');
      return { left: `${who} ${what}`, right: r.list_name };
    });
    await sendMail(env, {
      to: u.email,
      subject: `Was sich gestern auf deinen Listen getan hat`,
      heading: `Dein Tagesüberblick, ${u.name}`,
      paragraphs: ['Das haben die anderen in den letzten 24 Stunden auf euren gemeinsamen Listen gemacht.'],
      rows,
      action: url ? { label: 'Listen öffnen', url } : undefined,
      footnote: `Den Tagesüberblick kannst du in ${settings.instance_name} unter Einstellungen → Benachrichtigungen abbestellen.`,
    }).catch(() => undefined);
  }
}

/** Morgen steht etwas mit Vorlauf auf dem Plan (über Nacht, auftauen, marinieren …): heute Bescheid geben. */
async function makeAheadReminders(env: Env) {
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT p.user_id, p.cookbook_id, p.recipe_id, r.title, r.instructions FROM meal_plan p JOIN recipes r ON r.id = p.recipe_id WHERE p.day = ?`,
  ).bind(tomorrow).all<{ user_id: string; cookbook_id: string | null; recipe_id: string; title: string; instructions: string }>();
  for (const m of results) {
    const step = makeAheadStep(m.instructions.split('\n'));
    if (!step) continue;
    const users = m.cookbook_id ? (await env.DB.prepare('SELECT user_id FROM cookbook_members WHERE cookbook_id = ?').bind(m.cookbook_id).all<{ user_id: string }>()).results.map((u) => u.user_id) : [m.user_id];
    await pushToUsers(env, [...new Set(users)], { title: `Morgen: ${m.title}`, body: `Heute schon vorbereiten: ${step.slice(0, 140)}`, url: `/recipes/${m.recipe_id}`, tag: `prep-${m.recipe_id}-${tomorrow}` }).catch(() => undefined);
  }
}

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => app.fetch(req, { ...env, DB: guardDb(env.DB) } satisfies Env, ctx),
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const guarded = { ...env, DB: guardDb(env.DB) } satisfies Env;
    ctx.waitUntil(daily(guarded).finally(() => guardOf(guarded.DB)?.flush()));
  },
} satisfies ExportedHandler<Env>;
