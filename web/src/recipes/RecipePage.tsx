// Rezeptseite: Skalieren (Portionen, Faktor, nach Zutat), Einheiten umrechnen, Zutaten abhaken, Schritte mit Timern.
import { scrollToTop } from '../lib/viewport';
import { ExtLinkButtons } from '../views/Extensions';
import { useIngredientImage, IngImg } from '../lib/ingimg';
import { sessionGet, sessionRemove, sessionSet } from '../lib/storage';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Segmented, Sheet, Spinner, confirmDialog } from '../ui';
import { navigate } from '../router';
import { del, get, patch, post } from '../api';
import { errorToast, refreshList, toast, useStore } from '../store';
import { rt } from './i18n';
import { getLibrary, loadLibrary, patchLocal, rememberViewed, removeLocal, usePrefs, useLibrary, type Recipe, type RecipeDetail } from './data';
import { RecipeImage, Section, Stars, StepText, Stepper, lang, mins } from './parts';
import { formatIngredient, isStaple, parseIngredient, type Ingredient } from '../../../shared/recipe/ingredient';
import { structureSteps } from '../../../shared/recipe/steps';
import { hostName, NUTRITION_KEYS, totalTime } from '../../../shared/recipe/model';
import { nutritionLabels } from '../../../shared/recipe/export';
import { safeHttpUrl } from '../../../shared/safe-url';
import type { UnitSystem } from '../../../shared/recipe/units';
import { ShareSheet, downloadBlob, makePdf, printRecipe, slug } from './share';
import { relTime } from '../ui';
import { usePantry, needsBuying } from './pantry';
import { LinkedText } from './parts';
import { aiAvailable, uploadExtraPhoto } from './data';
import { setEditorDraft } from './Editor';
import { useStore as useAppStore } from '../store';

export interface ViewState { servings: number; factor: number; system: UnitSystem }

/** Faktor aus Portionen bzw. freiem Faktor (Rezepte ohne Portionsangabe). */
export function useScale(r: { servings: number | null; id?: string } | null) {
  const [prefs, setPrefs] = usePrefs();
  const [servings, setServings] = useState<number>(r?.servings ?? 1);
  const [free, setFree] = useState(1);
  useEffect(() => { setServings(r?.servings ?? 1); setFree(1); }, [r?.id, r?.servings]);
  const factor = r?.servings ? servings / r.servings : free;
  return {
    servings, factor, system: prefs.units, setSystem: (u: UnitSystem) => setPrefs({ units: u }),
    setServings, setFactor: (f: number) => { if (r?.servings) setServings(Math.max(1, Math.round(r.servings * f * 100) / 100)); else setFree(f); },
  };
}

export function RecipePage({ id }: { id: string }) {
  const lib = useLibrary();
  const cached = lib?.recipes.find((r) => r.id === id) ?? null;
  const [detail, setDetail] = useState<RecipeDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const r: Recipe | null = detail?.recipe ?? cached;
  const load = () => get<RecipeDetail>(`/api/recipes/${id}`).then((d) => { setDetail(d); patchLocal(id, d.recipe); }).catch((e) => { if (!cached) setFailed(true); if (e?.status === 404) setFailed(true); });
  useEffect(() => {
    // Kiepe-Link (?k=…): öffnen, wenn schon da, sonst ins eigene Kochbuch übernehmen
    const k = new URLSearchParams(location.search).get('k');
    if (k) {
      void post<{ id: string; imported: boolean; existing?: boolean; cookbook?: string }>(`/api/recipes/${id}/open-link`, { k }).then(async (res) => {
        if (res.imported) { await loadLibrary(true).catch(() => undefined); toast(rt('share.kiepeLinkImported', { book: res.cookbook ?? '' })); }
        else if (res.existing) toast(rt('share.kiepeLinkExisting'));
        if (res.id !== id) navigate(`/recipes/${res.id}`, true);
        else { history.replaceState(null, '', `/recipes/${id}`); void load(); }
      }).catch((e) => { setFailed(true); errorToast(e); });
      return;
    }
    void load(); rememberViewed(id); scrollToTop();
  }, [id]);
  if (!r) return <div class="page">{failed ? <div class="r-none"><p>{rt('recipe.notFound')}</p><a href="/recipes">{rt('recipe.backToLib')}</a></div> : <Spinner />}</div>;
  return <RecipeView r={r} detail={detail} reload={load} />;
}

function RecipeView({ r, detail, reload }: { r: Recipe; detail: RecipeDetail | null; reload: () => void }) {
  const sc = useScale(r);
  const lib = getLibrary();
  const role = detail?.role ?? lib?.cookbooks.find((b) => b.id === r.cookbookId)?.role ?? 'viewer';
  const canEdit = role !== 'viewer';
  const ings = useMemo(() => r.ingredients.map(parseIngredient), [r.ingredients]);
  const steps = useMemo(() => structureSteps(r.steps), [r.steps]);
  const [checked, setChecked] = useState<Set<number>>(() => new Set(safeParseArr(sessionGet(`kiepe.mise.${r.id}`))));
  const [sheet, setSheet] = useState<'list' | 'plan' | 'share' | 'more' | 'cooked' | 'scale' | 'move' | 'folders' | null>(null);
  const [scaleIng, setScaleIng] = useState<number | null>(null);
  const inPantry = usePantry();
  const pantryCount = ings.filter((g) => inPantry(g)).length;
  const [ai, setAi] = useState(false);
  useEffect(() => { void aiAvailable().then(setAi); }, []);
  const photos = detail?.photos ?? [];
  const me = useAppStore((s) => s.me);
  const addPhoto = (step?: number) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*'; input.multiple = !step;
    input.onchange = async () => { for (const f of [...(input.files ?? [])]) await uploadExtraPhoto(r.id, f, step).catch(errorToast); reload(); };
    input.click();
  };
  const toggle = (i: number) => { const s = new Set(checked); s.has(i) ? s.delete(i) : s.add(i); setChecked(s); sessionSet(`kiepe.mise.${r.id}`, JSON.stringify([...s])); };
  const book = lib?.cookbooks.find((b) => b.id === r.cookbookId);
  const folders = lib?.folders.filter((f) => r.folderIds.includes(f.id)) ?? [];
  const setField = async (p: Partial<Recipe>) => { patchLocal(r.id, p); try { await patch(`/api/recipes/${r.id}`, p); reload(); } catch (e) { errorToast(e); } };
  const nut = NUTRITION_KEYS.filter((k) => r.nutrition[k]);
  const nl = nutritionLabels(lang());
  const src = safeHttpUrl(r.sourceUrl);

  const tTotal = totalTime(r);
  const prepared = [r.prepMin ? `${rt('time.prep')} ${mins(r.prepMin)}` : '', r.cookMin ? `${rt('time.cook')} ${mins(r.cookMin)}` : '', !r.prepMin && !r.cookMin && tTotal ? `${rt('time.total')} ${mins(tTotal)}` : ''].filter(Boolean);
  const hasIngs = ings.some((i) => !i.section);
  const missing = ings.filter((g) => needsBuying(g, inPantry)).length;
  const dockFacts = [r.servings ? `${rt('recipe.forN')} ${sc.servings}` : r.yieldText, tTotal ? mins(tTotal) : ''].filter(Boolean).join(' · ');

  return (
    <article class="page r-page r-room r-room-book">
      <nav class="r-page-nav">
        <IconButton icon="back" label={rt('recipe.backToLib')} onClick={() => (history.length > 1 ? history.back() : navigate('/recipes'))} />
        <span class="grow" />
        <IconButton icon="heart" label={r.favorite ? rt('recipe.unfav') : rt('recipe.fav')} active={r.favorite} class="r-fav-btn" onClick={() => setField({ favorite: !r.favorite })} />
        <IconButton icon="calendar" label={rt('recipe.plan')} onClick={() => setSheet('plan')} />
        <IconButton icon="share" label={rt('share.title')} onClick={() => setSheet('share')} />
        <IconButton icon="more" label={rt('common.more')} onClick={() => setSheet('more')} />
      </nav>

      <header class="r-hero">
        <div class="r-hero-media" data-vt="img"><RecipeImage src={r.image} title={r.title} recipe={r} eager /></div>
        <div class="r-hero-text">
          {r.tags.length > 0 && <p class="r-kicker">{r.tags.slice(0, 2).map((t, i) => <>{i > 0 && ' · '}<a href={`/recipes?q=${encodeURIComponent(`tag:${t}`)}`}>{t}</a></>)}</p>}
          <h1 class="r-title" data-vt="title">{r.title}</h1>
          {r.description && <p class="r-desc">{r.description}</p>}
          {(prepared.length > 0 || r.servings || r.yieldText) && (
            <p class="r-meta-line">
              {prepared.map((p, i) => <>{i > 0 && ' · '}<span>{p}</span></>)}
              {r.servings ? <>{prepared.length > 0 && ' · '}<span>{rt('recipe.forN')} <button type="button" class="r-serv" aria-label={`${rt('recipe.servings')}: ${sc.servings}. ${rt('recipe.adjust')}`} onClick={() => setSheet('scale')}>{sc.servings}</button></span></>
                : <>{prepared.length > 0 && ' · '}{r.yieldText ? <span>{r.yieldText} · </span> : null}<button type="button" class="r-serv r-serv-text" onClick={() => setSheet('scale')}>{rt('recipe.adjust')}</button></>}
            </p>
          )}
        </div>
      </header>

      <div class="r-body">
        <Section id="zutaten" title={rt('recipe.ingredients')}>
          {hasIngs && <button type="button" class="link r-tolist-link" onClick={() => setSheet('list')}>{missing > 0 ? rt('recipe.missingToList', { n: missing }) : rt('recipe.allToList')}</button>}
          {pantryCount > 0 && <p class="r-pantry-sum">{rt('pantry.sum', { n: pantryCount, total: ings.filter((g) => !g.section).length })}</p>}
          <IngredientList ings={ings} factor={sc.factor} system={sc.system} checked={checked} onToggle={toggle} onScaleBy={(i) => setScaleIng(i)} inPantry={inPantry} />
          {checked.size > 0 && <button type="button" class="link r-reset" onClick={() => { setChecked(new Set()); sessionRemove(`kiepe.mise.${r.id}`); }}>{rt('recipe.uncheckAll')}</button>}
        </Section>

        <Section id="zubereitung" title={rt('recipe.steps')}>
          {steps.length ? (
            <ol class="r-steps">
              {steps.map((s, i) => (
                <>
                  {s.section && s.section !== steps[i - 1]?.section && <li class="r-step-sec" aria-hidden="true"><h3>{s.section}</h3></li>}
                  <li class="r-step">
                    <span class="r-step-n" aria-hidden="true">{s.number}</span>
                    <div>
                      <p><StepText text={s.text} ingredients={ings} factor={sc.factor} system={sc.system} timerLabel={r.title} recipeId={r.id} step={s.number} />{canEdit && <button type="button" class="link r-step-add" onClick={() => addPhoto(s.number)} aria-label={rt('photos.addStep', { n: s.number })}><Glyph name="camera" size={16} /></button>}</p>
                      {photos.some((p) => p.step === s.number) && <div class="r-step-photos">{photos.filter((p) => p.step === s.number).map((p) => <img src={p.url} alt={rt('photos.stepAlt', { n: s.number })} loading="lazy" />)}</div>}
                    </div>
                  </li>
                </>
              ))}
            </ol>
          ) : <p class="muted">{rt('recipe.noSteps')}</p>}
        </Section>

        <div class="r-extra">
          {(r.rating > 0 || canEdit || r.cookedCount > 0) && (
            <div class="r-rating-line">
              <span>{rt('recipe.ratingLabel')}</span>
              <Stars value={r.rating} onChange={canEdit ? (v) => setField({ rating: v }) : undefined} />
              {r.cookedCount > 0 && <span>{rt('recipe.cookedTimes', { n: r.cookedCount })}{r.lastCookedAt ? ` · ${relTime(r.lastCookedAt, lang())}` : ''}</span>}
            </div>
          )}
          {(photos.some((p) => !p.step) || canEdit) && (
            <Section title={rt('photos.gallery')} aside={canEdit && photos.length < 40 ? <button type="button" class="link r-photo-add" onClick={() => addPhoto()}>{rt('photos.add')}</button> : undefined}>
              {photos.some((p) => !p.step) && (
                <div class="r-gallery">
                  {photos.filter((p) => !p.step).map((p) => <span class="r-gal-item"><a href={p.url} target="_blank" rel="noopener"><img src={p.url} alt="" loading="lazy" /></a>{canEdit && <IconButton icon="close" label={rt('common.remove')} onClick={async () => { await del(`/api/recipe-photos/${p.id}`).catch(errorToast); reload(); }} />}</span>)}
                </div>
              )}
            </Section>
          )}
          {r.notes && <Section title={rt('recipe.notes')}><div class="r-notes">{r.notes.split(/\n{2,}/).map((p) => <p>{linkify(p)}</p>)}</div></Section>}
          {nut.length === 0 && ai && canEdit && (
            <p><Button icon="sparkles" onClick={async () => { const res = await post<{ nutrition: Recipe['nutrition'] }>(`/api/recipes/${r.id}/nutrition`, {}).catch(errorToast); if (res) { patchLocal(r.id, { nutrition: res.nutrition }); reload(); toast(rt('ai.nutritionDone')); } }}>{rt('ai.nutrition')}</Button></p>
          )}
          {nut.length > 0 && (
            <Section title={rt('recipe.nutrition')}>
              <dl class="r-nutri">{nut.map((k) => <div><dt>{nl[k]}</dt><dd>{r.nutrition[k]}</dd></div>)}</dl>
              <p class="hint">{rt('recipe.perServing')}</p>
            </Section>
          )}
          {(detail?.cooks.length ?? 0) > 0 && (
            <Section title={rt('recipe.history')}>
              <ul class="r-cooks">
                {detail!.cooks.map((k) => (
                  <li><time>{new Date(k.at).toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' })}</time><span>{k.note || (k.by ? rt('recipe.cookedBy', { n: k.by }) : '')}</span>
                    {canEdit && <IconButton icon="close" label={rt('common.remove')} onClick={async () => { await del(`/api/recipes/${r.id}/cooked/${k.id}`).catch(errorToast); reload(); }} />}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Comments recipeId={r.id} comments={detail?.comments ?? []} meId={me?.id} isOwner={role === 'owner'} onChange={reload} />
          {(book && (lib?.cookbooks.length ?? 0) > 1) || folders.length > 0 ? (
            <p class="r-source">{book && (lib?.cookbooks.length ?? 0) > 1 ? `${rt('recipe.where')} ${book.name}` : ''}{book && (lib?.cookbooks.length ?? 0) > 1 && folders.length > 0 ? ' · ' : ''}{folders.map((f, i) => <>{i > 0 && ', '}<a href="/recipes">{f.name}</a></>)}</p>
          ) : null}
          {src && <p class="r-source">{rt('recipe.source')}: <a href={src} target="_blank" rel="noopener noreferrer">{r.sourceName || hostName(src)}</a>{r.author ? ` · ${r.author}` : ''}</p>}
          {!src && r.sourceName && <p class="r-source">{rt('recipe.source')}: {r.sourceName}</p>}
        </div>
        <p class="r-cooked-cta"><button type="button" class="link" onClick={() => setSheet('cooked')}>{rt('cooked.mark')}</button></p>
      </div>

      <footer class="r-dock">
        <div class="r-dock-in">
          <span class="r-dock-facts">{dockFacts}</span>
          <Button variant="primary" class="r-cook-btn" disabled={!steps.length && !ings.length} onClick={() => navigate(`/recipes/${r.id}/cook${sc.factor !== 1 ? `?f=${sc.factor}` : ''}`)}>{rt('cook.start')}</Button>
        </div>
      </footer>

      {sheet === 'list' && <ToListSheet r={r} ings={ings} servings={sc.servings} factor={sc.factor} inPantry={inPantry} onClose={() => setSheet(null)} />}
      {sheet === 'plan' && <PlanSheet r={r} servings={r.servings ? sc.servings : 2} onClose={() => setSheet(null)} />}
      {sheet === 'share' && <ShareSheet r={r} factor={sc.factor} servings={r.servings ? sc.servings : null} system={sc.system} canEdit={canEdit} shareUrl={detail?.shareUrl ?? null} onChanged={reload} onClose={() => setSheet(null)} />}
      {sheet === 'cooked' && <CookedSheet r={r} servings={r.servings ? sc.servings : null} onClose={() => setSheet(null)} onDone={reload} />}
      {sheet === 'scale' && <ScaleSheet r={r} sc={sc} onClose={() => setSheet(null)} />}
      {sheet === 'move' && <MoveSheet r={r} onClose={() => setSheet(null)} onDone={reload} />}
      {sheet === 'folders' && <FoldersSheet r={r} onClose={() => setSheet(null)} onDone={reload} />}
      {scaleIng !== null && <ScaleByIngredient ing={ings[scaleIng]} factor={sc.factor} system={sc.system} onApply={(f) => { sc.setFactor(f); setScaleIng(null); }} onClose={() => setScaleIng(null)} />}
      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title={r.title}>
        <ul class="more-list" onClick={(e) => { if ((e.target as HTMLElement).closest('button,a')) setSheet((s) => (s === 'more' ? null : s)); }}>
          {canEdit && <li><a href={`/recipes/${r.id}/edit`}><Glyph name="edit" />{rt('common.edit')}</a></li>}
          <li><button type="button" onClick={() => setTimeout(() => setSheet('plan'))}><Glyph name="calendar" />{rt('recipe.plan')}</button></li>
          <li><button type="button" onClick={async () => { try { downloadBlob(`${slug(r.title)}.pdf`, await makePdf([r], { servings: r.servings ? sc.servings : null, system: sc.system, link: detail?.shareUrl ?? null })); } catch (e) { errorToast(e); } }}><Glyph name="download" />{rt('recipe.pdf')}</button></li>
          {canEdit && <li><button type="button" onClick={() => setTimeout(() => setSheet('folders'))}><Glyph name="folder" />{rt('folder.choose')}</button></li>}
          <li><button type="button" onClick={async () => { const res = await post<{ id: string }>(`/api/recipes/${r.id}/duplicate`, {}).catch(errorToast); if (res) { await loadLibrary(true); navigate(`/recipes/${res.id}/edit`); } }}><Glyph name="copy" />{rt('recipe.duplicate')}</button></li>
          {canEdit && (lib?.cookbooks.length ?? 0) > 1 && <li><button type="button" onClick={() => setTimeout(() => setSheet('move'))}><Glyph name="move" />{rt('recipe.move')}</button></li>}
          <ExtLinkButtons place="recipe" vars={{ 'recipe.id': r.id, 'recipe.title': r.title }} asList />
          <li><button type="button" onClick={() => void printRecipe(r, { servings: r.servings ? sc.servings : null, system: sc.system, link: detail?.shareUrl ?? null })}><Glyph name="printer" />{rt('share.print')}</button></li>
          {ai && <li><button type="button" onClick={async () => { toast(rt('ai.translating')); const res = await post<{ recipe: any }>(`/api/recipes/${r.id}/translate`, { lang: lang() === 'de' && /\b(the|and|cup|tbsp|minutes)\b/i.test(r.steps.join(' ')) ? 'de' : lang() === 'de' ? 'en' : 'de' }).catch(errorToast); if (res) { setEditorDraft({ data: { ...res.recipe, title: res.recipe.title }, image: r.image }); navigate('/recipes/new'); } }}><Glyph name="globe" />{rt('ai.translate')}</button></li>}
          {ai && canEdit && nut.length > 0 && <li><button type="button" onClick={async () => { const res = await post<{ nutrition: Recipe['nutrition'] }>(`/api/recipes/${r.id}/nutrition`, {}).catch(errorToast); if (res) { reload(); toast(rt('ai.nutritionDone')); } }}><Glyph name="sparkles" />{rt('ai.nutritionAgain')}</button></li>}
          {canEdit && <li><button type="button" class="danger" onClick={async () => {
            if (!confirmDialog(rt('recipe.deleteConfirm', { t: r.title }))) return;
            await del(`/api/recipes/${r.id}`).catch(errorToast);
            removeLocal(r.id);
            navigate('/recipes', true);
          }}><Glyph name="trash" />{rt('common.delete')}</button></li>}
        </ul>
      </Sheet>
    </article>
  );
}

function linkify(p: string) {
  const parts = p.split(/(https?:\/\/[^\s)]+)/g);
  return parts.map((x) => (/^https?:\/\//.test(x) && safeHttpUrl(x) ? <a href={x} target="_blank" rel="noopener noreferrer">{hostName(x)}</a> : x.split('\n').flatMap((l, i) => (i ? [<br />, l] : [l]))));
}

export function ScaleControls({ r, sc, onOpen }: { r: { servings: number | null }; sc: ReturnType<typeof useScale>; onOpen: () => void }) {
  return (
    <div class="r-scale">
      {r.servings ? <Stepper value={sc.servings} onChange={sc.setServings} label={rt('recipe.servings')} /> : (
        <span class="r-factor" role="group" aria-label={rt('scale.factor')}>
          {[0.5, 1, 2, 3].map((f) => <button type="button" class={Math.abs(sc.factor - f) < 1e-9 ? 'is-on' : ''} onClick={() => sc.setFactor(f)}>{f === 0.5 ? '½' : f}×</button>)}
        </span>
      )}
      {r.servings ? <span class="r-scale-label">{rt('recipe.servingsShort')}</span> : null}
      <IconButton icon="scale" label={rt('scale.more')} onClick={onOpen} />
    </div>
  );
}

export function IngredientList({ ings, factor, system, checked, onToggle, onScaleBy, compact, inPantry }: { ings: Ingredient[]; factor: number; system: UnitSystem; checked?: Set<number>; onToggle?: (i: number) => void; onScaleBy?: (i: number) => void; compact?: boolean; inPantry?: (g: Ingredient) => boolean }) {
  const img = useIngredientImage();
  return (
    <ul class={`r-ings ${compact ? 'is-compact' : ''}`}>
      {ings.map((ing, i) => {
        if (ing.section) return <li class="r-ing-sec"><h3>{ing.section}</h3></li>;
        const f = formatIngredient(ing, { factor, system, lang: lang() });
        const done = checked?.has(i);
        return (
          <li class={`r-ing ${done ? 'is-done' : ''}`}>
            <IngImg src={img(ing.name)} size={40} />
            {f.quantity && onScaleBy ? <button type="button" class="r-ing-q" title={rt('scale.byIngredient')} onClick={() => onScaleBy(i)}>{f.quantity}</button> : <span class="r-ing-q">{f.quantity}</span>}
            <button type="button" class="r-ing-name" aria-pressed={!!done} onClick={() => onToggle?.(i)} disabled={!onToggle}>
              <span><LinkedText text={f.name} /></span>{inPantry?.(ing) && <span class="r-pantry"> · {rt('pantry.have')}</span>}{f.note && <em>{f.note}</em>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ScaleSheet({ r, sc, onClose }: { r: Recipe; sc: ReturnType<typeof useScale>; onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title={rt('scale.title')}>
      <div class="form">
        {r.servings ? <Field label={rt('recipe.servings')}><Stepper value={sc.servings} onChange={sc.setServings} label={rt('recipe.servings')} /></Field> : null}
        <Field label={rt('scale.factor')}>
          <div class="r-factor">{[0.25, 0.5, 1, 1.5, 2, 3, 4].map((f) => <button type="button" class={Math.abs(sc.factor - f) < 1e-6 ? 'is-on' : ''} onClick={() => sc.setFactor(f)}>{f === 0.25 ? '¼' : f === 0.5 ? '½' : f === 1.5 ? '1½' : f}×</button>)}</div>
        </Field>
        <Field label={rt('units.title')} hint={rt('units.hint')}>
          <Segmented label={rt('units.title')} value={sc.system} onChange={sc.setSystem} options={[{ value: 'original', label: rt('units.original') }, { value: 'metric', label: rt('units.metric') }, { value: 'us', label: rt('units.us') }]} />
        </Field>
        <p class="hint">{rt('scale.tip')}</p>
      </div>
    </Sheet>
  );
}

function ScaleByIngredient({ ing, factor, system, onApply, onClose }: { ing: Ingredient; factor: number; system: UnitSystem; onApply: (f: number) => void; onClose: () => void }) {
  const f = formatIngredient(ing, { factor, system: 'original', lang: lang() });
  const shownNow = f.measure?.amount ?? (ing.amount ?? 1) * factor;
  const [v, setV] = useState(String(Math.round(shownNow * 100) / 100).replace('.', lang() === 'de' ? ',' : '.'));
  const unitText = f.quantity.replace(/^[\d½¼¾⅓⅔⅛.,–\s-]+/, '');
  const apply = () => {
    const n = parseFloat(v.replace(',', '.'));
    if (!(n > 0) || !ing.amount) return;
    const base = (f.measure?.amount ?? ing.amount * factor) / factor;
    onApply(n / base);
  };
  void system;
  return (
    <Sheet open onClose={onClose} title={rt('scale.byIngredient')}>
      <form class="form" onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <p>{rt('scale.byIngredientHint', { name: ing.name })}</p>
        <div class="r-scale-by">
          <input class="input" inputMode="decimal" value={v} autoFocus onInput={(e) => setV((e.target as HTMLInputElement).value)} aria-label={ing.name} />
          <span>{unitText} {ing.name}</span>
        </div>
        <div class="sheet-actions"><Button variant="primary" type="submit">{rt('scale.apply')}</Button></div>
      </form>
    </Sheet>
  );
}

function ToListSheet({ r, ings, servings, factor, onClose, inPantry }: { r: Recipe; ings: Ingredient[]; servings: number; factor: number; onClose: () => void; inPantry: (g: Ingredient) => boolean }) {
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'shopping' && l.role !== 'viewer'));
  const me = useStore((s) => s.me);
  const [target, setTarget] = useState(() => (me?.default_list_id && lists.some((l) => l.id === me.default_list_id) ? me.default_list_id : lists[0]?.id ?? ''));
  const [sel, setSel] = useState<Set<number>>(() => new Set(ings.map((g, i) => (needsBuying(g, inPantry) ? i : -1)).filter((i) => i >= 0)));
  const [busy, setBusy] = useState(false);
  const items = ings.map((g, i) => ({ g, i })).filter((x) => !x.g.section);
  return (
    <Sheet open onClose={onClose} title={rt('recipe.toList')}>
      {!lists.length ? <p>{rt('toList.noLists')}</p> : (
        <div class="form">
          <Field label={rt('toList.target')}><select class="input" value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>{lists.map((l) => <option value={l.id}>{l.name}</option>)}</select></Field>
          <div class="row-actions">
            <button type="button" class="link" onClick={() => setSel(new Set(items.map((x) => x.i)))}>{rt('lib.selectAll')}</button>
            <button type="button" class="link" onClick={() => setSel(new Set())}>{rt('lib.selectNone')}</button>
          </div>
          <ul class="r-tolist">
            {items.map(({ g, i }) => {
              const f = formatIngredient(g, { factor, lang: lang() });
              return (
                <li><label><input type="checkbox" checked={sel.has(i)} onChange={() => { const s = new Set(sel); s.has(i) ? s.delete(i) : s.add(i); setSel(s); }} />
                  <span><strong>{f.quantity}</strong> {f.name.replace(/\[\[|\]\]/g, '')}</span>{inPantry(g) ? <em class="muted">{rt('pantry.have')}</em> : isStaple(g) && <em class="muted">{rt('toList.staple')}</em>}</label></li>
              );
            })}
          </ul>
          <div class="sheet-actions">
            <Button variant="primary" disabled={!sel.size || busy || !target} onClick={async () => {
              setBusy(true);
              try {
                const res = await post<{ added: number }>(`/api/recipes/${r.id}/to-list`, { listId: target, servings: r.servings ? servings : null, only: [...sel] });
                toast(rt('toList.done', { n: res.added, list: lists.find((l) => l.id === target)?.name ?? '' }));
                void refreshList(target);
                onClose();
              } catch (e) { errorToast(e); } finally { setBusy(false); }
            }}>{rt('toList.add', { n: sel.size })}</Button>
          </div>
          {factor !== 1 && <p class="hint">{rt('toList.scaled', { f: Math.round(factor * 100) / 100 })}</p>}
        </div>
      )}
    </Sheet>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function PlanSheet({ r, servings, onClose }: { r: Recipe; servings: number; onClose: () => void }) {
  const days = Array.from({ length: 10 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
  const [day, setDay] = useState(iso(days[0]));
  const [slot, setSlot] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack'>('dinner');
  const [n, setN] = useState(servings);
  return (
    <Sheet open onClose={onClose} title={rt('recipe.plan')}>
      <div class="form">
        <div class="r-days" role="radiogroup" aria-label={rt('plan.day')}>
          {days.map((d, i) => (
            <button type="button" role="radio" aria-checked={iso(d) === day} class={iso(d) === day ? 'is-on' : ''} onClick={() => setDay(iso(d))}>
              <small>{i === 0 ? rt('plan.today') : i === 1 ? rt('plan.tomorrow') : d.toLocaleDateString(lang(), { weekday: 'short' })}</small><strong>{d.getDate()}</strong>
            </button>
          ))}
          <input class="input" type="date" value={day} aria-label={rt('plan.otherDay')} onInput={(e) => setDay((e.target as HTMLInputElement).value)} />
        </div>
        <Segmented label={rt('plan.slot')} value={slot} onChange={setSlot} options={(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((s) => ({ value: s, label: rt(`slot.${s}`) }))} />
        <Field label={rt('recipe.servings')}><Stepper value={n} onChange={setN} label={rt('recipe.servings')} /></Field>
        <div class="sheet-actions"><Button variant="primary" onClick={async () => { await post('/api/mealplan', { day, slot, recipeId: r.id, servings: n }).then(() => { toast(rt('plan.added')); onClose(); }).catch(errorToast); }}>{rt('recipe.plan')}</Button></div>
      </div>
    </Sheet>
  );
}

export function CookedSheet({ r, servings, onClose, onDone }: { r: Recipe; servings: number | null; onClose: () => void; onDone?: () => void }) {
  const [note, setNote] = useState('');
  const [rating, setRating] = useState(r.rating);
  return (
    <Sheet open onClose={onClose} title={rt('cooked.title')}>
      <form class="form" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await post(`/api/recipes/${r.id}/cooked`, { servings, note: note.trim(), rating: rating || undefined });
          patchLocal(r.id, { cookedCount: r.cookedCount + 1, lastCookedAt: Date.now(), rating: rating || r.rating });
          toast(rt('cooked.saved'));
          onDone?.();
          onClose();
        } catch (err) { errorToast(err); }
      }}>
        <Field label={rt('rating.title')}><Stars value={rating} onChange={setRating} size={28} /></Field>
        <Field label={rt('cooked.note')} hint={rt('cooked.noteHint')}><textarea class="input" rows={3} maxLength={1000} value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} /></Field>
        <div class="sheet-actions"><Button variant="primary" type="submit">{rt('cooked.save')}</Button></div>
      </form>
    </Sheet>
  );
}

function MoveSheet({ r, onClose, onDone }: { r: Recipe; onClose: () => void; onDone: () => void }) {
  const books = (getLibrary()?.cookbooks ?? []).filter((b) => b.role !== 'viewer' && b.id !== r.cookbookId);
  return (
    <Sheet open onClose={onClose} title={rt('recipe.move')}>
      <ul class="plain-list r-pick">
        {books.map((b) => <li><button type="button" class="r-pick-row" onClick={async () => { await post(`/api/recipes/${r.id}/move`, { cookbookId: b.id }).catch(errorToast); await loadLibrary(true); onDone(); onClose(); toast(rt('recipe.moved', { b: b.name })); }}><Glyph name={b.memberCount > 1 ? 'users' : 'book'} />{b.name}</button></li>)}
      </ul>
    </Sheet>
  );
}

function FoldersSheet({ r, onClose, onDone }: { r: Recipe; onClose: () => void; onDone: () => void }) {
  const folders = (getLibrary()?.folders ?? []).filter((f) => f.cookbookId === r.cookbookId && !f.rule);
  const [sel, setSel] = useState(new Set(r.folderIds));
  const [name, setName] = useState('');
  return (
    <Sheet open onClose={onClose} title={rt('folder.choose')}>
      <div class="form">
        <ul class="r-tolist">
          {folders.map((f) => <li><label><input type="checkbox" checked={sel.has(f.id)} onChange={() => { const s = new Set(sel); s.has(f.id) ? s.delete(f.id) : s.add(f.id); setSel(s); }} /><span>{f.name}</span></label></li>)}
        </ul>
        <form class="r-inline-add" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; const res = await post<{ id: string }>('/api/recipe-folders', { name: name.trim(), cookbookId: r.cookbookId }).catch(errorToast); if (res) { await loadLibrary(true); setSel(new Set([...sel, res.id])); setName(''); } }}>
          <input class="input" placeholder={rt('folder.newName')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} aria-label={rt('folder.newName')} />
          <Button type="submit" icon="plus">{rt('common.add')}</Button>
        </form>
        <div class="sheet-actions"><Button variant="primary" onClick={async () => { await patch(`/api/recipes/${r.id}`, { folderIds: [...sel] }).catch(errorToast); patchLocal(r.id, { folderIds: [...sel] }); await loadLibrary(true); onDone(); onClose(); }}>{rt('common.save')}</Button></div>
      </div>
    </Sheet>
  );
}

export { mins };

function Comments({ recipeId, comments, meId, isOwner, onChange }: { recipeId: string; comments: Array<{ id: string; text: string; at: number; userId: string | null; by: string | null }>; meId?: string; isOwner: boolean; onChange: () => void }) {
  const [text, setText] = useState('');
  return (
    <Section title={rt('comments.title')}>
      {comments.length > 0 && (
        <ul class="r-comments">
          {comments.map((k) => (
            <li><small>{k.by ?? '–'} · {new Date(k.at).toLocaleDateString(lang(), { day: 'numeric', month: 'short' })}{(k.userId === meId || isOwner) && <> · <button type="button" class="link" onClick={async () => { await del(`/api/recipe-comments/${k.id}`).catch(errorToast); onChange(); }}>{rt('common.delete')}</button></>}</small><p>{k.text}</p></li>
          ))}
        </ul>
      )}
      <form class="r-comment-form" onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; await post(`/api/recipes/${recipeId}/comments`, { text: text.trim() }).catch(errorToast); setText(''); onChange(); }}>
        <input class="input" value={text} maxLength={2000} placeholder={rt('comments.placeholder')} aria-label={rt('comments.title')} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        <Button type="submit" disabled={!text.trim()}>{rt('comments.send')}</Button>
      </form>
    </Section>
  );
}

function safeParseArr(raw: string | null): number[] {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
