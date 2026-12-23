import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { answerInvitation, errorToast, getState, refreshInvitations, toast, useStore } from '@web/store';
import { loadLibrary } from '@web/recipes/data';
import { t } from '@web/i18n';
import { post } from '@/platform/api';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { Button, Col, Glyph, Link, Row, T } from '@/ui';

/** Offene Einladungen und die Bitte, die E-Mail-Adresse zu bestätigen. */
export function Notices() {
  const me = useStore((s) => s.me);
  const mail = useStore((s) => !!s.instance?.emailEnabled);
  const invitations = useStore((s) => s.invitations);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState('');
  const { c, r } = useTheme();
  useEffect(() => { const id = setInterval(() => { if (AppState.currentState === 'active') void refreshInvitations(); }, 5 * 60_000); return () => clearInterval(id); }, []);
  const answer = async (id: string, accept: boolean) => {
    setBusy(id);
    try {
      const kind = getState().invitations.find((i) => i.id === id)?.kind;
      const path = await answerInvitation(id, accept);
      if (kind === 'cookbook' || kind === 'household') void loadLibrary(true).catch(() => undefined);
      if (accept && path) { toast(t(`invitations.joined.${kind ?? 'list'}` as 'invitations.joined.list')); go(path); }
    } catch (e) { errorToast(e); void refreshInvitations(); } finally { setBusy(''); }
  };
  const verify = me && !me.email_verified && mail;
  if (!verify && !invitations.length) return null;
  const box = { backgroundColor: c.sunk, borderRadius: r.md, padding: 16 };
  return (
    <Col gap={12} style={{ marginBottom: 20 }}>
      {invitations.map((i) => (
        <Col key={i.id} gap={8} style={box}>
          <Row gap={12}><Glyph name={i.kind === 'list' ? 'basket' : i.kind === 'cookbook' ? 'book' : 'users'} size={26} color={c.accent} /><Col flex><T w={500}>{i.inviter ? t('invitations.from', { n: i.inviter }) : t('invitations.title')}</T><T tone="ink2">{t(`invitations.to.${i.kind}` as 'invitations.to.list', { n: i.targetName })}</T></Col></Row>
          <Row gap={8}><Button variant="primary" busy={busy === i.id} onPress={() => answer(i.id, true)}>{t('invitations.accept')}</Button><Button variant="quiet" disabled={busy === i.id} onPress={() => answer(i.id, false)}>{t('invitations.decline')}</Button></Row>
        </Col>
      ))}
      {verify && <Col gap={4} style={box}><T size="sm">{t('verify.banner')}</T>{!sent && <Link size="sm" onPress={() => void post('/api/me/resend-verification').then(() => setSent(true)).catch(errorToast)}>{t('verify.resend')}</Link>}</Col>}
    </Col>
  );
}
