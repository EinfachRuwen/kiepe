// Entdecken: neue Rezepte aus abonnierten Blogs (RSS/Atom). Ein Tipp holt das Rezept über den Link-Import.
import { useEffect, useState } from 'preact/hooks';
import { Button, Glyph, IconButton, Spinner } from '../ui';
import { del, get, post } from '../api';
import { errorToast, toast } from '../store';
import { navigate } from '../router';
import { rt } from './i18n';
import { RecipeImage, lang } from './parts';

interface Feed { id: string; url: string; title: string }
interface Item { title: string; link: string; image: string | null; date: number; feed: string }

export function Discover() {
  const [data, setData] = useState<{ feeds: Feed[]; items: Item[] } | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => get<{ feeds: Feed[]; items: Item[] }>('/api/recipe-feeds').then(setData).catch(errorToast);
  useEffect(() => { void load(); }, []);
  return (
    <div class="page r-library">
      <header class="r-lib-head">
        <div class="r-lib-title"><IconButton icon="back" label={rt('common.back')} onClick={() => navigate('/recipes')} /><h1>{rt('discover.title')}</h1></div>
      </header>
      <p class="hint">{rt('discover.hint')}</p>
      <form class="r-url-form" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try { const r = await post<{ title: string }>('/api/recipe-feeds', { url: url.trim() }); toast(rt('discover.added', { t: r.title })); setUrl(''); await load(); } catch (err) { errorToast(err); } finally { setBusy(false); }
      }}>
        <label class="r-search r-url"><Glyph name="globe" size={18} /><input type="url" required value={url} placeholder={rt('discover.urlPh')} aria-label={rt('discover.urlPh')} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} /></label>
        <Button variant="primary" type="submit" disabled={busy}>{busy ? rt('import.loading') : rt('discover.add')}</Button>
      </form>
      {data && data.feeds.length > 0 && (
        <div class="r-tagbar">{data.feeds.map((f) => <span class="r-tag">{f.title || new URL(f.url).hostname}<button type="button" class="r-tag-x" aria-label={rt('common.remove')} onClick={async () => { await del(`/api/recipe-feeds/${f.id}`).catch(errorToast); void load(); }}><Glyph name="close" size={12} /></button></span>)}</div>
      )}
      {!data ? <Spinner /> : !data.items.length ? <p class="muted">{data.feeds.length ? rt('discover.nothing') : rt('discover.empty')}</p> : (
        <ul class="r-grid">
          {data.items.map((i) => (
            <li><a class="r-card" href={`/recipes/import?url=${encodeURIComponent(i.link)}`}>
              <span class="r-card-media"><RecipeImage src={i.image} title={i.title} /></span>
              <span class="r-card-body"><strong class="r-card-title">{i.title}</strong><span class="r-card-meta">{i.feed}{i.date ? ` · ${new Date(i.date).toLocaleDateString(lang(), { day: 'numeric', month: 'short' })}` : ''}</span></span>
            </a></li>
          ))}
        </ul>
      )}
    </div>
  );
}
