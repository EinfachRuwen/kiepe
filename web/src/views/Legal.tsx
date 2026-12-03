// Impressum und Datenschutzerklärung: öffentliche Seiten, Fußzeilen-Links und sicheres Markdown-Rendering.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useStore } from '../store';
import { t } from '../i18n';
import { Spinner } from '../ui';
import { get } from '../api';
import { parseMarkdown, type Block, type Inline } from '../../../shared/markdown';

export type LegalKind = 'imprint' | 'privacy';
export const LEGAL_PATH: Record<LegalKind, string> = { imprint: '/impressum', privacy: '/datenschutz' };

/** Rendert den Markdown-Syntaxbaum als Elemente – nie als HTML-String. */
function renderInline(nodes: Inline[]): ComponentChildren[] {
  return nodes.map((n) => {
    switch (n.t) {
      case 'text': return n.v;
      case 'br': return <br />;
      case 'code': return <code>{n.v}</code>;
      case 'strong': return <strong>{renderInline(n.c)}</strong>;
      case 'em': return <em>{renderInline(n.c)}</em>;
      case 'link': return n.href.startsWith('/') ? <a href={n.href}>{renderInline(n.c)}</a> : <a href={n.href} target="_blank" rel="noopener noreferrer nofollow">{renderInline(n.c)}</a>;
    }
  });
}
function renderBlock(b: Block) {
  switch (b.t) {
    case 'h': { const H = (`h${Math.min(b.level + 1, 4)}`) as 'h2'; return <H>{renderInline(b.c)}</H>; }
    case 'p': return <p>{renderInline(b.c)}</p>;
    case 'quote': return <blockquote>{renderInline(b.c)}</blockquote>;
    case 'hr': return <hr />;
    case 'ul': return <ul>{b.items.map((i) => <li>{renderInline(i)}</li>)}</ul>;
    case 'ol': return <ol>{b.items.map((i) => <li>{renderInline(i)}</li>)}</ol>;
    case 'pre': return <pre class="prose-code"><code>{b.v}</code></pre>;
    case 'table': return <div class="prose-table"><table><thead><tr>{b.head.map((c) => <th>{renderInline(c)}</th>)}</tr></thead><tbody>{b.rows.map((r) => <tr>{r.map((c) => <td>{renderInline(c)}</td>)}</tr>)}</tbody></table></div>;
  }
}
export function Markdown({ text }: { text: string }) {
  return <div class="prose">{parseMarkdown(text).map(renderBlock)}</div>;
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  const [data, setData] = useState<{ mode: string; url: string | null; markdown: string; instanceName: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { get(`/api/legal/${kind}`).then(setData).catch(() => setFailed(true)); }, [kind]);
  useEffect(() => { if (data?.mode === 'url' && data.url) location.replace(data.url); }, [data]);
  const title = t(kind === 'imprint' ? 'legal.imprint' : 'legal.privacy');
  useEffect(() => { document.title = title; }, [title]);
  return (
    <main class="auth legal-page">
      <div class="auth-card legal-card">
        <div class="brand"><img src="/logo.svg" alt="" width="44" height="44" /><span>{data?.instanceName ?? 'Kiepe'}</span></div>
        <h1>{title}</h1>
        {failed ? <p class="hint">{t('common.error')}</p> : !data ? <Spinner /> : data.mode === 'markdown' ? <Markdown text={data.markdown} />
          : data.mode === 'url' && data.url ? <p><a href={data.url} rel="noopener noreferrer">{data.url}</a></p>
          : <p class="hint">{t('legal.missing')}</p>}
        <p class="auth-links"><a href="/">{t('common.back')}</a></p>
      </div>
      <LegalLinks class="auth-foot" />
    </main>
  );
}

/** Links für Fußzeilen. Bei "externer Link" geht es direkt dorthin, sonst auf /impressum bzw. /datenschutz. */
export function LegalLinks({ class: cls }: { class?: string }) {
  const legal = useStore((s) => s.instance?.legal);
  if (!legal) return null;
  const links = (['imprint', 'privacy'] as const).filter((k) => legal[k]?.mode && legal[k].mode !== 'off');
  if (!links.length) return null;
  return (
    <nav class={`legal-links ${cls ?? ''}`} aria-label={t('legal.title')}>
      {links.map((k) => {
        const e = legal[k];
        const label = t(k === 'imprint' ? 'legal.imprint' : 'legal.privacy');
        return e.mode === 'url' && e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{label}</a> : <a href={LEGAL_PATH[k]}>{label}</a>;
      })}
    </nav>
  );
}
