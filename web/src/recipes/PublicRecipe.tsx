// Öffentlich geteiltes Rezept (/r/:token): ohne Konto lesbar, skalierbar, mit Kochmodus. Angemeldete können es übernehmen.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Spinner } from '../ui';
import { navigate } from '../router';
import { errorToast, toast } from '../store';
import { rt } from './i18n';
import { createRecipe, type Recipe } from './data';
import { RecipeImage, Section, StepText, TimeFacts, TagChip } from './parts';
import { IngredientList, ScaleControls, useScale } from './RecipePage';
import { CookMode } from './CookMode';
import { parseIngredient } from '../../../shared/recipe/ingredient';
import { structureSteps } from '../../../shared/recipe/steps';
import { hostName } from '../../../shared/recipe/model';
import { safeHttpUrl } from '../../../shared/safe-url';
import { TimerDock } from './TimerDock';

type Pub = Omit<Recipe, 'id' | 'cookbookId'> & { sharedBy: string | null };

export function PublicRecipe({ token, signedIn }: { token: string; signedIn: boolean }) {
  const [data, setData] = useState<{ recipe: Pub; instance: string } | null>(null);
  const [err, setErr] = useState(false);
  const [cooking, setCooking] = useState(false);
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
  return (
    <div class="pub">
      <article class="page r-page">
        <header class="r-hero">
          <div class="r-hero-media"><RecipeImage src={r.image} title={r.title} eager /></div>
          <div class="r-hero-text">
            {r.sharedBy && <p class="r-eyebrow">{rt('pub.sharedBy', { n: r.sharedBy, i: data!.instance })}</p>}
            <h1 class="r-title">{r.title}</h1>
            {r.description && <p class="r-desc">{r.description}</p>}
            <div class="r-facts"><TimeFacts r={r} />{r.yieldText && <span class="r-yield">{r.yieldText}</span>}</div>
            {r.tags.length > 0 && <div class="r-tags">{r.tags.map((t) => <TagChip name={t} />)}</div>}
            <div class="r-cta">
              <Button variant="primary" icon="pot" onClick={() => setCooking(true)}>{rt('cook.start')}</Button>
              {signedIn && <Button icon="download" onClick={async () => {
                try {
                  const img = r.image ? await fetch(r.image).then((x) => (x.ok ? x.blob() : null)).catch(() => null) : null;
                  const { sharedBy: _s, image: _i, ...rest } = r;
                  const saved = await createRecipe({ ...rest, sourceUrl: r.sourceUrl ?? location.href, sourceName: r.sourceName || (r.sharedBy ?? '') }, img ?? (r.imageUrl || null));
                  toast(rt('pub.saved'));
                  navigate(`/recipes/${saved.id}`);
                } catch (e) { errorToast(e); }
              }}>{rt('pub.save')}</Button>}
              <Button icon="printer" onClick={() => window.print()}>{rt('share.print')}</Button>
            </div>
          </div>
        </header>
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
          {r.notes && <div class="r-extra"><Section title={rt('recipe.notes')}><div class="r-notes">{r.notes.split(/\n{2,}/).map((p) => <p>{p}</p>)}</div></Section></div>}
          {src && <p class="r-source">{rt('recipe.source')}: <a href={src} target="_blank" rel="noopener noreferrer">{r.sourceName || hostName(src)}</a></p>}
        </div>
        <footer class="pub-foot"><span>{rt('pub.madeWith', { i: data!.instance })}</span>{!signedIn && <a href="/login">{rt('pub.login')}</a>}</footer>
      </article>
      <TimerDock />
    </div>
  );
}
