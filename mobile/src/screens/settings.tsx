// Einstellungen: Übersicht der Bereiche, jeder Bereich ist eine eigene Seite (/settings?g=…), damit Zurückwischen passt.
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { addPosFor, applyUser, errorToast, getState, iconStyle, setAddPos, setIconStyle, setState, toast, useStore, type AddPos, type IconStyle } from '@web/store';
import { getLang, t } from '@web/i18n';
import { safeGet, safeSet } from '@web/lib/storage';
import { previewIconReset, runIconReset, type IconPreview } from '@web/lib/iconreset';
import { APP_VERSION } from '@web/version';
import { patch, post } from '@/platform/api';
import { readBytes } from '@/platform/files';
import { baseUrl } from '@/platform/session';
import { useTheme } from '@/theme';
import { DESIGNS, setContrast, setDesign, setTextSize, useMode, type Design, type TextSize } from '@/theme/mode';
import { rooms, shapes } from '@/theme/palettes';
import { signOut } from '@/features/login';
import { canLock, lockOn, setLock } from '@/features/lock';
import { go } from '@/features/nav';
import { notifyState, setNotify, testNotify, type NotifyState } from '@/features/notify';
import { pickFiles } from '@/features/pick';
import { shareDownload } from '@/features/share';
import { todayDirty } from '@/features/signal';
import { L } from '@/features/text';
import { Button, Check, Col, Field, Header, Input, Line, Press, Row, Screen, SectionTitle, Segmented, Sheet, Switch, T, confirm, isoDay } from '@/ui';
import { Extensions } from './extensions';
import { Household } from './household';
import { LegalLinks } from './markdown';
import { AppDevices, ApiTokens, Siri } from './settings-integr';
import { CustomIcons, Learned, Stores } from './settings-lists';

const GROUPS = [['general', 'gear'], ['notify', 'bell'], ['lists', 'list'], ['integr', 'key'], ['extensions', 'link'], ['account', 'shield']] as const;
type Group = (typeof GROUPS)[number][0];
export const saveMe = async (changes: Record<string, unknown>, local: Record<string, unknown>) => {
  try {
    await patch('/api/me', changes);
    const u = { ...getState().me!, ...local } as NonNullable<ReturnType<typeof getState>['me']>;
    applyUser(u); setState({ me: u }); safeSet('kiepe.me', JSON.stringify(u));
    if ('lang' in changes) todayDirty.set(todayDirty.get() + 1); // „Heute“ und Widgets in der neuen Sprache holen
  } catch (e) { errorToast(e); }
};

export default function Settings({ group }: { group?: string }) {
  useStore((s) => s.me?.lang); // Überschriften wechseln sofort mit der Sprache
  const g = GROUPS.find(([id]) => id === group)?.[0] as Group | undefined;
  if (!g) {
    return (
      <Screen max={640}>
        <Header title={t('settings.title')} back="/" />
        <Col>{GROUPS.map(([id, glyph], i) => <Line key={id} lead={glyph} title={t(`group.${id}`)} chevron last={i === GROUPS.length - 1} onPress={() => go(`/settings?g=${id}`)} />)}</Col>
        <Col gap={8} style={{ paddingTop: 24 }}><T size="sm" tone="ink3">{`Kiepe ${APP_VERSION} · ${baseUrl().replace(/^https?:\/\//, '')}`}</T><LegalLinks /></Col>
      </Screen>
    );
  }
  return (
    <Screen max={640}>
      <Header title={t(`group.${g}`)} back="/settings" />
      <Col gap={24}>
        {g === 'general' ? <General /> : g === 'notify' ? <Notify /> : g === 'lists' ? <><Line lead="grid" title={L('Meine Artikel', 'My items')} sub={L('Wie du Dinge aufschreibst: „Wasser“ für das Mineralwasser vom Kassenbon.', 'How you write things: “water” for the mineral water on the receipt.')} lines={3} chevron onPress={() => go('/artikel')} /><Stores /><CustomIcons /><Learned /></>
          : g === 'integr' ? <><AppDevices /><ApiTokens /><Siri /></> : g === 'extensions' ? <Extensions /> : <Account />}
      </Col>
    </Screen>
  );
}

function General() {
  const me = useStore((s) => s.me)!;
  useStore((s) => s.lists); // Icon-Stil und Eingabeposition ändern sich über setState({})
  const [, again] = useState(0);
  const mode = useMode();
  const [start, setStart] = useState<'today' | 'list'>(safeGet('kiepe.start') === 'list' ? 'list' : 'today');
  const [name, setName] = useState(me.name);
  const saveName = () => { const v = name.trim(); if (v && v !== me.name) void saveMe({ name: v }, { name: v }); else if (!v) setName(me.name); };
  return (
    <>
      <Col gap={16}>
        <SectionTitle>{t('settings.profile')}</SectionTitle>
        <Field label={t('auth.name')} hint={me.email}><Input value={name} maxLength={60} onChangeText={setName} onBlur={saveName} onSubmitEditing={saveName} returnKeyType="done" /></Field>
        <Field label={t('settings.language')}><Segmented label={t('settings.language')} value={me.lang as 'de' | 'en'} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} onChange={(v) => void saveMe({ lang: v }, { lang: v })} /></Field>
        <Field label={t('settings.start')}><Segmented label={t('settings.start')} value={start} options={[{ value: 'today', label: t('start.today') }, { value: 'list', label: t('start.list') }]} onChange={(v) => { setStart(v); safeSet('kiepe.start', v); }} /></Field>
        <Field label={t('settings.addPos')}><Segmented label={t('settings.addPos')} value={addPosFor(0)} options={[{ value: 'top' as AddPos, label: t('addpos.top') }, { value: 'bottom' as AddPos, label: t('addpos.bottom') }]} onChange={(v) => { setAddPos(v); again((x) => x + 1); }} /></Field>
        <LockSwitch />
      </Col>
      <Col gap={16}>
        <SectionTitle>{t('settings.design')}</SectionTitle>
        <Field label={t('settings.theme')}><Segmented label={t('settings.theme')} value={me.theme as 'system'} options={[{ value: 'system', label: t('theme.system') }, { value: 'light' as 'system', label: t('theme.light') }, { value: 'dark' as 'system', label: t('theme.dark') }]} onChange={(v) => void saveMe({ theme: v }, { theme: v })} /></Field>
        <DesignPicker />
        <Field label={t('settings.icons')}><Segmented label={t('settings.icons')} value={iconStyle} options={(['fotos', 'frisch', 'klassisch'] as IconStyle[]).map((v) => ({ value: v, label: t(`icons.${v}` as 'icons.fotos') }))} onChange={(v) => { setIconStyle(v); again((x) => x + 1); }} /></Field>
        <IconReset />
        <Field label={t('a11y.size')}><Segmented label={t('a11y.size')} value={mode.size} onChange={(v) => setTextSize(v)} options={([['m', 'A'], ['l', 'A+'], ['xl', 'A++'], ['xxl', 'A+++']] as Array<[TextSize, string]>).map(([value, label]) => ({ value, label }))} /></Field>
        <Switch checked={mode.contrast} onChange={setContrast} label={t('a11y.contrast')} hint={t('a11y.contrastHint')} />
      </Col>
      <Household />
    </>
  );
}
function LockSwitch() {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(lockOn);
  useEffect(() => { void canLock().then(setCan); }, []);
  if (!can && !on) return null;
  return <Switch checked={on} onChange={(v) => void setLock(v).then(setOn)} label={L('App sperren', 'Lock app')} hint={Platform.OS === 'ios' ? L('Face ID, Touch ID oder Code, wenn Kiepe länger als eine Minute zu war.', 'Face ID, Touch ID or passcode after Kiepe was closed for more than a minute.') : L('Fingerabdruck, Gesicht oder PIN, wenn Kiepe länger als eine Minute zu war.', 'Fingerprint, face or PIN after Kiepe was closed for more than a minute.')} />;
}
/** Vier Designs, jedes als kleine Liste in seinen eigenen Farben */
function DesignPicker() {
  const { c, dark } = useTheme();
  const mode = useMode();
  return (
    <Row wrap gap={12}>
      {DESIGNS.map((d: Design) => {
        const p = rooms(d, dark, mode.accent).base; const s = shapes[d]; const on = mode.design === d;
        return (
          <Press key={d} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={t(`design.${d}` as 'design.kiepe')} onPress={() => setDesign(d)} style={{ width: '47%', flexGrow: 1, gap: 8 }}>
            <View style={{ height: 96, padding: 12, gap: 8, justifyContent: 'center', borderRadius: s.md + 4, backgroundColor: p.paper, borderWidth: 2, borderColor: on ? c.accent : c.rule }}>
              {[0, 1, 2].map((i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 14, height: 14, borderRadius: Math.min(7, s.sm), backgroundColor: i ? p.sunk : p.accent }} /><View style={{ height: 6, borderRadius: 3, width: `${62 - i * 12}%`, backgroundColor: i ? p.ink3 : p.ink }} /></View>)}
            </View>
            <View><T w={on ? 500 : 400} tone={on ? 'accent' : 'ink'}>{t(`design.${d}` as 'design.kiepe')}</T><T size="sm" tone="ink2">{t(`design.${d}.hint` as 'design.kiepe.hint')}</T></View>
          </Press>
        );
      })}
    </Row>
  );
}
function IconReset() {
  const [prev, setPrev] = useState<IconPreview | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = prev ? prev.changeable + (more ? prev.uncertain : 0) : 0;
  return (
    <>
      <Line lead="undo" title={t('iconreset.open')} sub={t('iconreset.hint')} lines={2} last onPress={() => { setMore(false); void previewIconReset().then(setPrev).catch(errorToast); }} />
      {prev && (
        <Sheet open onClose={() => setPrev(null)} title={t('iconreset.title')} footer={<Button variant="primary" full busy={busy} disabled={!n} onPress={async () => { setBusy(true); try { await runIconReset({ includeUncertain: more }); setPrev(null); } catch (e) { errorToast(e); } finally { setBusy(false); } }}>{t('iconreset.reset')}</Button>}>
          <T>{prev.changeable + prev.uncertain === 0 ? t('iconreset.nothing') : t('iconreset.count').replace('{n}', String(n))}</T>
          {prev.manual > 0 && <T tone="ink2">{t('iconreset.manual').replace('{n}', String(prev.manual))}</T>}
          {prev.uncertain > 0 && <Check checked={more} onChange={() => setMore(!more)} label={t('iconreset.includeUncertain').replace('{n}', String(prev.uncertain))}><T style={{ flex: 1 }}>{t('iconreset.includeUncertain').replace('{n}', String(prev.uncertain))}</T></Check>}
        </Sheet>
      )}
    </>
  );
}
function Notify() {
  const me = useStore((s) => s.me)!;
  const mail = useStore((s) => !!s.instance?.emailEnabled);
  const [state, set] = useState<NotifyState | null>(null);
  useEffect(() => { void notifyState().then(set); }, []);
  return (
    <Col gap={16}>
      {state === 'unsupported' ? <T tone="ink2">{t('settings.pushUnsupported')}</T> : (
        <>
          <Switch checked={state === 'on'} disabled={!state} onChange={(v) => void setNotify(v).then(set).catch(errorToast)} label={t('settings.push')} hint={L('Kiepe meldet sich, wenn jemand einkaufen geht, dich einlädt oder etwas auf eine Liste schreibt.', 'Kiepe tells you when someone goes shopping, invites you or adds to a list.')} />
          {state === 'denied' && <Col gap={8}><T tone="ink2">{L('Mitteilungen sind für Kiepe gesperrt. Erlaube sie in den Einstellungen des Handys.', 'Notifications are blocked for Kiepe. Allow them in your phone settings.')}</T><Button onPress={() => void Linking.openSettings()}>{L('Einstellungen öffnen', 'Open settings')}</Button></Col>}
          {state === 'on' && <Button variant="quiet" onPress={() => void testNotify()}>{t('settings.pushTest')}</Button>}
          <T size="sm" tone="ink2">{L('Die App holt Mitteilungen selbst bei deiner Kiepe ab. Ist sie offen, kommen sie sofort. Ist sie zu, entscheidet das Handy, wann nachgesehen wird: Das kann dauern.', 'The app fetches notifications from your Kiepe itself. While it is open they arrive right away. When closed, your phone decides when to check, which can take a while.')}</T>
        </>
      )}
      {mail && <Switch label={t('settings.digest')} checked={!!me.notify_digest} onChange={(v) => void saveMe({ notifyDigest: v }, { notify_digest: +v })} />}
    </Col>
  );
}
function Account() {
  const [pw, setPw] = useState({ current: '', next: '' });
  const [gone, setGone] = useState('');
  const [busy, setBusy] = useState('');
  const run = async (id: string, fn: () => Promise<unknown>) => { if (busy) return; setBusy(id); try { await fn(); } catch (e) { errorToast(e); } finally { setBusy(''); } };
  const restore = () => run('import', async () => {
    const [f] = await pickFiles(['application/json']); if (!f) return;
    const r = await post<{ lists: number; recipes: number; cards: number }>('/api/me/import', JSON.parse(new TextDecoder().decode(await readBytes(f.uri))));
    toast(L(`${r.lists} Listen, ${r.recipes} Rezepte, ${r.cards} Karten übernommen`, `${r.lists} lists, ${r.recipes} recipes, ${r.cards} cards imported`));
  });
  return (
    <>
      <Button icon="user" full busy={busy === 'out'} onPress={async () => { if (await confirm(L('Von Kiepe abmelden? Deine Daten bleiben auf dem Server.', 'Sign out of Kiepe? Your data stays on the server.'))) await run('out', signOut); }}>{t('auth.logout')}</Button>
      <Col gap={12}><SectionTitle>{t('settings.data')}</SectionTitle><Row wrap gap={8}><Button icon="download" busy={busy === 'export'} onPress={() => run('export', () => shareDownload('/api/me/export', `kiepe-export-${isoDay(new Date())}.json`))}>{t('settings.export')}</Button><Button icon="upload" busy={busy === 'import'} onPress={restore}>{t('settings.import')}</Button></Row></Col>
      <Col gap={12}>
        <SectionTitle>{t('settings.password')}</SectionTitle>
        <Field label={t('settings.currentPw')}><Input value={pw.current} secureTextEntry autoComplete="current-password" textContentType="password" onChangeText={(current) => setPw({ ...pw, current })} /></Field>
        <Field label={t('auth.newPassword')} hint={t('auth.pwHint')}><Input value={pw.next} secureTextEntry autoComplete="new-password" textContentType="newPassword" onChangeText={(next) => setPw({ ...pw, next })} /></Field>
        <Button busy={busy === 'pw'} disabled={!pw.current || pw.next.length < 10} onPress={() => run('pw', async () => { await post('/api/me/password', pw); setPw({ current: '', next: '' }); toast(t('common.saved')); })}>{t('common.save')}</Button>
        <Button variant="quiet" busy={busy === 'others'} onPress={() => run('others', async () => { await post('/api/me/logout-others'); toast(L('Alle anderen Geräte sind abgemeldet', 'All other devices are signed out')); })}>{t('settings.logoutOthers')}</Button>
      </Col>
      <Col gap={12}>
        <SectionTitle>{t('settings.deleteAccount')}</SectionTitle>
        <T size="sm" tone="ink2">{t('settings.deleteHint')}</T>
        <Field label={t('auth.password')}><Input value={gone} secureTextEntry autoComplete="current-password" textContentType="password" onChangeText={setGone} /></Field>
        <Button variant="danger" busy={busy === 'del'} disabled={!gone} onPress={async () => { if (await confirm(`${t('settings.deleteAccount')}? ${t('settings.deleteHint')}`, { danger: true })) await run('del', async () => { await post('/api/me/delete', { password: gone }); await signOut(); }); }}>{t('settings.deleteAccount')}</Button>
      </Col>
      <T size="xs" tone="ink3">{getLang() === 'en' ? 'Passwords go straight to your Kiepe and are not stored in the app.' : 'Passwörter gehen direkt an deine Kiepe und werden nicht in der App gespeichert.'}</T>
    </>
  );
}
