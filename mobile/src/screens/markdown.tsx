import { useEffect, useState, type ReactNode } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { useStore } from '@web/store';
import { t } from '@web/i18n';
import { parseMarkdown, type Block, type Inline } from '@shared/markdown';
import { get } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { MONO, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { Col, Header, Link, Row, Rule, Screen, Spinner, T } from '@/ui';

const open = (href: string) => { if (href.startsWith('/')) go(href); else void Linking.openURL(href).catch(() => undefined); };
const inline = (n: Inline[]): ReactNode[] => n.map((x, i) => {
  if (x.t === 'text') return x.v;
  if (x.t === 'br') return '\n';
  if (x.t === 'code') return <T key={i} inherit style={{ fontFamily: MONO }}>{x.v}</T>;
  if (x.t === 'strong') return <T key={i} inherit w={500}>{inline(x.c)}</T>;
  if (x.t === 'em') return <T key={i} inherit style={{ fontStyle: 'italic' }}>{inline(x.c)}</T>;
  return <T key={i} inherit tone="accent" accessibilityRole="link" onPress={() => open(x.href)}>{inline(x.c)}</T>;
});
function Part({ b }: { b: Block }) {
  const { c, r } = useTheme();
  if (b.t === 'h') return <T size={b.level === 1 ? 'xl' : 'lg'} w={500} serif={b.level < 3} style={{ paddingTop: 12 }}>{inline(b.c)}</T>;
  if (b.t === 'p') return <T selectable>{inline(b.c)}</T>;
  if (b.t === 'quote') return <T tone="ink2" selectable style={{ paddingLeft: 16 }}>{inline(b.c)}</T>;
  if (b.t === 'hr') return <Rule />;
  if (b.t === 'pre') return <ScrollView horizontal style={{ backgroundColor: c.sunk, borderRadius: r.sm }} contentContainerStyle={{ padding: 12 }}><T size="xs" selectable style={{ fontFamily: MONO }}>{b.v}</T></ScrollView>;
  if (b.t === 'table') return <ScrollView horizontal><View>{[b.head, ...b.rows].map((row, i) => <Row key={i} gap={16} top style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.rule }}>{row.map((x, j) => <T key={j} size="sm" w={i ? 400 : 500} style={{ width: 170 }}>{inline(x)}</T>)}</Row>)}</View></ScrollView>;
  return <Col gap={8}>{b.items.map((x, i) => <Row key={i} gap={12} top><T tone="ink3" num style={{ minWidth: 14 }}>{b.t === 'ol' ? `${i + 1}.` : '–'}</T><T selectable style={{ flex: 1 }}>{inline(x)}</T></Row>)}</Col>;
}
export function Markdown({ text }: { text: string }) { return <Col gap={12}>{parseMarkdown(text).map((b, i) => <Part key={i} b={b} />)}</Col>; }

export type LegalKind = 'imprint' | 'privacy';
export function LegalScreen({ kind }: { kind: LegalKind }) {
  const [d, setD] = useState<{ mode: string; url: string | null; markdown: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { get(`/api/legal/${kind}`).then(setD).catch(() => setFailed(true)); }, [kind]);
  return (
    <Screen max={720}>
      <Header title={t(kind === 'imprint' ? 'legal.imprint' : 'legal.privacy')} back="/" />
      {failed ? <T tone="ink2">{t('common.error')}</T> : !d ? <Spinner center /> : d.mode === 'markdown' ? <Markdown text={d.markdown} /> : d.mode === 'url' && d.url ? <Link onPress={() => open(d.url!)}>{d.url}</Link> : <T tone="ink2">{t('legal.missing')}</T>}
    </Screen>
  );
}
export function LegalLinks() {
  const legal = useStore((s) => s.instance?.legal) as Record<LegalKind, { mode: string; url?: string | null }> | undefined;
  const on = (['imprint', 'privacy'] as const).filter((k) => baseUrl() && legal?.[k]?.mode && legal[k].mode !== 'off');
  if (!on.length) return null;
  return <Row gap={20} wrap>{on.map((k) => <Link key={k} size="sm" tone="ink2" onPress={() => { const e = legal![k]; if (e.mode === 'url' && e.url) open(e.url); else go(k === 'imprint' ? '/impressum' : '/datenschutz'); }}>{t(k === 'imprint' ? 'legal.imprint' : 'legal.privacy')}</Link>)}</Row>;
}
