import { useEffect, useState } from 'preact/hooks';
import { categoryName, errorToast } from '../store';
import { t, getLang } from '../i18n';
import { Button, Empty, Field, Icon, Sheet, Spinner, confirmDialog } from '../ui';
import { del, get, post } from '../api';
import { renderCode } from '../lib/barcode';
import { scannerSupported, formatMoney } from '../lib/device';
import { ScanSheet } from './ListView';
import { PriceStats } from './Receipt';

interface Card { id: string; name: string; code: string; format: 'ean13' | 'code128' | 'qr'; color: string; note: string }

export function Cards() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [show, setShow] = useState<Card | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => get<{ cards: Card[] }>('/api/cards').then((r) => setCards(r.cards)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  return (
    <div class="page">
      <header class="page-head"><h1 class="grow">{t('cards.title')}</h1><Button icon="plus" onClick={() => setAdding(true)}>{t('cards.add')}</Button></header>
      {!cards ? <Spinner /> : !cards.length ? <Empty icon="credit-card" title={t('cards.title')}>{t('cards.empty')}</Empty> : (
        <div class="cards">
          {cards.map((c) => (
            <button type="button" class="loyalty" style={{ '--card': c.color } as any} onClick={() => setShow(c)} key={c.id}>
              <strong>{c.name}</strong>
              <small>{c.note || c.code}</small>
            </button>
          ))}
        </div>
      )}
      {show && (
        <Sheet open onClose={() => setShow(null)} title={show.name}>
          <div class={`code-view code-${show.format}`} dangerouslySetInnerHTML={{ __html: renderCode(show.format, show.code) ?? '' }} />
          <p class="code-text">{show.code}</p>
          <p class="hint">{t('cards.brightness')}</p>
          <div class="sheet-actions split">
            <Button variant="danger" icon="trash" onClick={async () => { if (confirmDialog(`${show.name}: ${t('common.delete')}?`)) { await del(`/api/cards/${show.id}`); setShow(null); void load(); } }}>{t('common.delete')}</Button>
          </div>
        </Sheet>
      )}
      {adding && <CardForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void load(); }} />}
    </div>
  );
}

const COLORS = ['#2f6b4f', '#b23a2e', '#1f4e8c', '#c9861a', '#6b3f86', '#222222', '#0f7a7a', '#d35400'];

function CardForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: '', code: '', format: 'code128' as Card['format'], color: COLORS[0], note: '' });
  const [scan, setScan] = useState(false);
  const preview = f.code ? renderCode(f.format, f.code) : null;
  return (
    <Sheet open onClose={onClose} title={t('cards.add')}>
      <div class="form">
        <Field label={t('cards.name')}><input class="input" value={f.name} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value })} /></Field>
        <Field label={t('cards.code')}>
          <div class="row-actions">
            <input class="input grow" value={f.code} inputMode="text" onInput={(e) => setF({ ...f, code: (e.target as HTMLInputElement).value.trim() })} />
            {scannerSupported() && <Button icon="scan" onClick={() => setScan(true)}>{t('cards.scan')}</Button>}
          </div>
        </Field>
        <Field label={t('cards.format')}>
          <select class="input" value={f.format} onChange={(e) => setF({ ...f, format: (e.target as HTMLSelectElement).value as Card['format'] })}>
            <option value="code128">Code 128</option><option value="ean13">EAN-13</option><option value="qr">QR</option>
          </select>
        </Field>
        <Field label={t('cards.color')}>
          <div class="swatches">{COLORS.map((c) => <button type="button" class={`swatch ${f.color === c ? 'is-on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setF({ ...f, color: c })} />)}</div>
        </Field>
        <Field label={t('cards.note')}><input class="input" value={f.note} onInput={(e) => setF({ ...f, note: (e.target as HTMLInputElement).value })} /></Field>
        {f.code && <div class={`code-view small code-${f.format}`} dangerouslySetInnerHTML={{ __html: preview ?? `<p class="error">${getLang() === 'en' ? 'Code does not fit this format' : 'Code passt nicht zum Format'}</p>` }} />}
        <div class="sheet-actions"><Button variant="primary" disabled={!f.name || !preview} onClick={async () => { try { await post('/api/cards', f); onSaved(); } catch (e) { errorToast(e); } }}>{t('common.save')}</Button></div>
      </div>
      {scan && <ScanSheet onClose={() => setScan(false)} onCode={(code, format) => { setScan(false); setF({ ...f, code, format: format === 'qr_code' ? 'qr' : format === 'ean_13' ? 'ean13' : 'code128' }); }} />}
    </Sheet>
  );
}

// ---------- Statistik ----------
export function Stats() {
  const [s, setS] = useState<any>(null);
  useEffect(() => { get('/api/stats').then(setS).catch(errorToast); }, []);
  if (!s) return <div class="page"><Spinner /></div>;
  const en = getLang() === 'en';
  const maxMonth = Math.max(1, ...s.months.map((m: any) => m.n));
  const maxTop = Math.max(1, ...s.top.map((m: any) => m.n));
  return (
    <div class="page">
      <header class="page-head"><h1 class="grow">{t('stats.title')}</h1>{s.total > 0 && <span class="muted">{t('stats.total', { n: s.total })}</span>}</header>
      {!s.total ? <Empty icon="chart-increasing" title={t('stats.title')}>{t('stats.empty')}</Empty> : (
        <div class="stats-grid">
          <section>
            <h2>{t('stats.top')}</h2>
            <ol class="bars">
              {s.top.map((r: any) => (
                <li key={r.name}><span>{r.name}</span><span class="bar"><span style={{ width: `${(r.n / maxTop) * 100}%` }} /></span><strong>{r.n}</strong></li>
              ))}
            </ol>
          </section>
          <section>
            <h2>{t('stats.months')}</h2>
            <div class="month-chart" role="img" aria-label={t('stats.months')}>
              {s.months.map((m: any) => (
                <div class="month" key={m.month} title={`${m.month}: ${m.n}`}>
                  <span class="col" style={{ height: `${(m.n / maxMonth) * 100}%` }} />
                  <small>{new Date(`${m.month}-15`).toLocaleDateString(getLang(), { month: 'short' })}</small>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2>{t('stats.categories')}</h2>
            <ul class="cat-stats">
              {s.categories.slice(0, 10).map((c: any) => <li key={c.category}><span>{categoryName(c.category)}</span><strong>{c.n}</strong></li>)}
            </ul>
          </section>
          <section>
            <h2>{t('stats.spend')}</h2>
            <ul class="cat-stats">
              {s.spend.map((l: any) => (
                <li key={l.id}>
                  <span>{l.name}</span>
                  <strong>{formatMoney(l.cents, 'EUR', getLang())}{l.budget_cents ? ` / ${formatMoney(l.budget_cents, 'EUR', getLang())}` : ''}</strong>
                  {l.budget_cents ? <span class={`bar ${l.cents > l.budget_cents ? 'over' : ''}`}><span style={{ width: `${Math.min(100, (l.cents / l.budget_cents) * 100)}%` }} /></span> : null}
                </li>
              ))}
            </ul>
            <p class="hint">{en ? 'Spending counts prices you entered on items.' : 'Ausgaben zählen die Preise, die ihr an Artikeln eingetragen habt.'}</p>
          </section>
          <PriceStats />
        </div>
      )}
    </div>
  );
}
