// Statistik aus GET /api/stats?days=. Texte: web/src/lib/statsText.ts
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { categoryName, errorToast, toast } from '@web/store';
import { getLang } from '@web/i18n';
import { st, type StatsKey as K } from '@web/lib/statsText';
import { formatMoney } from '@/platform/device';
import { copyOf, del, get } from '@/platform/api';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { Col, Empty, Header, Line, Link, Press, Row, Screen, SectionTitle, Segmented, Spinner, T, buzz, confirm, showDay, useWide } from '@/ui';

const money = (c: number | null | undefined) => formatMoney(c ?? 0, 'EUR', getLang());
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n)).toLocaleString(getLang())} %`;
const short = (d: string) => showDay(d.slice(0, 10), { day: 'numeric', month: 'short' });

/** Säulen: antippen zeigt den genauen Wert darüber (die Rolle des Hover-Hinweises im Web). */
function Columns({ data, label }: { data: Array<{ key: string; label: string; value: number; tip: string }>; label: string }) {
  const { c } = useTheme();
  const [sel, setSel] = useState(data.length - 1);
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <Col gap={8}>
      <T size="sm" tone="ink2" num accessibilityLiveRegion="polite">{data[sel]?.tip ?? ''}</T>
      <Row gap={4} style={{ height: 160, alignItems: 'flex-end' }} accessibilityLabel={label}>
        {data.map((d, i) => (
          <Press key={d.key} accessibilityLabel={d.tip} onPress={() => { buzz.tap(); setSel(i); }} style={{ flex: 1, height: 160, justifyContent: 'flex-end', gap: 6 }}>
            <View style={{ height: Math.max(d.value ? 3 : 0, (d.value / max) * 130), borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: c.accent, opacity: i === sel ? 1 : 0.45 }} />
            <T size="xs" tone={i === sel ? 'ink' : 'ink3'} center>{d.label}</T>
          </Press>
        ))}
      </Row>
    </Col>
  );
}
function Bar({ value, max, over }: { value: number; max: number; over?: boolean }) {
  const { c } = useTheme();
  return <View style={{ height: 4, borderRadius: 2, backgroundColor: c.sunk, marginTop: 4 }}><View style={{ height: 4, borderRadius: 2, width: `${Math.min(100, (value / Math.max(1, max)) * 100)}%`, backgroundColor: over ? c.danger : c.accent }} /></View>;
}
function Item({ title, sub, end, endSub, bar, good }: { title: string; sub?: string; end?: string; endSub?: string; bar?: ReactNode; good?: boolean }) {
  return (
    <Row gap={12} style={{ minHeight: 48, paddingVertical: 6 }}>
      <View style={{ flex: 1 }}><T lines={2}>{title}</T>{!!sub && <T size="sm" tone="ink2" num>{sub}</T>}{bar}</View>
      {!!end && <View style={{ alignItems: 'flex-end' }}><T w={500} num tone={good ? 'accent' : 'ink'}>{end}</T>{!!endSub && <T size="sm" tone="ink2" num>{endSub}</T>}</View>}
    </Row>
  );
}
function Receipts({ list, onChange }: { list: any[]; onChange: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const toggle = (id: string) => { if (open === id) { setOpen(null); return; } setOpen(id); setDetail(null); get(`/api/receipts/${id}`).then(setDetail).catch(errorToast); };
  const remove = async (id: string) => { if (!(await confirm(st('undoAsk'), { danger: true }))) return; try { await del(`/api/receipts/${id}`); toast(st('undone')); setOpen(null); onChange(); } catch (e) { errorToast(e); } };
  return (
    <View>
      <Row between><SectionTitle>{st('receipts')}</SectionTitle><Link size="sm" onPress={() => go('/bons')}>{st('allBons')}</Link></Row>
      {list.map((r) => (
        <View key={r.id}>
          <Line title={r.store ?? st('unknownStore')} sub={`${short(r.date)} · ${st('lines', { n: r.lines })}${r.list ? ` · ${r.list}` : ''}`} end={<T w={500} num>{money(r.totalCents)}</T>} onPress={() => toggle(r.id)} />
          {open === r.id && <Col gap={4} style={{ paddingLeft: 12, paddingVertical: 8 }}>{!detail ? <Spinner /> : <>{detail.items.map((l: any, i: number) => <Row key={i} between gap={12}><T size="sm" style={{ flex: 1 }}>{l.quantity ? `${l.quantity} ` : ''}{l.name}</T><T size="sm" num>{money(l.priceCents)}</T></Row>)}<Link size="sm" tone="danger" onPress={() => void remove(r.id)}>{st('undo')}</Link></>}</Col>}
        </View>
      ))}
    </View>
  );
}

export default function Stats() {
  const { c } = useTheme();
  const wide = useWide();
  const [days, setDays] = useState<'30' | '90' | '365'>('90');
  const [s, setS] = useState<any>(null);
  const [rev, setRev] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true; setS(copyOf(`/api/stats?days=${days}`) ?? null); setFailed(false);
    get(`/api/stats?days=${days}`).then((x) => { if (live) setS(x); }).catch((e) => { if (live) { setFailed(true); errorToast(e); } });
    return () => { live = false; };
  }, [days, rev]);
  const again = () => setRev((x) => x + 1);
  const body = () => {
    if (failed) return <Empty icon="basket" title={st('emptyT')}>{st('empty')}</Empty>;
    if (!s) return <Spinner center />;
    if (!s.total || !s.kpi) return <><Empty icon="basket" title={st('emptyT')}>{st('empty')}</Empty>{s.receipts?.length ? <Receipts list={s.receipts} onChange={again} /> : null}</>;
    const k = s.kpi;
    const has = k.spendCents > 0 || s.months.some((m: any) => m.cents > 0);
    const delta = k.prevMonthCents ? ((k.monthCents - k.prevMonthCents) / k.prevMonthCents) * 100 : null;
    const mon = (m: string, long: boolean) => showDay(`${m}-15`, long ? { month: 'long', year: 'numeric' } : { month: 'narrow' });
    const top = Math.max(1, ...s.top.map((r: any) => r.n));
    const cat = Math.max(1, ...s.categories.map((x: any) => (has ? x.cents : x.n)));
    const wd = Math.max(1, ...s.weekdays.map((w: any) => w.trips));
    const names = st('wd').split(',');
    const kpi = (label: string, value: string, sub: string) => <View key={label} style={{ width: wide ? '25%' : '50%', paddingVertical: 12, paddingRight: 12 }}><T size="sm" tone="ink2">{label}</T><T size="2xl" w={500} num lines={1}>{value}</T><T size="sm" tone="ink3">{sub}</T></View>;
    const x = s.extras;
    const trends = s.trends.filter((y: any) => y.changePct !== null);
    return (
      <Col gap={8}>
        <Row wrap top>
          {kpi(st('spend'), has ? money(k.spendCents) : '–', has ? st('priced', { p: `${Math.round(k.pricedShare * 100)} %` }) : st('noPrices'))}
          {kpi(st('month'), has ? money(k.monthCents) : '–', delta === null ? (has ? st('prevNone') : '') : st('vsPrev', { p: pct(delta) }))}
          {kpi(st('trips'), String(k.trips), k.avgTripCents ? st('perTrip', { v: money(k.avgTripCents) }) : '')}
          {kpi(st('items'), String(k.items), st('distinct', { n: k.distinctItems }))}
          {x?.savedCents > 0 && kpi(st('saved'), money(x.savedCents), st('savedHint'))}
          {x?.depositPaidCents > 0 && kpi(st('deposit'), money(x.depositOpenCents), st('depositHint', { p: money(x.depositPaidCents), b: money(x.depositBackCents) }))}
        </Row>
        {s.unassigned > 0 && <Line lead="tag" title={st('sort', { n: s.unassigned })} sub={st('sortGo')} lines={2} chevron onPress={() => go('/artikel')} />}
        <View><SectionTitle>{st(has ? 'months' : 'monthsN')}</SectionTitle><Columns key={`${days}${rev}`} label={st(has ? 'months' : 'monthsN')} data={s.months.map((m: any) => ({ key: m.month, label: mon(m.month, false), value: has ? m.cents : m.n, tip: `${mon(m.month, true)}: ${has ? money(m.cents) : m.n} · ${st('storeTrips', { n: m.trips })}` }))} /></View>
        {s.soon.length > 0 && <View><SectionTitle>{st('soon')}</SectionTitle>{s.soon.map((y: any) => <Item key={y.name} title={y.name} end={short(y.expectedAt)} />)}</View>}
        {s.cheaper.length > 0 && <View><SectionTitle>{st('cheaper')}</SectionTitle>{s.cheaper.map((y: any) => <Item key={y.name} title={y.name} sub={`${st('cheaperAt', { s: y.cheapest })} ${money(y.cheapestCents)}`} end={st('save', { v: money(y.saveCents) })} good />)}</View>}
        <View><SectionTitle>{st('top')}</SectionTitle>{s.top.map((y: any) => <Item key={y.name} title={y.name} bar={<Bar value={y.n} max={top} />} end={st('times', { n: y.n })} endSub={y.cents ? money(y.cents) : undefined} />)}</View>
        <View><SectionTitle>{st('cats')}</SectionTitle>{s.categories.slice(0, 10).map((y: any) => <Item key={y.category} title={y.category === 'other' ? st('other') : categoryName(y.category)} bar={<Bar value={has ? y.cents : y.n} max={cat} />} end={has ? money(y.cents) : String(y.n)} />)}</View>
        {trends.length > 0 && <View><SectionTitle>{st('trends')}</SectionTitle>{trends.map((y: any) => <Item key={y.name} title={y.name} sub={st('since', { v: money(y.lastCents) })} good={y.changePct < 0} end={`${y.changePct > 0 ? '↑ ' : y.changePct < 0 ? '↓ ' : ''}${pct(y.changePct)}`} />)}</View>}
        {s.stores.length > 0 && <View><SectionTitle>{st('stores')}</SectionTitle>{s.stores.map((y: any) => <Item key={y.name} title={y.name} sub={st('storeTrips', { n: y.trips })} end={y.cents ? money(y.cents) : undefined} />)}</View>}
        {s.budgets.length > 0 && <View><SectionTitle>{st('budgets')}</SectionTitle>{s.budgets.map((b: any) => <Item key={b.id} title={b.name} bar={<Bar value={b.cents} max={b.budget} over={b.cents > b.budget} />} end={money(b.cents)} endSub={`/ ${money(b.budget)}`} />)}</View>}
        <View><SectionTitle>{st('weekdays')}</SectionTitle><Row gap={6}>{s.weekdays.map((w: any, i: number) => <View key={w.wd} accessible accessibilityLabel={`${names[i]}: ${st('storeTrips', { n: w.trips })}`} style={{ flex: 1, gap: 6 }}><View style={{ height: 40, borderRadius: 6, backgroundColor: c.accent, opacity: w.trips ? 0.25 + 0.75 * (w.trips / wd) : 0.08 }} /><T size="xs" tone="ink2" center>{names[i]}</T><T size="xs" tone="ink3" num center>{w.trips || ''}</T></View>)}</Row></View>
        {s.receipts.length > 0 && <Receipts list={s.receipts} onChange={again} />}
      </Col>
    );
  };
  return (
    <Screen max={760} onRefresh={async () => again()}>
      <Header title={st('title')} back="/" />
      <Segmented label={st('title')} value={days} onChange={setDays} options={(['30', '90', '365'] as const).map((d) => ({ value: d, label: st(`d${d}` as K) }))} />
      {body()}
    </Screen>
  );
}
