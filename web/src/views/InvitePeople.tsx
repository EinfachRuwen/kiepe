/**
 * Personen einladen – eine Komponente für alles, was man teilen kann (Einkaufslisten, Kochbücher, Haushalt).
 * Name suchen (wenn der Admin die Personensuche eingeschaltet hat) oder E-Mail eingeben, antippen, fertig.
 * Darunter: offene Einladungen mit „zurückziehen“. Bestehende Konten sehen die Einladung in Kiepe,
 * bekommen eine E-Mail und eine Push-Benachrichtigung; neue Adressen einen Link zum Registrieren.
 */
import { useEffect, useState } from 'preact/hooks';
import { del, get, post } from '../api';
import { errorToast, refreshInstance, toast, useStore } from '../store';
import { t } from '../i18n';
import { Button, IconButton, Segmented, copyText } from '../ui';

export type InviteKind = 'list' | 'cookbook' | 'household';
export interface Person { id: string; name: string; email: string; status?: 'member' | 'invited' | null }
interface Sent { id: string; name: string | null; email: string | null; role: string; link: boolean; usesLeft: number; expiresAt: number | null; declined: boolean }
export interface InviteResponse { invited?: boolean; alreadyMember?: boolean; name?: string | null; mailed?: boolean | string; url?: string }

const EMAIL = /^\S+@\S+\.\S+$/;

/** Suchfeld für Personen (Name oder E-Mail). Gibt die Auswahl über onPick zurück. */
export function PersonPicker({ kind, targetId, onPick, busy }: { kind?: InviteKind; targetId?: string; onPick: (p: { userId?: string; email?: string }) => void | Promise<void>; busy?: boolean }) {
  const instance = useStore((s) => s.instance);
  const directory = !!instance?.userDirectory;
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [searched, setSearched] = useState(false);
  // Einstellung frisch holen: Hat der Admin die Suche gerade eingeschaltet, gilt das ohne Neuladen.
  useEffect(() => { void refreshInstance(); }, []);

  useEffect(() => {
    const term = q.trim();
    setSearched(false);
    if (!directory || term.length < 2 || EMAIL.test(term)) { setFound([]); return; }
    const timer = window.setTimeout(() => {
      const ctx = kind && targetId ? `&kind=${kind}&id=${encodeURIComponent(targetId)}` : '';
      get<{ users: Person[] }>(`/api/users/search?q=${encodeURIComponent(term)}${ctx}`)
        .then((r) => { setFound(r.users); setSearched(true); })
        .catch(() => { setFound([]); setSearched(true); });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [q, directory, kind, targetId]);

  const pick = async (p: { userId?: string; email?: string }) => { await onPick(p); setQ(''); setFound([]); };
  const submit = () => {
    const term = q.trim();
    const free = found.filter((u) => !u.status);
    if (free.length === 1 && !EMAIL.test(term)) return pick({ userId: free[0].id });
    if (EMAIL.test(term)) return pick({ email: term });
    toast(directory ? t('people.pickPerson') : t('settings.list.needEmail'));
  };
  const label = directory ? t('settings.list.inviteSearch') : t('people.email');
  return (
    <div class="person-picker">
      <div class="row-actions">
        <input class="input grow" type={(directory ? 'search' : 'email') as 'email'} autocomplete="off" autocapitalize="off" spellcheck={false}
          placeholder={label} aria-label={label} value={q}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } }} />
        <Button variant="primary" disabled={busy || !q.trim()} onClick={() => void submit()}>{t('settings.list.inviteSend')}</Button>
      </div>
      {found.length > 0 && (
        <ul class="people" aria-label={label}>
          {found.map((u) => (
            <li key={u.id}>
              <button type="button" class="person" disabled={!!u.status || busy} onClick={() => pick({ userId: u.id })}>
                <span class="avatar" aria-hidden="true">{u.name.slice(0, 1).toUpperCase()}</span>
                <span class="grow"><strong>{u.name}</strong><small>{u.email}</small></span>
                <span class="person-act">{u.status === 'member' ? t('people.isMember') : u.status === 'invited' ? t('people.isInvited') : t('settings.list.inviteSend')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {directory && searched && !found.length && <p class="hint">{t('settings.list.noPerson')}</p>}
      {!directory && <p class="hint">{t('people.noDirectory')}</p>}
    </div>
  );
}

/** Ergebnis einer Einladung als kurzer Satz. */
export function inviteMessage(r: InviteResponse, email?: string): string {
  if (r.alreadyMember) return t('settings.list.alreadyMember', { n: r.name ?? '' });
  const who = r.name ?? email ?? '';
  if (r.name) return `${t('settings.list.invitedInApp', { n: who })}${r.mailed === true ? ` ${t('settings.list.alsoMailed')}` : ''}`;
  return r.mailed === true ? t('people.mailSent', { n: who }) : t('people.mailFailed');
}

/** Personen einladen + offene Einladungen – überall gleich. */
export function InvitePeople({ kind, targetId, roles = kind !== 'household', onChanged }: { kind: InviteKind; targetId: string; roles?: boolean; onChanged?: () => void }) {
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; url?: string } | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const load = () => get<{ invites: Sent[] }>(`/api/invitations/sent?kind=${kind}&id=${encodeURIComponent(targetId)}`).then((r) => setSent(r.invites.filter((i) => !i.link))).catch(() => undefined);
  useEffect(() => { void load(); setResult(null); }, [kind, targetId]);

  const invite = async (p: { userId?: string; email?: string }) => {
    setBusy(true);
    try {
      const r = await post<InviteResponse>('/api/invitations', { kind, targetId, role, ...p });
      // E-Mail ging nicht raus und es ist ein neues Konto: Link zum Weitergeben zeigen
      setResult({ text: inviteMessage(r, p.email), url: !r.name && r.mailed !== true ? r.url : undefined });
      void load();
      onChanged?.();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };

  return (
    <div class="invite-people">
      {roles && (
        <Segmented label={t('people.role')} value={role} onChange={setRole}
          options={[{ value: 'editor', label: t('people.canEdit') }, { value: 'viewer', label: t('people.canView') }]} />
      )}
      <PersonPicker kind={kind} targetId={targetId} busy={busy} onPick={invite} />
      {result && (
        <p class="hint" role="status">{result.text}{result.url && <><br /><code class="copyable" onClick={async () => { if (await copyText(result.url!)) toast(t('list.copied')); }}>{result.url}</code></>}</p>
      )}
      {sent.length > 0 && (
        <>
          <h4>{t('settings.list.pending')}</h4>
          <ul class="members">
            {sent.map((p) => (
              <li key={p.id}>
                <span class="avatar" aria-hidden="true">{(p.name ?? p.email ?? '?').slice(0, 1).toUpperCase()}</span>
                <span class="grow"><strong>{p.name ?? p.email}</strong><small>{p.declined ? t('settings.list.declined') : t('settings.list.waiting')}</small></span>
                <IconButton icon="close" label={t('settings.list.revoke')} onClick={async () => { await del(`/api/invitations/${p.id}`).catch(errorToast); void load(); }} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
