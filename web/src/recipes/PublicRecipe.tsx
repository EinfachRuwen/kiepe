// Öffentlich geteiltes Rezept (/r/:token): ohne Konto lesbar, skalierbar, mit Kochmodus. Angemeldete können es übernehmen.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Spinner } from '../ui';
import { navigate } from '../router';
import { errorToast, toast } from '../store';
import { rt } from './i18n';
import { createRecipe, type Recipe } from './data';
import { RecipeImage, Section, StepText, TagChip, lang, mins } from './parts';
import { downloadBlob, makePdf, printRecipe, slug } from './share';
import { IngredientList, ScaleControls, useScale } from './RecipePage';
import { CookMode } from './CookMode';
import { parseIngredient } from '../../../shared/recipe/ingredient';
import { structureSteps } from '../../../shared/recipe/steps';
import { NUTRITION_KEYS, hostName, totalTime } from '../../../shared/recipe/model';
import { nutritionLabels } from '../../../shared/recipe/export';
import { safeHttpUrl } from '../../../shared/safe-url';
import { TimerDock } from './TimerDock';

type Pub = Omit<Recipe, 'id' | 'cookbookId'> & { sharedBy: string | null };

export function PublicRecipe({ token, signedIn }: { token: string; signedIn: boolean }) {
  const [data, setData] = useState<{ recipe: Pub; instance: string } | null>(null);
  const [err, setErr] = useState(false);
  const [cooking, setCooking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/public/recipes/${token}`, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : Promise.reject(r))).then((d) => { setData(d); document.title = `${d.recipe.title} · ${d.instance}`; }).catch(() => setErr(true));
  }, [token]);
  const r = data?.recipe;
  const sc = useScale(r ? { servings: r.servings, id: token } : null);
  const ings = useMemo(() => (r ? r.ingredients.map(parseIngredient) : []), [r]);
  const steps = useMemo(() => (r ? structureSteps(r.steps) : []), [r]);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  if (err) return <div class="pub"><div class="r-empty"><h2>{rt('pub.gone')}</h2><p>{rt('pub.goneHint')}</p></div></div>;
  if (!r) return <div class="pub"><Spinner /></div>;
  if (cooking) return <CookMode r={r as unknown as Recipe} initialFactor={sc.factor} publicMode onExit={() => setCooking(false)} />;
  const src = safeHttpUrl(r.sourceUrl);
  const total = totalTime(r);
  const stats: Array<[string, string]> = [];
  if (r.servings) stats.push([rt('recipe.servings'), String(sc.servings)]);
  else if (r.yieldText) stats.push([rt('pub.yield'), r.yieldText]);
  if (r.prepMin) stats.push([rt('time.prep'), mins(r.prepMin)]);
  if (r.cookMin) stats.push([rt('time.cook'), mins(r.cookMin)]);
  if (total && total !== r.prepMin && total !== r.cookMin) stats.push([rt('time.total'), mins(total)]);
  if (r.nutrition.calories) stats.push([rt('pub.energy'), /^\d+([.,]\d+)?$/.test(r.nutrition.calories) ? `${r.nutrition.calories} kcal` : r.nutrition.calories]);
  const pdfOpts = { servings: r.servings ? sc.servings : null, system: sc.system, link: location.href };
  const nut = NUTRITION_KEYS.filter((k) => r.nutrition[k]);
  const nl = nutritionLabels(lang());
  const photo = !!r.image;
  return (
    <div class="pub">
      <article class="pub-page">
        <header class={`pub-hero ${photo ? 'has-photo' : 'no-photo'}`}>
          {photo && <div class="pub-hero-media"><RecipeImage src={r.image} title={r.title} eager /></div>}
          <div class="pub-hero-text">
            <p class="pub-eyebrow">{r.sharedBy ? rt('pub.sharedBy', { n: r.sharedBy, i: data!.instance }) : data!.instance}</p>
            <h1 class="pub-title">{r.title}</h1>
            {r.description && <p class="pub-desc">{r.description}</p>}
            {r.tags.length > 0 && <div class="r-tags">{r.tags.map((t) => <TagChip name={t} />)}</div>}
          </div>
        </header>
        {stats.length > 0 && <dl class="pub-stats">{stats.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        <div class="pub-cta">
          <Button variant="primary" icon="pot" class="r-cook-btn" onClick={() => setCooking(true)}>{rt('pub.cook')}</Button>
          <Button icon="download" disabled={busy === 'pdf'} onClick={async () => { setBusy('pdf'); try { downloadBlob(`${slug(r.title)}.pdf`, await makePdf([r], pdfOpts)); } catch (e) { errorToast(e); } finally { setBusy(null); } }}>{rt('pub.download')}</Button>
          <Button icon="printer" onClick={() => void printRecipe(r, pdfOpts)}>{rt('share.print')}</Button>
          {signedIn && <Button icon="plus" onClick={async () => {
            try {
              const img = r.image ? await fetch(r.image).then((x) => (x.ok ? x.blob() : null)).catch(() => null) : null;
              const { sharedBy: _s, image: _i, ...rest } = r;
              const saved = await createRecipe({ ...rest, sourceUrl: r.sourceUrl ?? location.href, sourceName: r.sourceName || (r.sharedBy ?? '') }, img ?? (r.imageUrl || null));
              toast(rt('pub.saved'));
              navigate(`/recipes/${saved.id}`);
            } catch (e) { errorToast(e); }
          }}>{rt('pub.save')}</Button>}
        </div>
        <div class="r-body">
          <Section title={rt('recipe.ingredients')} aside={<ScaleControls r={r} sc={sc} onOpen={() => sc.setSystem(sc.system === 'original' ? 'metric' : sc.system === 'metric' ? 'us' : 'original')} />}>
            <IngredientList ings={ings} factor={sc.factor} system={sc.system} checked={checked} onToggle={(i) => { const s = new Set(checked); s.has(i) ? s.delete(i) : s.add(i); setChecked(s); }} />
          </Section>
          <Section title={rt('recipe.steps')}>
            <ol class="r-steps">
              {steps.map((s, i) => (
                <>
                  {s.section && s.section !== steps[i - 1]?.section && <li class="r-step-sec"><h3>{s.section}</h3></li>}
                  <li class="r-step"><span class="r-step-n" aria-hidden="true">{s.number}</span><p><StepText text={s.text} ingredients={ings} factor={sc.factor} system={sc.system} timerLabel={r.title} /></p></li>
                </>
              ))}
            </ol>
          </Section>
          {(r.notes || nut.length > 0 || src) && (
            <div class="r-extra">
              {r.notes && <Section title={rt('recipe.notes')}><div class="pub-notes">{r.notes.split(/\n{2,}/).map((p) => <p>{p}</p>)}</div></Section>}
              {nut.length > 0 && <Section title={rt('recipe.nutrition')}><dl class="r-nutri">{nut.map((k) => <div><dt>{nl[k]}</dt><dd>{r.nutrition[k]}</dd></div>)}</dl><p class="hint">{rt('recipe.perServing')}</p></Section>}
              {src && <p class="r-source">{rt('recipe.source')}: <a href={src} target="_blank" rel="noopener noreferrer">{r.sourceName || hostName(src)}</a></p>}
            </div>
          )}
        </div>
        <footer class="pub-foot">
          <a class="pub-brand" href="/"><img src="/logo.svg" alt="" width="22" height="22" /><span>{rt('pub.madeWith', { i: data!.instance })}</span></a>
          {!signedIn && <a href="/login">{rt('pub.login')}</a>}
        </footer>
      </article>
      <TimerDock />
    </div>
  );
}
