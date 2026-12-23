// Teilen und Ausgeben: Text, PDF, Drucken, Markdown, Kiepe-Datei, Personen und öffentlicher Link.
import { useEffect, useMemo, useState } from 'react';
import { Platform, Share } from 'react-native';
import * as Print from 'expo-print';
import { errorToast, getState, toast } from '@web/store';
import { getLocales } from 'expo-localization';
import { t } from '@web/i18n';
import { rt } from '@web/recipes/i18n';
import { getLibrary, loadLibrary, type Library, type Recipe } from '@web/recipes/data';
import { recipeToMarkdown, recipeToText } from '@shared/recipe/export';
import type { RecipeData } from '@shared/recipe/model';
import type { UnitSystem } from '@shared/recipe/units';
import { api, del, get, post } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { writeTemp } from '@/platform/files';
import { shareFile, shareLink } from '@/features/share';
import { Button, Check, Col, Line, Link, Sheet, Spinner, T, confirm, copyText } from '@/ui';
import { LinkBox } from './code';
import { PersonPicker } from './invite-people';
import { lang } from './recipe-parts';

export const slug = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'rezept';
const abs = (r: { image: string | null }) => (r.image?.startsWith('/') ? baseUrl() + r.image : r.image);
type Printable = RecipeData & { id?: string; image: string | null };
interface PdfOpts { servings?: number | null; system?: UnitSystem; bookTitle?: string; link?: string | null }

export async function makePdf(recipes: Printable[], o: PdfOpts = {}): Promise<Uint8Array> {
  const { recipePdfBytes } = await import('@web/recipes/pdf');
  const letter = o.system === 'us' || ['US', 'CA'].includes(getLocales()[0]?.regionCode ?? '');
  return recipePdfBytes(recipes.map((r) => { const pub = recipes.length === 1 ? o.link : null; return { ...r, link: pub || r.sourceUrl, linkPublic: !!pub }; }),
    { servings: recipes.length === 1 ? o.servings : null, system: o.system, lang: lang(), bookTitle: o.bookTitle, instance: getState().instance?.name || 'Kiepe', paper: letter ? 'letter' : 'a4' });
}
export async function sharePdf(recipes: Printable[], name: string, o?: PdfOpts) { toast(rt('share.pdfMaking')); await shareFile(`${name}.pdf`, await makePdf(recipes, o), 'application/pdf'); }
export async function printRecipe(r: Printable, o?: PdfOpts) {
  if (Platform.OS === 'web') return sharePdf([r], slug(r.title), o);
  toast(rt('share.pdfMaking'));
  const uri = writeTemp(`${slug(r.title)}.pdf`, await makePdf([r], o), 'application/pdf');
  await Print.printAsync({ uri }).catch((e) => { if (!/cancel|did not complete/i.test(String(e?.message))) throw e; });
}
const recipesJson = (recipes: Recipe[], folders: Library['folders']) => JSON.stringify({
  format: 'kiepe-recipes', version: 1, exportedAt: new Date().toISOString(),
  recipes: recipes.map(({ id, cookbookId: _c, createdBy: _b, image, hasOwnImage: _h, folderIds, ...r }: any) => ({ ...r, uid: id, imageUrl: abs({ image }), folders: folders.filter((f) => folderIds.includes(f.id) && !f.rule).map((f) => f.name) })),
}, null, 2);
/** Sammelexport aus der Bibliothek */
export async function exportRecipes(recipes: Recipe[], kind: 'pdf' | 'markdown' | 'json', lib: Library) {
  if (!recipes.length) return;
  const books = new Set(recipes.map((r) => r.cookbookId));
  const bookTitle = books.size === 1 ? lib.cookbooks.find((b) => b.id === [...books][0])?.name : undefined;
  const base = slug(recipes.length === 1 ? recipes[0].title : bookTitle ?? rt('lib.title'));
  if (kind === 'pdf') await sharePdf(recipes, base, { bookTitle });
  else if (kind === 'markdown') await shareFile(`${base}.md`, recipes.map((r) => recipeToMarkdown(r, { lang: lang(), image: abs(r) })).join('\n\n---\n\n'), 'text/markdown');
  else await shareFile(`${base}.kiepe.json`, recipesJson(recipes, lib.folders), 'application/json');
}

export function ShareSheet({ r, factor, servings, system, canEdit, shareUrl, onChanged, onClose }: { r: Recipe; factor: number; servings: number | null; system: UnitSystem; canEdit: boolean; shareUrl: string | null; onChanged: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState('');
  const [url, setUrl] = useState(shareUrl);
  const [kiepeUrl, setKiepeUrl] = useState('');
  const opts = { servings: r.servings ? servings : undefined, system, lang: lang(), link: url };
  const text = useMemo(() => recipeToText(r, opts), [r, servings, system, url]);
  useEffect(() => { void get<{ url: string }>(`/api/recipes/${r.id}/link`).then((x) => setKiepeUrl(x.url)).catch(() => undefined); }, [r.id]);
  const run = (key: string, fn: () => Promise<unknown>) => async () => { if (busy) return; setBusy(key); try { await fn(); } catch (e) { errorToast(e); } finally { setBusy(''); } };
  const pdf = { servings: r.servings ? servings : null, system, link: url };
  const end = (k: string) => (busy === k ? <Spinner /> : undefined);
  return (
    <Sheet open onClose={onClose} title={rt('share.title')}>
      {factor !== 1 && <T size="sm" tone="ink2">{rt('share.scaledNote', { n: servings ?? `${Math.round(factor * 100) / 100}×` })}</T>}
      <Col>
        <Line lead="link" title={rt('share.kiepeLink')} sub={rt('share.kiepeLinkHint')} lines={2} disabled={!kiepeUrl} onPress={() => void shareLink(kiepeUrl, r.title, r.title)} />
        <Line lead="copy" title={rt('share.text')} sub={rt('share.textHint')} lines={2} onPress={run('text', async () => { if (Platform.OS === 'web') toast((await copyText(text)) ? rt('share.copied') : rt('share.copyFailed')); else await Share.share({ message: text, title: r.title }); })} />
        <Line lead="file" title={rt('share.pdf')} sub={rt('share.pdfHint')} lines={2} end={end('pdf')} onPress={run('pdf', () => sharePdf([r], slug(r.title), pdf))} />
        <Line lead="printer" title={rt('share.print')} end={end('print')} onPress={run('print', () => printRecipe(r, pdf))} />
        <Line lead="download" title="Markdown" sub={rt('share.mdHint')} lines={2} onPress={run('md', async () => { toast((await copyText(recipeToMarkdown(r, { ...opts, image: abs(r) }))) ? rt('share.mdCopied') : rt('share.copyFailed')); })} />
        <Line lead="book" title={rt('share.file')} sub={rt('share.fileHint')} lines={2} last onPress={run('file', () => shareFile(`${slug(r.title)}.kiepe.json`, recipesJson([r], []), 'application/json'))} />
      </Col>
      <PeopleShare r={r} />
      <Col gap={12}>
        <Col gap={2}><T w={500}>{rt('share.public')}</T><T size="sm" tone="ink2">{rt(url ? 'share.publicOn' : 'share.publicHint')}</T></Col>
        {url ? <><LinkBox qr url={url} title={r.title} />{canEdit && <Link tone="danger" onPress={async () => { if (await confirm(rt('share.revokeConfirm'), { danger: true, ok: rt('share.revoke') })) await run('link', async () => { await del(`/api/recipes/${r.id}/share`); setUrl(null); onChanged(); })(); }}>{rt('share.revoke')}</Link>}</>
          : canEdit ? <Button icon="link" busy={busy === 'link'} style={{ alignSelf: 'flex-start' }} onPress={run('link', async () => { setUrl((await post<{ url: string }>(`/api/recipes/${r.id}/share`, {})).url); onChanged(); })}>{rt('share.makeLink')}</Button> : <T size="sm" tone="ink3">{rt('share.viewerNoLink')}</T>}
      </Col>
    </Sheet>
  );
}
/** Mit bestimmten Personen teilen: Das Rezept liegt live zusätzlich in gemeinsamen Kochbüchern, keine Kopie. */
function PeopleShare({ r }: { r: Recipe }) {
  const books = (getLibrary()?.cookbooks ?? []).filter((b) => b.id !== r.cookbookId && b.role !== 'viewer');
  const [sel, setSel] = useState(new Set<string>(r.sharedIn ?? []));
  const [busy, setBusy] = useState(false);
  const toggle = async (id: string) => {
    const next = new Set(sel);
    if (!next.delete(id)) next.add(id);
    setSel(next);
    try { await api('PUT', `/api/recipes/${r.id}/shares`, { cookbookIds: [...next] }); void loadLibrary(true); } catch (e) { setSel(sel); errorToast(e); }
  };
  return (
    <Col gap={12}>
      <Col gap={2}><T w={500}>{rt('people.title')}</T><T size="sm" tone="ink2">{rt('people.hint')}</T></Col>
      {books.length > 0 && <Col>{books.map((b) => <Check key={b.id} checked={sel.has(b.id)} onChange={() => void toggle(b.id)} label={b.name}><T>{b.name}</T>{b.memberCount > 1 && <T size="sm" tone="ink2">{rt('people.members', { n: b.memberCount })}</T>}</Check>)}</Col>}
      <Col gap={2}><T w={500}>{t('share.withPerson')}</T><T size="sm" tone="ink2">{t('share.withPersonHint')}</T></Col>
      <PersonPicker busy={busy} onPick={async (p) => {
        setBusy(true);
        try {
          const res = await post<{ cookbookId: string; cookbookName: string; invited: boolean; name: string | null }>(`/api/recipes/${r.id}/share-person`, p);
          setSel(new Set([...sel, res.cookbookId]));
          toast(t(res.invited ? 'share.withPersonInvited' : 'share.withPersonDone', { b: res.cookbookName, n: res.name ?? p.email ?? '' }));
          void loadLibrary(true);
        } catch (e) { errorToast(e); } finally { setBusy(false); }
      }} />
    </Col>
  );
}
