// Erweiterungen: installieren, verbinden, verwalten (Einstellungen), Links an Rezeptseite und Essensplan, Doku in der App.
// Format und Ablauf: docs/ERWEITERUNGEN.md
import { useEffect, useState } from 'preact/hooks';
import { del, get, patch, post } from '../api';
import { getLang } from '../i18n';
import { errorToast, toast } from '../store';
import { Button, Field, Glyph, Sheet, Spinner, Switch, confirmDialog, copyText, relTime } from '../ui';
import { Markdown } from './Legal';
import { PERMISSION_TEXT, fillTemplate, type ExtManifest, type ExtPermission, type LinkPlace } from '../../../shared/extensions';
import docs from '../../../docs/ERWEITERUNGEN.md?raw';

const L = (de: string, en: string) => (getLang() === 'en' ? en : de);
export const EXT_DOCS_PATH = '/erweiterungen';

interface Ext {
  id: string; extId: string; name: string; version: string; manifest: ExtManifest; sourceUrl: string | null; enabled: boolean;
  connected: boolean; connectedAt: number | null; lastUsedAt: number | null; tokenPrefix: string | null;
  delivery: { at: number; status: number | null; error: string | null; failures: number } | null;
}
interface Preview {
  manifest: ExtManifest;
  permissions: Array<{ id: string; text: string; new: boolean }>;
  webhookHost: string | null; connectHost: string | null;
  update: { id: string; from: string } | null;
}
type Source = { manifest: unknown } | { url: string };

// ---------- Links anderer Orte (Rezeptseite, Essensplan) ----------
interface ExtLinkRow { extension: string; name: string; icon: string | null; place: LinkPlace; label: string; url: string }
let linkCache: Promise<ExtLinkRow[]> | null = null;
export function reloadExtLinks() { linkCache = null; }
export function useExtLinks(place: LinkPlace): ExtLinkRow[] {
  const [links, setLinks] = useState<ExtLinkRow[]>([]);
  useEffect(() => {
    linkCache ??= get<{ links: ExtLinkRow[] }>('/api/extensions/links').then((r) => r.links).catch(() => { linkCache = null; return []; });
    let live = true;
    void linkCache.then((all) => { if (live) setLinks(all.filter((l) => l.place === place)); });
    return () => { live = false; };
  }, [place]);
  return links;
}

/** Knöpfe für eine Menüliste (.more-list). vars: Platzhalter wie in docs/ERWEITERUNGEN.md. */
export function ExtLinkButtons({ place, vars, onOpen, asList }: { place: LinkPlace; vars: Record<string, string | undefined>; onOpen?: () => void; asList?: boolean }) {
  const links = useExtLinks(place);
  if (!links.length) return null;
  return (
    <>
      {links.map((l) => {
        const a = (
          <a href={fillTemplate(l.url, { kiepe: location.origin, ...vars })} target="_blank" rel="noopener noreferrer" onClick={() => onOpen?.()} title={l.name}>
            <span class="ext-ico" aria-hidden="true">{l.icon ?? <Glyph name="link" />}</span>{l.label}
          </a>
        );
        return asList ? <li>{a}</li> : a;
      })}
    </>
  );
}

// ---------- Doku in der App ----------
export function ExtensionDocs() {
  useEffect(() => { document.title = L('Erweiterungen: Anleitung', 'Extensions: guide'); }, []);
  return (
    <div class="page ext-docs">
      <p><a href="/settings#extensions" class="ext-back"><Glyph name="back" size={18} />{L('Zurück zu den Erweiterungen', 'Back to extensions')}</a></p>
      {getLang() === 'en' && <p class="hint">This guide is in German. The manifest format, endpoints and examples work the same in every language.</p>}
      <Markdown text={docs} />
    </div>
  );
}

// ---------- Einstellungen ----------
export function ExtensionsSection() {
  const [list, setList] = useState<Ext[] | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ p: Preview; source: Source } | null>(null);
  const [creds, setCreds] = useState<{ name: string; token: string; secret: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => get<{ allowed: boolean; extensions: Ext[] }>('/api/extensions').then((r) => { setList(r.extensions); setAllowed(r.allowed); reloadExtLinks(); }).catch(errorToast);
  useEffect(() => { void load(); }, []);
  // Zurück von der Verbinden-Seite der Erweiterung: frisch laden
  useEffect(() => { const f = () => { if (!document.hidden) void load(); }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);

  const check = async (source: Source) => {
    setBusy(true);
    try { setPreview({ p: await post<Preview>('/api/extensions/preview', source), source }); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const fromFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 64_000) { toast(L('Die Datei ist zu groß (höchstens 64 KB).', 'The file is too large (max. 64 KB).')); return; }
    try { await check({ manifest: JSON.parse(await f.text()) }); } catch { toast(L('Das ist keine gültige JSON-Datei.', 'This is not a valid JSON file.')); }
  };
  const install = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await post<{ extension: Ext }>('/api/extensions', preview.source);
      const wasUpdate = !!preview.p.update;
      setPreview(null); setUrl(''); setText('');
      toast(wasUpdate ? L('Erweiterung aktualisiert', 'Extension updated') : L('Erweiterung installiert', 'Extension installed'));
      await load();
      // Neu installiert und mit Verbinden-Seite: gleich verbinden
      if (!wasUpdate && r.extension.manifest.connect) await connect(r.extension);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const connect = async (x: Ext) => {
    try { const r = await post<{ url: string }>(`/api/extensions/${x.id}/connect`, {}); location.href = r.url; } catch (e) { errorToast(e); }
  };
  const credentials = async (x: Ext) => {
    if (x.connected && !confirmDialog(L('Neuen Zugang erzeugen? Der bisherige gilt dann nicht mehr.', 'Create new credentials? The current ones stop working.'))) return;
    try { const r = await post<{ token: string; secret: string }>(`/api/extensions/${x.id}/credentials`, {}); setCreds({ name: x.name, ...r }); void load(); } catch (e) { errorToast(e); }
  };
  const test = async (x: Ext) => {
    try {
      const r = await post<{ ok: boolean; status: number | null; error: string | null }>(`/api/extensions/${x.id}/test`, {});
      toast(r.ok ? L(`Test angekommen (${r.status})`, `Test delivered (${r.status})`) : L(`Test nicht angekommen: ${r.error ?? r.status}`, `Test failed: ${r.error ?? r.status}`));
      void load();
    } catch (e) { errorToast(e); }
  };
  const toggle = async (x: Ext, enabled: boolean) => { try { await patch(`/api/extensions/${x.id}`, { enabled }); void load(); } catch (e) { errorToast(e); } };
  const disconnect = async (x: Ext) => {
    if (!confirmDialog(L(`Verbindung zu „${x.name}“ trennen? Der Zugang wird sofort ungültig.`, `Disconnect “${x.name}”? Its access stops immediately.`))) return;
    try { await post(`/api/extensions/${x.id}/disconnect`, {}); void load(); } catch (e) { errorToast(e); }
  };
  const remove = async (x: Ext) => {
    if (!confirmDialog(L(`„${x.name}“ entfernen? Der Zugang wird widerrufen.`, `Remove “${x.name}”? Its access is revoked.`))) return;
    try { await del(`/api/extensions/${x.id}`); toast(L('Entfernt', 'Removed')); void load(); } catch (e) { errorToast(e); }
  };

  return (
    <section class="ext-section">
      <h2><span class="sec-ico"><Glyph name="link" size={18} /></span><span>{L('Erweiterungen', 'Extensions')}</span></h2>
      <p class="hint">{L('Erweiterungen verbinden Kiepe mit anderen Programmen, z. B. deinem Wochenplaner. Du lädst ihre Beschreibung (Manifest) hoch und entscheidest, was sie darf.', 'Extensions connect Kiepe with other programs, such as your weekly planner. You upload their description (manifest) and decide what they may do.')} <a href={EXT_DOCS_PATH}>{L('Anleitung und Entwickler-Doku', 'Guide and developer docs')}</a></p>
      {!allowed && <p class="hint ext-warn">{L('Erweiterungen sind auf dieser Instanz ausgeschaltet (Verwaltung → Instanz).', 'Extensions are turned off on this instance (Admin → Instance).')}</p>}

      {list === null ? <Spinner /> : (
        <ul class="ext-list">
          {list.map((x) => {
            const m = x.manifest;
            const d = x.delivery;
            return (
              <li class={`ext-card ${x.enabled ? '' : 'is-off'}`} key={x.id}>
                <div class="ext-head">
                  <span class="ext-ico big" aria-hidden="true">{m.icon ?? '🧩'}</span>
                  <span class="grow"><strong>{x.name}</strong> <small class="muted">{x.version}{m.author ? ` · ${m.author}` : ''}</small>
                    {m.description && <small class="ext-desc">{m.description}</small>}</span>
                </div>
                <Switch label={L('Eingeschaltet', 'Enabled')} checked={x.enabled} onChange={(v) => void toggle(x, v)} />
                <p class="ext-status">
                  {x.connected
                    ? <><Glyph name="check" size={16} /> {L('Verbunden', 'Connected')}{x.connectedAt ? ` ${relTime(x.connectedAt, getLang())}` : ''}{x.lastUsedAt ? ` · ${L('zuletzt benutzt', 'last used')} ${relTime(x.lastUsedAt, getLang())}` : ''}</>
                    : <>{L('Noch nicht verbunden', 'Not connected yet')}</>}
                  {d && <><br /><small class={d.error ? 'ext-bad' : 'muted'}>{L('Letztes Ereignis', 'Last event')} {relTime(d.at, getLang())}: {d.error ? `${d.error}${d.failures > 1 ? ` (${d.failures}×)` : ''}` : `OK (${d.status})`}</small></>}
                </p>
                <details class="ext-perms">
                  <summary>{L('Rechte und Adressen', 'Permissions and addresses')}</summary>
                  <PermissionList perms={m.permissions.map((p) => ({ id: p, text: '', new: false }))} manifest={m} />
                </details>
                <div class="row-actions wrap">
                  {m.connect
                    ? <Button variant={x.connected ? 'quiet' : 'primary'} disabled={!allowed} onClick={() => void connect(x)}>{x.connected ? L('Neu verbinden', 'Reconnect') : L('Verbinden', 'Connect')}</Button>
                    : <Button variant={x.connected ? 'quiet' : 'primary'} disabled={!allowed} onClick={() => void credentials(x)}>{x.connected ? L('Neuer Zugang', 'New credentials') : L('Zugang erzeugen', 'Create credentials')}</Button>}
                  {m.webhook && x.connected && <Button variant="quiet" onClick={() => void test(x)}>{L('Test senden', 'Send test')}</Button>}
                  {x.sourceUrl && <Button variant="quiet" disabled={busy || !allowed} onClick={() => void check({ url: x.sourceUrl! })}>{L('Aktualisieren', 'Update')}</Button>}
                  {x.connected && <Button variant="quiet" onClick={() => void disconnect(x)}>{L('Trennen', 'Disconnect')}</Button>}
                  <Button variant="danger" onClick={() => void remove(x)}>{L('Entfernen', 'Remove')}</Button>
                </div>
                {!!m.links?.some((l) => l.place === 'settings') && (
                  <div class="more-list">
                    {m.links!.filter((l) => l.place === 'settings').map((l) => <a href={fillTemplate(l.url, { kiepe: location.origin })} target="_blank" rel="noopener noreferrer"><Glyph name="link" />{l.label}</a>)}
                  </div>
                )}
              </li>
            );
          })}
          {!list.length && <li class="muted">{L('Noch keine Erweiterungen installiert.', 'No extensions installed yet.')}</li>}
        </ul>
      )}

      {allowed && (
        <details class="ext-add" open={list?.length === 0}>
          <summary><Glyph name="plus" size={18} />{L('Erweiterung hinzufügen', 'Add extension')}</summary>
          <Field label={L('Manifest-Datei (.json)', 'Manifest file (.json)')}>
            <input class="input" type="file" accept=".json,application/json" onChange={(e) => { const el = e.target as HTMLInputElement; void fromFile(el.files?.[0]); el.value = ''; }} />
          </Field>
          <form class="row-actions wrap" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void check({ url: url.trim() }); }}>
            <input class="input grow" type="url" inputMode="url" placeholder={L('oder Adresse: https://…/manifest.json', 'or address: https://…/manifest.json')} value={url} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
            <Button type="submit" disabled={busy || !url.trim()}>{L('Prüfen', 'Check')}</Button>
          </form>
          <details class="ext-paste">
            <summary>{L('Manifest als Text einfügen', 'Paste manifest as text')}</summary>
            <textarea class="input mono" rows={8} value={text} spellcheck={false} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} placeholder='{ "kiepe": 1, "id": "…", "name": "…", "version": "1.0.0", "permissions": [] }' />
            <div><Button disabled={busy || !text.trim()} onClick={() => void check({ manifest: text })}>{L('Prüfen', 'Check')}</Button></div>
          </details>
        </details>
      )}

      {preview && (
        <Sheet open onClose={() => setPreview(null)} title={preview.p.update ? L(`„${preview.p.manifest.name}“ aktualisieren`, `Update “${preview.p.manifest.name}”`) : L(`„${preview.p.manifest.name}“ installieren?`, `Install “${preview.p.manifest.name}”?`)}>
          <div class="ext-preview">
            <p><span class="ext-ico big" aria-hidden="true">{preview.p.manifest.icon ?? '🧩'}</span> <strong>{preview.p.manifest.name}</strong> <small class="muted">{preview.p.update ? `${preview.p.update.from} → ` : ''}{preview.p.manifest.version}{preview.p.manifest.author ? ` · ${preview.p.manifest.author}` : ''}</small></p>
            {preview.p.manifest.description && <p>{preview.p.manifest.description}</p>}
            {preview.p.manifest.homepage && <p><a href={preview.p.manifest.homepage} target="_blank" rel="noopener noreferrer">{preview.p.manifest.homepage}</a></p>}
            <h3>{L('Diese Erweiterung darf', 'This extension may')}</h3>
            <PermissionList perms={preview.p.permissions} manifest={preview.p.manifest} />
            <p class="hint">{L('Kiepe führt keinen Code der Erweiterung aus. Sie bekommt einen eigenen Zugang mit genau diesen Rechten, den du jederzeit trennen kannst. Teilen, Einladungen, Konto und Admin-Bereich sind für Erweiterungen immer gesperrt.', 'Kiepe does not run any code of the extension. It gets its own access with exactly these permissions, which you can disconnect at any time. Sharing, invitations, account and admin area are always off-limits for extensions.')}</p>
            <div class="sheet-actions">
              <Button variant="primary" disabled={busy} onClick={() => void install()}>{preview.p.update ? L('Aktualisieren', 'Update') : L('Installieren', 'Install')}</Button>
              <Button variant="quiet" onClick={() => setPreview(null)}>{L('Abbrechen', 'Cancel')}</Button>
            </div>
          </div>
        </Sheet>
      )}

      {creds && (
        <Sheet open onClose={() => setCreds(null)} title={L(`Zugang für „${creds.name}“`, `Credentials for “${creds.name}”`)}>
          <div class="token-fresh">
            <p>{L('Nur jetzt sichtbar. Trag beides in die Erweiterung ein.', 'Only visible now. Enter both into the extension.')}</p>
            <small>Token (Authorization: Bearer …)</small>
            <code class="copyable" onClick={() => copyText(creds.token).then(() => toast(L('Kopiert', 'Copied')))}>{creds.token}</code>
            <small>{L('Webhook-Schlüssel (Signatur prüfen)', 'Webhook secret (verify signatures)')}</small>
            <code class="copyable" onClick={() => copyText(creds.secret).then(() => toast(L('Kopiert', 'Copied')))}>{creds.secret}</code>
          </div>
        </Sheet>
      )}
    </section>
  );
}

function PermissionList({ perms, manifest: m }: { perms: Array<{ id: string; text: string; new: boolean }>; manifest: ExtManifest }) {
  return (
    <ul class="ext-perm-list">
      {perms.map((p) => <li key={p.id}><Glyph name="check" size={16} /> {p.text || (PERMISSION_TEXT[p.id as ExtPermission]?.[getLang() === 'en' ? 'en' : 'de'] ?? p.id)} <code>{p.id}</code>{p.new && <em class="ext-new">{L('neu', 'new')}</em>}</li>)}
      {!perms.length && <li class="muted">{L('Keine Daten (nur Links)', 'No data (links only)')}</li>}
      {m.webhook && <li><Glyph name="bell" size={16} /> {L('Bekommt Ereignisse an', 'Receives events at')} <code>{new URL(m.webhook.url).host}</code> <small class="muted">({m.webhook.events.join(', ')})</small></li>}
      {m.connect && <li><Glyph name="link" size={16} /> {L('Verbinden über', 'Connects via')} <code>{new URL(m.connect.url).host}</code></li>}
      {!!m.links?.length && <li><Glyph name="forward" size={16} /> {L('Links in Kiepe', 'Links in Kiepe')}: {m.links.map((l) => l.label).join(', ')}</li>}
    </ul>
  );
}
