import { STORE_TEMPLATES, templateForName, templateOrder } from '../../../shared/storeTemplates';
import { scrollToTop } from '../lib/viewport';
import { useEffect, useState } from 'preact/hooks';
import { safeGet, safeSet } from '../lib/storage';
import { applyUser, categoryName, errorToast, getState, addPosFor, iconStyle, logout, setAddPos, setIconStyle, setState, toast, useStore, type AddPos, type IconStyle } from '../store';
import { t, getLang } from '../i18n';
import { A11yOptions, DesignPicker } from './DesignPicker';
import { HouseholdSection } from './Household';
import { Button, Field, IconButton, Icon, Segmented, Sheet, Switch, copyText, confirmDialog, relTime, Glyph } from '../ui';
import { del, get, patch, post } from '../api';
import { disablePush, enablePush, pushEndpoint, pushState } from '../lib/device';
import { navigate } from '../router';
import { LegalLinks } from './Legal';
import { prepareIcon } from '../lib/imageIcon';
import { aiIconUpload } from '../lib/aiimage';
import { AiImageButton } from './AiImageButton';
import { previewIconReset, runIconReset, type IconPreview } from '../lib/iconreset';
import { APP_VERSION } from '../version';
import { ExtensionsSection } from './Extensions';
import { AppDevices } from './AppLogin';

const GROUPS: [string, string, string][] = [['general', 'gear', 'group.general'], ['notify', 'bell', 'group.notify'], ['lists', 'list', 'group.lists'], ['integr', 'key', 'group.integr'], ['extensions', 'link', 'group.extensions'], ['account', 'shield', 'group.account']];

export function Settings() {
  const fromHash = () => { const h = location.hash.slice(1); return GROUPS.some(([id]) => id === h) ? h : null; };
  const [open, setOpen] = useState<string | null>(fromHash);
  useEffect(() => { const f = () => setOpen(fromHash()); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []);
  const show = (id: string) => open === id;
  const pick = (id: string) => { history.pushState(null, '', '#' + id); setOpen(id); scrollToTop(); };
  const back = () => { if (location.hash) history.back(); else setOpen(null); scrollToTop(); };
  const me = useStore((s) => s.me)!;
  const [start, setStartPref] = useState<'today' | 'list'>(safeGet('kiepe.start') === 'list' ? 'list' : 'today');
  const instance = useStore((s) => s.instance);
  const save = async (changes: Record<string, unknown>, local: Record<string, unknown>) => {
    try {
      await patch('/api/me', changes);
      const u = { ...getState().me!, ...local } as any;
      applyUser(u);
      setState({ me: u });
      safeSet('kiepe.me', JSON.stringify(u));
    } catch (e) { errorToast(e); }
  };
  return (
    <div class="page settings">
      <header class="page-head"><h1>{t('settings.title')}</h1></header>
      {!open && (
      <div class="lay-a-list">
        {GROUPS.map(([id, glyph, key]) => (
          <button type="button" class="lay-a-row" key={id} onClick={() => pick(id)}><span class="sec-ico"><Glyph name={glyph} size={18} /></span><span class="lay-a-name">{t(key as Parameters<typeof t>[0])}</span><Glyph name="chevron" size={18} /></button>
        ))}
      </div>
      )}
      {open && (
      <button type="button" class="lay-a-back" onClick={back}><Glyph name="chevron" size={18} /><span>{t('settings.title')}</span></button>
      )}
      <div class={'set-group-body lay-a'} id="grp-general" hidden={!show('general')}><h2 class="set-group-h">{t('group.general')}</h2>
      <section>
        <h2><span class="sec-ico"><Glyph name="user" size={18} /></span><span>{t('settings.profile')}</span></h2>
        <Field label={t('auth.name')}><input class="input" defaultValue={me.name} onBlur={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v && v !== me.name) void save({ name: v }, { name: v }); }} /></Field>
        <p class="muted">{me.email}</p>
        <Field label={t('settings.language')}>
          <Segmented label={t('settings.language')} value={me.lang} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} onChange={(v) => save({ lang: v }, { lang: v })} />
        </Field>
        <Field label={t('settings.theme')}>
          <Segmented label={t('settings.theme')} value={me.theme} options={[{ value: 'system', label: t('theme.system') }, { value: 'light', label: t('theme.light') }, { value: 'dark', label: t('theme.dark') }]} onChange={(v) => save({ theme: v }, { theme: v })} />
        </Field>
        <Field label={t('settings.icons')}>
          <Segmented label={t('settings.icons')} value={iconStyle} options={[{ value: 'fotos', label: t('icons.fotos') }, { value: 'frisch', label: t('icons.frisch') }, { value: 'klassisch', label: t('icons.klassisch') }]} onChange={(v) => setIconStyle(v as IconStyle)} />
        </Field>
        <IconReset />
        <Field label={t('settings.start')}>
          <Segmented label={t('settings.start')} value={start} options={[{ value: 'today', label: t('start.today') }, { value: 'list', label: t('start.list') }]} onChange={(v) => { setStartPref(v); safeSet('kiepe.start', v); }} />
        </Field>
        <Field label={t('settings.addPos')}>
          <Segmented label={t('settings.addPos')} value={addPosFor(window.innerWidth)} options={[{ value: 'top', label: t('addpos.top') }, { value: 'bottom', label: t('addpos.bottom') }]} onChange={(v) => setAddPos(v as AddPos)} />
        </Field>
      </section>
      <section>
        <h2><span class="sec-ico"><Glyph name="sparkles" size={18} /></span><span>{t('settings.design')}</span></h2>
        <DesignPicker />
        <A11yOptions />
      </section>
      <HouseholdSection />
<Shortcuts /></div>
      <div class={'set-group-body lay-a'} id="grp-notify" hidden={!show('notify')}><h2 class="set-group-h">{t('group.notify')}</h2>
      <Notifications vapid={instance?.vapidPublicKey ?? ''} digest={!!me.notify_digest} onDigest={(v) => save({ notifyDigest: v }, { notify_digest: +v })} emailEnabled={!!instance?.emailEnabled} />
      </div>
      <div class={'set-group-body lay-a'} id="grp-lists" hidden={!show('lists')}><h2 class="set-group-h">{t('group.lists')}</h2>
        <a class="sc-promo" href="/artikel">
          <span class="sc-ico"><Glyph name="grid" size={20} /></span>
          <span class="grow"><strong>{getLang() === 'en' ? 'My items' : 'Meine Artikel'}</strong><small>{getLang() === 'en' ? 'How you write things: “water” for the mineral water on the receipt. Used for needed again soon, prices and statistics.' : 'Wie du Dinge aufschreibst: „Wasser“ für das Mineralwasser vom Kassenbon. Gilt für Bald wieder nötig, Preise und Statistik.'}</small></span>
          <Glyph name="chevron" size={18} />
        </a>
        <Stores />
        <CustomIcons />
        <Learned />
      </div>
      <div class={'set-group-body lay-a'} id="grp-integr" hidden={!show('integr')}><h2 class="set-group-h">{t('group.integr')}</h2>
        <AppDevices />
        <ApiTokens />
        <SiriShortcuts />
      </div>
      <div class={'set-group-body lay-a'} id="grp-extensions" hidden={!show('extensions')}><h2 class="set-group-h">{t('group.extensions')}</h2>
        {show('extensions') && <ExtensionsSection />}
      </div>
      <div class={'set-group-body lay-a'} id="grp-account" hidden={!show('account')}><h2 class="set-group-h">{t('group.account')}</h2>
        <Account />
      </div>
      <footer class="settings-foot" hidden={!!open}><small class="muted">Kiepe {APP_VERSION}</small><LegalLinks /></footer>
    </div>
  );
}

interface PushTest { sent: number; devices: number; registered: boolean; enabled?: boolean; failed: { status: number; reason: string; service: string }[] }

/** Ergebnis von „Test senden“ als Satz: was angekommen ist oder woran es hängt. */
function pushTestText(r: PushTest, E: boolean): string {
  if (!r.registered) return E ? 'The server doesn’t know this device yet. Turn notifications off and on again.' : 'Der Server kennt dieses Gerät noch nicht. Benachrichtigungen einmal aus- und wieder einschalten.';
  if (r.enabled === false) return E ? 'Notifications are switched off for your account.' : 'Benachrichtigungen sind für dein Konto ausgeschaltet.';
  if (r.sent) return E ? 'Sent. It should appear within a few seconds.' : 'Gesendet. Sie sollte in ein paar Sekunden erscheinen.';
  const f = r.failed[0];
  if (!f) return E ? 'No device to send to.' : 'Kein Gerät zum Senden.';
  const who = f.service.includes('apple') ? 'Apple' : f.service.includes('google') ? 'Google' : f.service.includes('mozilla') ? 'Mozilla' : (E ? 'The push service' : 'Der Push-Dienst');
  return E ? `${who} refused (${f.status}${f.reason ? `: ${f.reason}` : ''}).` : `${who} hat abgelehnt (${f.status}${f.reason ? `: ${f.reason}` : ''}).`;
}

function Notifications({ vapid, digest, onDigest, emailEnabled }: { vapid: string; digest: boolean; onDigest: (v: boolean) => void; emailEnabled: boolean }) {
  const E = getLang() === 'en';
  const [state, setPush] = useState<string>('…');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => { void pushState().then(setPush); }, []);
  const test = async () => {
    setBusy(true);
    try { const r = await post<PushTest>('/api/push/test', { endpoint: await pushEndpoint() }); setNote(pushTestText(r, E)); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const enable = async () => {
    setBusy(true);
    setNote('');
    try {
      const r = await enablePush(vapid);
      setPush(r === 'denied' ? 'denied' : r === 'on' ? 'on' : 'off');
      if (r === 'dismissed') setNote(E ? 'Notifications weren’t allowed. Tap again and choose “Allow”.' : 'Benachrichtigungen wurden nicht erlaubt. Noch einmal tippen und „Erlauben“ wählen.');
      if (r === 'on') { toast(E ? 'Notifications on' : 'Benachrichtigungen an'); await test(); }
    } catch (e) {
      const m = (e as Error)?.message;
      setNote(m === 'sw_missing' ? (E ? 'The app isn’t fully loaded yet. Close Kiepe completely, open it again and retry.' : 'Die App ist noch nicht ganz geladen. Kiepe ganz schließen, wieder öffnen und erneut tippen.')
        : m === 'push_key' ? (E ? 'The server has no push key. Please try again later.' : 'Der Server hat keinen Push-Schlüssel. Bitte später erneut versuchen.')
        : (E ? `Couldn’t turn on: ${m}` : `Einschalten ging nicht: ${m}`));
    } finally { setBusy(false); }
  };
  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="bell" size={18} /></span><span>{t('settings.notifications')}</span></h2>
      {state === 'install' ? (
        <p class="hint">{E ? 'On iPhone and iPad, notifications only work in the installed app: Share → “Add to Home Screen”, then open Kiepe from the Home Screen and turn them on here.' : 'Auf iPhone und iPad gehen Benachrichtigungen nur in der installierten App: Teilen → „Zum Home-Bildschirm“, dann Kiepe vom Home-Bildschirm öffnen und hier einschalten.'}</p>
      ) : state === 'unsupported' ? <p class="hint">{t('settings.pushUnsupported')}</p> : (
        <>
          <div class="switch-row">
            <span><span class="switch-label">{t('settings.push')}</span>{state === 'on' && <small class="muted"> · {t('settings.pushOn')}</small>}</span>
            {state === 'on' ? (
              <span class="row-actions">
                <Button variant="quiet" disabled={busy} onClick={test}>{t('settings.pushTest')}</Button>
                <Button disabled={busy} onClick={async () => { await disablePush(); setPush('off'); setNote(''); }}>{E ? 'Turn off' : 'Ausschalten'}</Button>
              </span>
            ) : state === 'denied' ? null : (
              <Button variant="primary" disabled={busy || state === '…'} onClick={enable}>{t('settings.pushEnable')}</Button>
            )}
          </div>
          {state === 'denied' && <p class="hint">{E ? 'Notifications are blocked for Kiepe. iPhone: Settings → Notifications → Kiepe → Allow Notifications. Android/desktop: site settings in the browser (lock icon) → Notifications → Allow. Then reopen this page.' : 'Benachrichtigungen sind für Kiepe blockiert. iPhone: Einstellungen → Mitteilungen → Kiepe → Mitteilungen erlauben. Android/Computer: im Browser die Website-Einstellungen (Schloss-Symbol) → Benachrichtigungen → Zulassen. Danach diese Seite neu öffnen.'}</p>}
          {note && <p class="hint" role="status">{note}</p>}
          <p class="hint">{E ? 'Notifications reach the other people on a list (e.g. “I’m going shopping”), not yourself.' : 'Benachrichtigungen gehen an die anderen Personen einer Liste (z. B. „Ich gehe einkaufen“), nicht an dich selbst.'}</p>
        </>
      )}
      {emailEnabled && <Switch label={t('settings.digest')} checked={digest} onChange={onDigest} />}
    </section>
  );
}

interface MyIcon { id: string; label: string; forItem: string | null; bytes: number }
/** Alte Icons zurücksetzen: erst zählen und fragen, dann ausführen (mit Rückgängig). Von Hand gewählte Icons bleiben. */
function IconReset() {
  const [prev, setPrev] = useState<IconPreview | null>(null);
  const [withUncertain, setWithUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = async () => { setWithUncertain(false); try { setPrev(await previewIconReset()); } catch (e) { errorToast(e); } };
  const n = prev ? prev.changeable + (withUncertain ? prev.uncertain : 0) : 0;
  return (
    <>
      <p class="muted">{t('iconreset.hint')}</p>
      <div><Button variant="quiet" onClick={open}>{t('iconreset.open')}</Button></div>
      {prev && (
        <Sheet open onClose={() => setPrev(null)} title={t('iconreset.title')}>
          <p>{(prev.changeable ?? 0) + prev.uncertain === 0 ? t('iconreset.nothing') : t('iconreset.count').replace('{n}', String(n))}</p>
          {prev.manual > 0 && <p class="muted">{t('iconreset.manual').replace('{n}', String(prev.manual))}</p>}
          {prev.uncertain > 0 && (
            <label class="check-row"><input type="checkbox" checked={withUncertain} onChange={(e) => setWithUncertain((e.target as HTMLInputElement).checked)} /> <span>{t('iconreset.includeUncertain').replace('{n}', String(prev.uncertain))}</span></label>
          )}
          <div class="sheet-actions split">
            <Button variant="quiet" onClick={() => setPrev(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={busy || n === 0} onClick={async () => { setBusy(true); try { await runIconReset({ includeUncertain: withUncertain }); setPrev(null); } catch (e) { errorToast(e); } finally { setBusy(false); } }}>{t('iconreset.reset')}</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}

function CustomIcons() {
  const [icons, setIcons] = useState<MyIcon[]>([]);
  const [name, setName] = useState('');
  const [prep, setPrep] = useState<Awaited<ReturnType<typeof prepareIcon>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [fromAi, setFromAi] = useState(false);
  const load = () => get<{ icons: MyIcon[] }>('/api/icons').then((r) => setIcons(r.icons)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try { setPrep(await prepareIcon(f)); setFromAi(false); if (!name) setName(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 60)); } catch (e) { errorToast(e); }
  };
  const save = async () => {
    if (!prep || !name.trim()) return;
    setBusy(true);
    try {
      await post('/api/icons', { label: name.trim(), forName: name.trim(), svg: prep.svg, base64: prep.base64, mime: prep.mime, ai: fromAi || undefined });
      setPrep(null); setName(''); toast(t('icons.saved')); void load();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="plus" size={18} /></span><span>{t('icons.title')}</span></h2>
      <p class="muted">{t('icons.hint')}</p>
      <input class="input" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => void onFile((e.target as HTMLInputElement).files?.[0])} />
      <div class="ai-img-row">
        {!prep && <input class="input" placeholder={t('icons.forItem')} value={name} maxLength={60} onInput={(e) => setName((e.target as HTMLInputElement).value)} />}
        <AiImageButton kind="icon" subject={name} label={t('aiimg.icon')} onImage={async ({ blob }) => { setPrep(await aiIconUpload(blob)); setFromAi(true); }} />
      </div>
      {prep && (
        <div class="custom-icon-new">
          <img src={prep.preview} width={64} height={64} alt="" />
          <input class="input" placeholder={t('icons.forItem')} value={name} maxLength={60} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <Button variant="primary" disabled={busy || !name.trim()} onClick={save}>{t('icons.add')}</Button>
        </div>
      )}
      {icons.length > 0 && (
        <ul class="custom-icon-list">
          {icons.map((i) => (
            <li key={i.id}>
              <img src={`/api/icons/${i.id}`} width={40} height={40} alt="" loading="lazy" />
              <span class="grow">{i.label}<small class="muted"> {Math.round(i.bytes / 1000)} KB</small></span>
              <Button variant="quiet" onClick={async () => { if (!confirmDialog(t('icons.confirmDelete'))) return; await del(`/api/icons/${i.id}`).catch(errorToast); void load(); }}>{t('common.delete')}</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stores() {
  const categories = useStore((s) => s.catalog.categories);
  const [stores, setStores] = useState<Array<{ id: string; name: string; sectionOrder: string[]; learnedOrder?: string[]; learn?: boolean; observations?: number }>>([]);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = () => get('/api/stores').then((r) => setStores(r.stores)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  // angezeigt wird, was gilt: die gelernte Reihenfolge, falls Lernen an ist und schon etwas gelernt wurde
  const orderOf = (s: { sectionOrder: string[]; learnedOrder?: string[]; learn?: boolean; observations?: number }) => {
    const own = s.learn && s.observations && s.learnedOrder?.length ? s.learnedOrder : s.sectionOrder;
    return [...new Set([...own.filter((c) => categories.some((x) => x.id === c)), ...categories.map((c) => c.id)])];
  };
  const move = async (s: { id: string; sectionOrder: string[] }, i: number, d: number) => {
    const o = orderOf(s);
    if (i + d < 0 || i + d >= o.length) return;
    [o[i], o[i + d]] = [o[i + d], o[i]];
    setStores(stores.map((x) => (x.id === s.id ? { ...x, sectionOrder: o, learnedOrder: o, observations: 0 } : x)));
    await patch(`/api/stores/${s.id}`, { sectionOrder: o }).catch(errorToast);
  };
  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="store" size={18} /></span><span>{t('settings.stores')}</span></h2>
      <p class="hint">{t('settings.storesHint')}</p>
      <ul class="plain-list">
        {stores.map((s) => (
          <li key={s.id}>
            <div class="row-actions">
              <button type="button" class="link grow" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{s.name}</button>
              <IconButton icon="trash" label={t('common.delete')} onClick={async () => { await del(`/api/stores/${s.id}`); void load(); }} />
            </div>
            {open === s.id && (
              <div class="store-detail">
            {(
              <Switch label={t('store.learn')} hint={`${t('store.learnHint')} ${s.observations ? t('store.observations', { n: s.observations }) : t('store.notYet')}`} checked={s.learn !== false}
                onChange={async (v) => { setStores(stores.map((x) => (x.id === s.id ? { ...x, learn: v } : x))); await patch(`/api/stores/${s.id}`, { learn: v }).catch(errorToast); void load(); }} />
            )}
            {!!s.observations && (
              <div class="row-actions"><Button variant="quiet" onClick={async () => { await del(`/api/stores/${s.id}/learned`).catch(errorToast); void load(); }}>{t('store.reset')}</Button></div>
            )}
            {(
              <Field label={t('store.template')} hint={t('store.templateHint')}>
                <select class="input" value="" onChange={async (e) => {
                  const tpl = STORE_TEMPLATES.find((x) => x.id === (e.target as HTMLSelectElement).value);
                  if (!tpl) return;
                  const o = templateOrder(tpl, categories.map((c) => c.id));
                  setStores(stores.map((x) => (x.id === s.id ? { ...x, sectionOrder: o, learnedOrder: o, observations: 0 } : x)));
                  await patch(`/api/stores/${s.id}`, { sectionOrder: o }).catch(errorToast);
                  await del(`/api/stores/${s.id}/learned`).catch(() => undefined);
                  toast(t('store.templateApplied', { name: tpl.de })); void load();
                }}>
                  <option value="">{t('store.templatePick')}</option>
                  {STORE_TEMPLATES.map((x) => <option value={x.id}>{x.de} · {x.hint}</option>)}
                </select>
              </Field>
            )}
            {(
              <ol class="order-list">
                {orderOf(s).map((c, i, arr) => (
                  <li key={c}>
                    <Icon name={categories.find((x) => x.id === c)?.icon} size={24} /><span>{categoryName(c)}</span>
                    <IconButton icon="up" label={t('common.up')} disabled={i === 0} onClick={() => move(s, i, -1)} />
                    <IconButton icon="down" label={t('common.down')} disabled={i === arr.length - 1} onClick={() => move(s, i, 1)} />
                  </li>
                ))}
              </ol>
            )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form class="row-actions" onSubmit={async (e) => {
        e.preventDefault(); if (!name.trim()) return;
        const r = await post<{ id: string; template: string | null }>('/api/stores', { name: name.trim() }).catch(errorToast);
        if (r) { const tpl = STORE_TEMPLATES.find((x) => x.id === r.template); if (tpl) toast(t('store.templateApplied', { name: tpl.de })); setOpen(r.id); }
        setName(''); void load();
      }}>
        <input class="input grow" placeholder={t('settings.newStore')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <Button type="submit" icon="plus">{t('common.add')}</Button>
      </form>
      {name.trim() && templateForName(name) && <p class="hint">{t('store.templateDetected', { name: templateForName(name)!.de })}</p>}
    </section>
  );
}

function ApiTokens() {
  const [tokens, setTokens] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [write, setWrite] = useState(true);
  const [fresh, setFresh] = useState<string | null>(null);
  const load = () => get('/api/tokens').then((r) => setTokens(r.tokens)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  const origin = location.origin;
  const cfg = JSON.stringify({ mcpServers: { kiepe: { command: 'npx', args: ['-y', 'mcp-remote', `${origin}/mcp`, '--header', 'Authorization:${KIEPE_TOKEN}'], env: { KIEPE_TOKEN: `Bearer ${fresh ?? 'kp_…'}` } } } }, null, 2);
  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="key" size={18} /></span><span>{t('settings.api')}</span></h2>
      <p class="hint">{t('settings.apiHint')}</p>
      <form class="row-actions wrap" onSubmit={async (e) => {
        e.preventDefault();
        try { const r = await post<{ token: string }>('/api/tokens', { name: name || 'Token', scopes: write ? ['read', 'write'] : ['read'] }); setFresh(r.token); setName(''); void load(); } catch (err) { errorToast(err); }
      }}>
        <input class="input grow" placeholder={t('settings.tokenName')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <label class="check"><input type="checkbox" checked={write} onChange={(e) => setWrite((e.target as HTMLInputElement).checked)} /> {getLang() === 'en' ? 'may change lists' : 'darf Listen ändern'}</label>
        <Button type="submit" variant="primary">{t('settings.tokenCreate')}</Button>
      </form>
      {fresh && (
        <div class="token-fresh">
          <p>{t('settings.tokenOnce')}</p>
          <code class="copyable" onClick={() => copyText(fresh).then(() => toast(t('list.copied')))}>{fresh}</code>
        </div>
      )}
      <ul class="plain-list">
        {tokens.map((tk) => (
          <li key={tk.id} class={tk.revoked ? 'is-revoked' : ''}>
            <span class="grow"><strong>{tk.name}</strong> <code>{tk.prefix}…</code> <small>{tk.scopes} · {tk.last_used_at ? relTime(tk.last_used_at, getLang()) : t('admin.never')}</small></span>
            {!tk.revoked && <Button variant="quiet" onClick={async () => { await del(`/api/tokens/${tk.id}`); void load(); }}>{t('settings.tokenRevoke')}</Button>}
          </li>
        ))}
      </ul>
      <details class="mcp-help">
        <summary>{getLang() === 'en' ? 'Connect Claude Desktop or another MCP client' : 'Claude Desktop oder anderen MCP-Client verbinden'}</summary>
        <p>{getLang() === 'en' ? 'MCP endpoint (Streamable HTTP):' : 'MCP-Endpunkt (Streamable HTTP):'} <code>{origin}/mcp</code></p>
        <p>{getLang() === 'en' ? 'Clients with remote MCP support: enter the URL and the header' : 'Clients mit Remote-MCP: URL eintragen und Header'} <code>Authorization: Bearer kp_…</code>. {getLang() === 'en' ? 'For Claude Desktop (claude_desktop_config.json):' : 'Für Claude Desktop (claude_desktop_config.json):'}</p>
        <pre>{cfg}</pre>
        <p>REST: <a href="/api/openapi.json" target="_blank">OpenAPI</a> · <code>curl -H "Authorization: Bearer kp_…" {origin}/api/lists</code></p>
      </details>
    </section>
  );
}

/** Siri & Kurzbefehle: Link zum Schnell-Hinzufügen und Vorlage für einen Kurzbefehl über die API. */
function SiriShortcuts() {
  const lists = useStore((s) => s.lists.filter((l) => l.role !== 'viewer'));
  const me = useStore((s) => s.me);
  const [listId, setListId] = useState(me?.default_list_id ?? lists[0]?.id ?? '');
  const list = lists.find((l) => l.id === listId) ?? lists[0];
  if (!list) return null;
  const origin = location.origin;
  const link = `${origin}/add?list=${encodeURIComponent(list.name)}&item=`;
  const apiUrl = `${origin}/api/add?format=text`;
  const body = JSON.stringify({ list: list.name, text: getLang() === 'en' ? '2 kg apples, milk and bread' : '2 kg Äpfel, Milch und Brot' });
  const curl = `curl -X POST "${apiUrl}" -H "Authorization: Bearer kp_…" -H "Content-Type: application/json" -d '${body}'`;
  const copy = (v: string) => copyText(v).then(() => toast(t('list.copied')));
  return (
    <section>
      <details class="fold"><summary><h2><span class="sec-ico"><Glyph name="mic" size={18} /></span><span>{t('siri.title')}</span></h2><Glyph name="chevron" size={18} /></summary>
      <a class="sc-promo" href="/kurzbefehle">
        <span class="sc-ico"><Glyph name="sparkles" size={20} /></span>
        <span class="grow"><strong>{getLang() === 'en' ? 'Ready-made shortcuts' : 'Fertige Kurzbefehle'}</strong><small>{getLang() === 'en' ? 'Kiepe like an app on iPhone: Siri, share sheet, list, recipes, receipts – download and connect with one tap.' : 'Kiepe wie eine App auf dem iPhone: Siri, Teilen-Menü, Liste, Rezepte, Bons – laden und mit einem Tipp verbinden.'}</small></span>
        <Glyph name="chevron" size={18} />
      </a>
      <p class="hint">{t('siri.hint')}</p>
      <Field label={t('siri.list')}>
        <select class="input" value={list.id} onChange={(e) => setListId((e.target as HTMLSelectElement).value)}>
          {lists.map((l) => <option value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <h3>{t('siri.linkTitle')}</h3>
      <p class="hint">{t('siri.linkHint')}</p>
      <p><code class="copyable" onClick={() => void copy(link)}>{link}</code></p>
      <p class="hint">{t('siri.linkSteps')}</p>
      <h3>{t('siri.apiTitle')}</h3>
      <p class="hint">{t('siri.apiHint')}</p>
      <p><code class="copyable" onClick={() => void copy(apiUrl)}>POST {apiUrl}</code></p>
      <p><code class="copyable" onClick={() => void copy(body)}>{body}</code></p>
      <p class="hint">{t('siri.steps')}</p>
      <ol class="steps">
        <li>{t('siri.step1')}</li>
        <li>{t('siri.step2')}</li>
        <li>{t('siri.step3')}</li>
        <li>{t('siri.step4')}</li>
      </ol>
      <details class="mcp-help">
        <summary>{getLang() === 'en' ? 'Test with curl' : 'Mit curl testen'}</summary>
        <pre>{curl}</pre>
      </details>
    </details></section>
  );
}

function Learned() {
  const [terms, setTerms] = useState<any[]>([]);
  const load = () => get('/api/learned').then((r) => setTerms(r.terms)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  if (!terms.length) return null;
  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="history" size={18} /></span><span>{t('settings.learned')}</span></h2>
      <p class="hint">{t('settings.learnedHint')}</p>
      <ul class="plain-list">
        {terms.slice(0, 50).map((x) => (
          <li key={x.term}>
            <span class="grow">„{x.term}“ → {x.catalog_id ?? x.name ?? '–'}</span>
            <IconButton icon="close" label={t('common.remove')} onClick={async () => { await del(`/api/learned/${encodeURIComponent(x.term)}`); void load(); }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Shortcuts() {
  return (
    <section class="desktop-only">
      <details class="fold"><summary><h2><span class="sec-ico"><Glyph name="keyboard" size={18} /></span><span>{t('settings.shortcuts')}</span></h2><Glyph name="chevron" size={18} /></summary>
      <dl class="shortcuts">
        <dt><kbd>/</kbd></dt><dd>{t('shortcuts.focus')}</dd>
        <dt><kbd>j</kbd> <kbd>k</kbd></dt><dd>{t('shortcuts.next')}</dd>
        <dt><kbd>n</kbd></dt><dd>{t('shortcuts.new')}</dd>
        <dt><kbd>?</kbd></dt><dd>{t('shortcuts.help')}</dd>
        <dt><kbd>Esc</kbd></dt><dd>{t('shortcuts.close')}</dd>
      </dl>
    </details></section>
  );
}

function Account() {
  const [pw, setPw] = useState({ current: '', next: '' });
  const [delPw, setDelPw] = useState('');
  const importFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      const r = await post<{ lists: number; recipes: number; cards: number }>('/api/me/import', data);
      toast(`${r.lists} · ${r.recipes} · ${r.cards}`);
    } catch (e) { errorToast(e); }
  };
  return (
    <>
      <section>
        <h2><span class="sec-ico"><Glyph name="download" size={18} /></span><span>{t('settings.data')}</span></h2>
        <div class="row-actions wrap">
          <a class="btn btn-plain" href="/api/me/export" download><span>{t('settings.export')}</span></a>
          <label class="btn btn-plain file-btn"><span>{t('settings.import')}</span><input type="file" accept="application/json" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void importFile(f); }} /></label>
        </div>
      </section>
      <section>
        <h2><span class="sec-ico"><Glyph name="shield" size={18} /></span><span>{t('settings.password')}</span></h2>
        <form class="form" onSubmit={async (e) => { e.preventDefault(); try { await post('/api/me/password', pw); setPw({ current: '', next: '' }); toast(t('common.saved')); } catch (err) { errorToast(err); } }}>
          <Field label={t('settings.currentPw')}><input class="input" type="password" autocomplete="current-password" value={pw.current} onInput={(e) => setPw({ ...pw, current: (e.target as HTMLInputElement).value })} /></Field>
          <Field label={t('auth.newPassword')} hint={t('auth.pwHint')}><input class="input" type="password" minLength={10} autocomplete="new-password" value={pw.next} onInput={(e) => setPw({ ...pw, next: (e.target as HTMLInputElement).value })} /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
        <div class="row-actions wrap">
          <Button variant="quiet" onClick={() => post('/api/me/logout-others').then(() => toast('✓'))}>{t('settings.logoutOthers')}</Button>
          <Button onClick={async () => { await logout(); navigate('/login'); }}>{t('auth.logout')}</Button>
        </div>
      </section>
      <section class="danger-zone">
        <h2><span class="sec-ico"><Glyph name="trash" size={18} /></span><span>{t('settings.deleteAccount')}</span></h2>
        <p class="hint">{t('settings.deleteHint')}</p>
        <div class="row-actions">
          <input class="input grow" type="password" placeholder={t('auth.password')} value={delPw} onInput={(e) => setDelPw((e.target as HTMLInputElement).value)} />
          <Button variant="danger" disabled={!delPw} onClick={async () => {
            if (!confirmDialog(t('settings.deleteAccount') + '?')) return;
            try { await post('/api/me/delete', { password: delPw }); await logout(); navigate('/login'); } catch (e) { errorToast(e); }
          }}>{t('settings.deleteAccount')}</Button>
        </div>
      </section>
    </>
  );
}
