// Statistik: Was kaufen wir, was kostet es, wo ist es günstiger? Grundlage sind abgehakte Artikel und Kassenbons.
// Alles kommt aus GET /api/stats?days= (ein Aufruf, serverseitig zwischengespeichert). Texte lokal (de/en).
import { useEffect, useState } from 'preact/hooks';
import './stats.css';
import { categoryName, errorToast, toast } from '../store';
import { getLang } from '../i18n';
import { del, get } from '../api';
import { formatMoney } from '../lib/device';
import { Spinner, confirmDialog } from '../ui';

const de = {
  title: 'Statistik', d30: '30 Tage', d90: '3 Monate', d365: '12 Monate',
  spend: 'Ausgaben', month: 'Dieser Monat', vsPrev: '{p} zum Vormonat bis heute', prevNone: 'Vormonat bis heute ohne Preise', trips: 'Einkäufe', perTrip: 'Ø {v} pro Einkauf',
  items: 'Gekaufte Artikel', distinct: '{n} verschiedene', priced: 'Preise bei {p} der Käufe bekannt', noPrices: 'Noch keine Preise. Kassenbons übernehmen oder Preise an Artikeln eintragen.',
  months: 'Ausgaben pro Monat', monthsN: 'Gekaufte Artikel pro Monat', soon: 'Bald wieder fällig', top: 'Am häufigsten gekauft', times: '{n}×',
  cats: 'Nach Bereich', stores: 'Läden', storeTrips: '{n} Einkäufe', cheaper: 'Wo ist es günstiger?', cheaperAt: 'bei {s}', save: '{v} günstiger',
  trends: 'Preisentwicklung', since: 'zuletzt {v}', receipts: 'Einkäufe mit Kassenbon', lines: '{n} Positionen', undo: 'Einkauf löschen',
  undoAsk: 'Diesen Einkauf aus Statistik und Preisen löschen? Abgehakte Artikel bleiben abgehakt.', undone: 'Einkauf gelöscht', budgets: 'Budgets in diesem Monat',
  weekdays: 'Einkaufstage', emptyT: 'Noch nichts zu zählen', empty: 'Die Statistik füllt sich, sobald ihr Artikel abhakt oder Kassenbons übernehmt (in der Liste „Kassenbon fotografieren“ oder per KI-Assistent).',
  wd: 'Mo,Di,Mi,Do,Fr,Sa,So', allBons: 'Alle Bons →', other: 'Sonstiges', unknownStore: 'ohne Laden',
  saved: 'Gespart', savedHint: 'Rabatte und Aktionen auf Kassenbons', deposit: 'Pfandkonto', depositHint: '{p} bezahlt, {b} zurück',
  sort: '{n} Produkte vom Bon ohne dein Wort', sortGo: 'Zuordnen →',
};
const en: typeof de = {
  title: 'Statistics', d30: '30 days', d90: '3 months', d365: '12 months',
  spend: 'Spending', month: 'This month', vsPrev: '{p} vs same days last month', prevNone: 'no prices same days last month', trips: 'Shopping trips', perTrip: 'avg {v} per trip',
  items: 'Items bought', distinct: '{n} different', priced: 'prices known for {p} of purchases', noPrices: 'No prices yet. Add receipts or enter prices on items.',
  months: 'Spending per month', monthsN: 'Items bought per month', soon: 'Needed again soon', top: 'Bought most often', times: '{n}×',
  cats: 'By section', stores: 'Stores', storeTrips: '{n} trips', cheaper: 'Where is it cheaper?', cheaperAt: 'at {s}', save: '{v} cheaper',
  trends: 'Price changes', since: 'last {v}', receipts: 'Trips with receipt', lines: '{n} lines', undo: 'Delete trip',
  undoAsk: 'Remove this trip from statistics and prices? Checked items stay checked.', undone: 'Trip deleted', budgets: 'Budgets this month',
  weekdays: 'Shopping days', emptyT: 'Nothing to count yet', empty: 'Statistics fill up as you check off items or add receipts (“Photograph receipt” in a list, or via an AI assistant).',
  wd: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', allBons: 'All receipts →', other: 'Other', unknownStore: 'no store',
  saved: 'Saved', savedHint: 'Discounts and offers on receipts', deposit: 'Deposit account', depositHint: '{p} paid, {b} returned',
  sort: '{n} products from receipts without your word', sortGo: 'Sort →',
};
type K = keyof typeof de;
const st = (k: K, v?: Record<string, string | number>) => { let s: string = (getLang() === 'en' ? en : de)[k]; for (const [a, b] of Object.entries(v ?? {})) s = s.replaceAll(`{${a}}`, String(b)); return s; };
const money = (c: number | null | undefined) => formatMoney(c ?? 0, 'EUR', getLang());
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n)).toLocaleString(getLang())} %`;
const dateShort = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(getLang(), { day: 'numeric', month: 'short' });

/** Säulen mit Hover-/Fokus-Hinweis; eine Reihe, eine Farbe. */
function Columns({ data, label }: { data: Array<{ key: string; label: string; value: number; tip: string }>; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div class="st-cols" role="list" aria-label={label}>
      {data.map((d) => (
        <div class="st-col" role="listitem" key={d.key} tabIndex={0} data-tip={d.tip} aria-label={d.tip}>
          <span class="st-col-bar" style={{ height: `${Math.max(d.value ? 3 : 0, (d.value / max) * 100)}%` }} />
          <small>{d.label}</small>
        </div>
      ))}
    </div>
  );
}

function Bar({ value, max, over }: { value: number; max: number; over?: boolean }) {
  return <span class={`st-bar${over ? ' is-over' : ''}`}><span style={{ width: `${Math.min(100, (value / Math.max(1, max)) * 100)}%` }} /></span>;
}

function Receipts({ list, onChange }: { list: any[]; onChange: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const toggle = (id: string) => {
    if (open === id) { setOpen(null); return; }
    setOpen(id); setDetail(null);
    get(`/api/receipts/${id}`).then(setDetail).catch(errorToast);
  };
  const remove = async (id: string) => {
    if (!confirmDialog(st('undoAsk'))) return;
    try { await del(`/api/receipts/${id}`); toast(st('undone')); setOpen(null); onChange(); } catch (e) { errorToast(e); }
  };
  return (
    <ul class="st-receipts">
      {list.map((r) => (
        <li key={r.id} class={open === r.id ? 'is-open' : ''}>
          <button type="button" class="st-receipt" aria-expanded={open === r.id} onClick={() => toggle(r.id)}>
            <span class="st-receipt-date">{dateShort(r.date)}</span>
            <span class="grow">{r.store ?? st('unknownStore')}<small>{st('lines', { n: r.lines })}{r.list ? ` · ${r.list}` : ''}</small></span>
            <strong>{money(r.totalCents)}</strong>
          </button>
          {open === r.id && (
            <div class="st-receipt-lines">
              {!detail ? <Spinner /> : (
                <>
                  <ul>{detail.items.map((l: any, i: number) => <li key={i}><span>{l.quantity ? `${l.quantity} ` : ''}{l.name}</span><span>{money(l.priceCents)}</span></li>)}</ul>
                  <button type="button" class="link danger" onClick={() => remove(r.id)}>{st('undo')}</button>
                </>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Stats() {
  const [days, setDays] = useState(90);
  const [s, setS] = useState<any>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => { setS(null); get(`/api/stats?days=${days}`).then(setS).catch(errorToast); }, [days, rev]);
  const head = (
    <header class="page-head st-head">
      <h1 class="grow">{st('title')}</h1>
      <div class="st-seg" role="group" aria-label={st('title')}>
        {([30, 90, 365] as const).map((d) => <button type="button" key={d} aria-pressed={days === d} class={days === d ? 'is-on' : ''} onClick={() => setDays(d)}>{st(`d${d}` as K)}</button>)}
      </div>
    </header>
  );
  if (!s) return <div class="page">{head}<Spinner /></div>;
  if (!s.total || !s.kpi) return (
    <div class="page">{head}
      <div class="st-empty"><h2>{st('emptyT')}</h2><p>{st('empty')}</p></div>
      {s.receipts?.length ? <section class="st-card"><h2 class="st-h2link"><span>{st('receipts')}</span><a href="/bons">{st('allBons')}</a></h2><Receipts list={s.receipts} onChange={() => setRev(rev + 1)} /></section> : null}
    </div>
  );
  const k = s.kpi;
  const hasMoney = k.spendCents > 0 || s.months.some((m: any) => m.cents > 0);
  const monthDelta = k.prevMonthCents ? ((k.monthCents - k.prevMonthCents) / k.prevMonthCents) * 100 : null;
  const monthLabel = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(getLang(), { month: 'narrow' });
  const monthLong = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(getLang(), { month: 'long', year: 'numeric' });
  const catMax = Math.max(1, ...s.categories.map((c: any) => (hasMoney ? c.cents : c.n)));
  const topMax = Math.max(1, ...s.top.map((r: any) => r.n));
  const wdMax = Math.max(1, ...s.weekdays.map((w: any) => w.trips));
  const wdNames = st('wd').split(',');
  return (
    <div class="page st-page">
      {head}
      <div class="st-kpis">
        <div class="st-kpi">
          <span class="st-kpi-label">{st('spend')}</span>
          <strong>{hasMoney ? money(k.spendCents) : '–'}</strong>
          <small>{hasMoney ? st('priced', { p: `${Math.round(k.pricedShare * 100)} %` }) : st('noPrices')}</small>
        </div>
        <div class="st-kpi">
          <span class="st-kpi-label">{st('month')}</span>
          <strong>{hasMoney ? money(k.monthCents) : '–'}</strong>
          <small>{monthDelta === null ? (hasMoney ? st('prevNone') : '') : st('vsPrev', { p: pct(monthDelta) })}</small>
        </div>
        <div class="st-kpi">
          <span class="st-kpi-label">{st('trips')}</span>
          <strong>{k.trips}</strong>
          <small>{k.avgTripCents ? st('perTrip', { v: money(k.avgTripCents) }) : ''}</small>
        </div>
        <div class="st-kpi">
          <span class="st-kpi-label">{st('items')}</span>
          <strong>{k.items}</strong>
          <small>{st('distinct', { n: k.distinctItems })}</small>
        </div>
      </div>
      {s.extras && (s.extras.savedCents > 0 || s.extras.depositPaidCents > 0) && (
        <div class="st-kpis st-kpis-2">
          {s.extras.savedCents > 0 && <div class="st-kpi"><span class="st-kpi-label">{st('saved')}</span><strong class="st-good">{money(s.extras.savedCents)}</strong><small>{st('savedHint')}</small></div>}
          {s.extras.depositPaidCents > 0 && <div class="st-kpi"><span class="st-kpi-label">{st('deposit')}</span><strong>{money(s.extras.depositOpenCents)}</strong><small>{st('depositHint', { p: money(s.extras.depositPaidCents), b: money(s.extras.depositBackCents) })}</small></div>}
        </div>
      )}
      {s.unassigned > 0 && <a class="st-sort" href="/artikel"><span class="grow">{st('sort', { n: s.unassigned })}</span><span>{st('sortGo')}</span></a>}

      <div class="st-grid">
        <section class="st-card st-wide">
          <h2>{hasMoney ? st('months') : st('monthsN')}</h2>
          <Columns label={hasMoney ? st('months') : st('monthsN')} data={s.months.map((m: any) => ({ key: m.month, label: monthLabel(m.month), value: hasMoney ? m.cents : m.n, tip: `${monthLong(m.month)}: ${hasMoney ? money(m.cents) : m.n} · ${st('storeTrips', { n: m.trips })}` }))} />
        </section>

        {s.soon.length > 0 && (
          <section class="st-card">
            <h2>{st('soon')}</h2>
            <ul class="st-rows">{s.soon.map((x: any) => <li key={x.name}><span class="grow">{x.name}</span><small>{dateShort(x.expectedAt)}</small></li>)}</ul>
          </section>
        )}

        {s.cheaper.length > 0 && (
          <section class="st-card">
            <h2>{st('cheaper')}</h2>
            <ul class="st-rows">
              {s.cheaper.map((x: any) => (
                <li key={x.name}>
                  <span class="grow">{x.name}<small>{st('cheaperAt', { s: x.cheapest })} {money(x.cheapestCents)}</small></span>
                  <span class="st-good">{st('save', { v: money(x.saveCents) })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section class="st-card">
          <h2>{st('top')}</h2>
          <ul class="st-rows st-ranked">
            {s.top.map((r: any) => (
              <li key={r.name}>
                <span class="grow">{r.name}<Bar value={r.n} max={topMax} /></span>
                <span class="st-num">{st('times', { n: r.n })}{r.cents ? <small>{money(r.cents)}</small> : null}</span>
              </li>
            ))}
          </ul>
        </section>

        <section class="st-card">
          <h2>{st('cats')}</h2>
          <ul class="st-rows st-ranked">
            {s.categories.slice(0, 10).map((c: any) => (
              <li key={c.category}>
                <span class="grow">{c.category === 'other' ? st('other') : categoryName(c.category)}<Bar value={hasMoney ? c.cents : c.n} max={catMax} /></span>
                <span class="st-num">{hasMoney ? money(c.cents) : c.n}</span>
              </li>
            ))}
          </ul>
        </section>

        {s.trends.some((x: any) => x.changePct !== null) && (
          <section class="st-card">
            <h2>{st('trends')}</h2>
            <ul class="st-rows">
              {s.trends.filter((x: any) => x.changePct !== null).map((x: any) => (
                <li key={x.name}>
                  <span class="grow">{x.name}<small>{st('since', { v: money(x.lastCents) })}</small></span>
                  <span class={x.changePct > 0 ? 'st-bad' : x.changePct < 0 ? 'st-good' : 'st-num'}>{x.changePct > 0 ? '↑' : x.changePct < 0 ? '↓' : ''} {pct(x.changePct)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {s.stores.length > 0 && (
          <section class="st-card">
            <h2>{st('stores')}</h2>
            <ul class="st-rows">{s.stores.map((x: any) => <li key={x.name}><span class="grow">{x.name}<small>{st('storeTrips', { n: x.trips })}</small></span><span class="st-num">{x.cents ? money(x.cents) : ''}</span></li>)}</ul>
          </section>
        )}

        {s.budgets.length > 0 && (
          <section class="st-card">
            <h2>{st('budgets')}</h2>
            <ul class="st-rows st-ranked">
              {s.budgets.map((b: any) => (
                <li key={b.id}><span class="grow">{b.name}<Bar value={b.cents} max={b.budget} over={b.cents > b.budget} /></span><span class="st-num">{money(b.cents)}<small>/ {money(b.budget)}</small></span></li>
              ))}
            </ul>
          </section>
        )}

        <section class="st-card">
          <h2>{st('weekdays')}</h2>
          <div class="st-week">
            {s.weekdays.map((w: any, i: number) => (
              <div key={w.wd} class="st-day" data-tip={`${wdNames[i]}: ${st('storeTrips', { n: w.trips })}`} tabIndex={0} aria-label={`${wdNames[i]}: ${st('storeTrips', { n: w.trips })}`}>
                <span style={{ opacity: w.trips ? 0.25 + 0.75 * (w.trips / wdMax) : 0.08 }} />
                <small>{wdNames[i]}</small>
              </div>
            ))}
          </div>
        </section>

        {s.receipts.length > 0 && (
          <section class="st-card st-wide">
            <h2 class="st-h2link"><span>{st('receipts')}</span><a href="/bons">{st('allBons')}</a></h2>
            <Receipts list={s.receipts} onChange={() => setRev(rev + 1)} />
          </section>
        )}
      </div>
    </div>
  );
}
