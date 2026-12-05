// Entdecken: neue Rezepte aus abonnierten Blogs (RSS/Atom, ohne Feed über die Sitemap). Ein Tipp holt das Rezept über den Link-Import.
import { useEffect, useState } from 'preact/hooks';
import { Button, Glyph, IconButton, Spinner } from '../ui';
import { del, get, post } from '../api';
import { errorToast, toast } from '../store';
import { navigate } from '../router';
import { rt } from './i18n';
import { RecipeImage, lang } from './parts';

interface Feed { id: string; url: string; title: string; error: string | null }
interface Item { title: string; link: string; image: string | null; date: number; feed: string; feedId?: string }
interface Data { feeds: Feed[]; items: Item[] }

/** Blogs mit funktionierendem Feed als Starthilfe (alle frei erreichbar). */
const SUGGESTIONS: Array<{ name: string; url: string }> = [
  { name: 'Eat this!', url: 'https://www.eat-this.org/feed/' },
  { name: 'Emmi kocht einfach', url: 'https://emmikochteinfach.de/feed/' },
  { name: 'Küchengötter', url: 'https://www.kuechengoetter.de/rezepte.rss' },
  { name: 'essen & trinken', url: 'https://www.essen-und-trinken.de/feed/rss/' },
  { name: 'Kitchen Stories', url: 'https://www.kitchenstories.com/de/rss' },
  { name: 'Backen macht glücklich', url: 'https://www.backenmachtgluecklich.de/feed' },
  { name: 'Malteskitchen', url: 'https://www.malteskitchen.de/feed/' },
  { name: 'smitten kitchen', url: 'https://smittenkitchen.com/feed/' },
];

const host = (u: string) => { try { return new URL(u.replace(/#.*$/, '')).hostname.replace(/^www\./, ''); } catch { return u; } };

export function Discover() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [only, setOnly] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    try { setData(await get<Data>('/api/recipe-feeds')); } catch (e) { errorToast(e); } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const add = async (raw: string) => {
    const u = raw.trim();
    if (!u) return;
    setBusy(u);
    try {
      const r = await post<{ title: string; existing?: boolean }>('/api/recipe-feeds', { url: u });
      toast(rt(r.existing ? 'discover.already' : 'discover.added', { t: r.title }));
      setUrl('');
      await load();
    } catch (err) { errorToast(err); } finally { setBusy(null); }
  };
  const remove = async (f: Feed) => {
    try { await del(`/api/recipe-feeds/${f.id}`); } catch (e) { errorToast(e); return; }
    if (only === f.id) setOnly(null);
    await load();
  };
  const subscribed = new Set((data?.feeds ?? []).map((f) => host(f.url)));
  const suggestions = SUGGESTIONS.filter((s) => !subscribed.has(host(s.url)));
  const items = (data?.items ?? []).filter((i) => !only || i.feedId === only);
  return (
    <div class="page r-library">
      <header class="r-lib-head">
        <div class="r-lib-title"><IconButton icon="back" label={rt('common.back')} onClick={() => navigate('/recipes')} /><h1 class="grow">{rt('discover.title')}</h1>
          {data && data.feeds.length > 0 && <IconButton icon="history" label={rt('discover.reload')} onClick={() => void load()} />}
        </div>
      </header>
      <p class="hint">{rt('discover.hint')}</p>
      <form class="r-url-form" onSubmit={(e) => { e.preventDefault(); void add(url); }}>
        <label class="r-search r-url"><Glyph name="globe" size={18} /><input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellcheck={false} required value={url} placeholder={rt('discover.urlPh')} aria-label={rt('discover.urlPh')} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} /></label>
        <Button variant="primary" type="submit" disabled={!!busy}>{busy === url.trim() && busy ? rt('discover.searching') : rt('discover.add')}</Button>
      </form>
      {data && data.feeds.length > 0 && (
        <div class="r-tagbar" role="group" aria-label={rt('discover.feeds')}>
          {data.feeds.map((f) => (
            <span class={`r-tag r-feed${only === f.id ? ' is-on' : ''}${f.error ? ' is-broken' : ''}`} title={f.error ?? f.url}>
              <button type="button" class="r-feed-name" aria-pressed={only === f.id} onClick={() => setOnly(only === f.id ? null : f.id)}>
                {f.error && <span aria-hidden="true">⚠︎ </span>}{f.title || host(f.url)}
              </button>
              <button type="button" class="r-tag-x" aria-label={rt('discover.remove', { t: f.title || host(f.url) })} onClick={() => void remove(f)}><Glyph name="close" size={12} /></button>
            </span>
          ))}
        </div>
      )}
      {data?.feeds.some((f) => f.error) && <p class="hint">{rt('discover.broken')}</p>}
      {data && suggestions.length > 0 && data.feeds.length < 4 && (
        <section class="r-discover-suggest">
          <h2 class="r-sec-title">{rt('discover.suggest')}</h2>
          <div class="r-tagbar">
            {suggestions.map((s) => (
              <button type="button" class="r-tag" disabled={!!busy} onClick={() => void add(s.url)}>
                <Glyph name="plus" size={12} />{s.name}{busy === s.url ? ' …' : ''}
              </button>
            ))}
          </div>
        </section>
      )}
      {!data && loading ? <Spinner /> : !items.length ? (
        loading ? <Spinner /> : <p class="muted">{data?.feeds.length ? rt('discover.nothing') : rt('discover.empty')}</p>
      ) : (
        <ul class="r-grid">
          {items.map((i) => (
            <li><a class="r-card" href={`/recipes/import?url=${encodeURIComponent(i.link)}`} onClick={(e) => { e.preventDefault(); navigate(`/recipes/import?url=${encodeURIComponent(i.link)}`); }}>
              <span class="r-card-media"><RecipeImage src={i.image} title={i.title} /></span>
              <span class="r-card-body"><strong class="r-card-title">{i.title}</strong><span class="r-card-meta">{i.feed}{i.date ? ` · ${new Date(i.date).toLocaleDateString(lang(), { day: 'numeric', month: 'short' })}` : ''}</span></span>
            </a></li>
          ))}
        </ul>
      )}
    </div>
  );
}
