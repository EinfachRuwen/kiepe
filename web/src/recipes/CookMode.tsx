/**
 * Kochmodus: ein Schritt pro Bildschirm, große Schrift, Bildschirm bleibt an. Zutaten des Schritts mit Menge,
 * Zeiten als Timer zum Antippen, Temperaturen und Mengen zum Umrechnen. Wischen, Pfeiltasten oder Sprache
 * („weiter“, „zurück“, „Timer“, „vorlesen“) blättern. Zum Schluss: als gekocht vermerken und bewerten.
 */
import { useIngredientImage, IngImg } from '../lib/ingimg';
import { sessionGet, sessionSet } from '../lib/storage';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, Glyph, IconButton, Spinner } from '../ui';
import { navigate } from '../router';
import { get, post } from '../api';
import { errorToast, toast } from '../store';
import { rt } from './i18n';
import { getLibrary, patchLocal, usePrefs, type Recipe, type RecipeDetail } from './data';
import { RecipeImage, StepText, Stars, Stepper, lang } from './parts';
import { formatIngredient, parseIngredient, type Ingredient } from '../../../shared/recipe/ingredient';
import { findTimers, stepIngredientIndexes, structureSteps, timerLabel, type StepItem } from '../../../shared/recipe/steps';
import { startTimer, unlockAudio } from './timers';
import { TimerDock } from './TimerDock';

type PublicRecipe = Omit<Recipe, 'id' | 'cookbookId'> & { id?: string };

export function CookModePage({ id }: { id: string }) {
  const cached = getLibrary()?.recipes.find((r) => r.id === id) ?? null;
  const [r, setR] = useState<Recipe | null>(cached);
  const [photos, setPhotos] = useState<RecipeDetail['photos']>([]);
  useEffect(() => { get<RecipeDetail>(`/api/recipes/${id}`).then((d) => { setR(d.recipe); setPhotos(d.photos ?? []); }).catch((e) => { if (!cached) errorToast(e); }); }, [id]);
  if (!r) return <div class="cook"><Spinner /></div>;
  const f = parseFloat(new URLSearchParams(location.search).get('f') ?? '1');
  return <CookMode r={r} photos={photos} initialFactor={f > 0 ? f : 1} onExit={() => navigate(`/recipes/${id}`, true)} />;
}

export function CookMode({ r, initialFactor = 1, onExit, publicMode, photos = [] }: { r: Recipe | PublicRecipe; initialFactor?: number; onExit: () => void; publicMode?: boolean; photos?: RecipeDetail['photos'] }) {
  const [prefs, setPrefs] = usePrefs();
  const ings = useMemo(() => r.ingredients.map(parseIngredient), [r.ingredients]);
  const img = useIngredientImage();
  const steps = useMemo(() => structureSteps(r.steps), [r.steps]);
  const [servings, setServings] = useState(() => (r.servings ? Math.max(1, Math.round(r.servings * initialFactor)) : 1));
  const factor = r.servings ? servings / r.servings : initialFactor;
  // Seite 0: Bereitstellen, 1..n: Schritte, n+1: Fertig
  const storeKey = `kiepe.cook.${r.id ?? r.title}`;
  const [page, setPage] = useState(() => Math.min(Number(sessionGet(storeKey) ?? 0), steps.length + 1));
  const [mise, setMise] = useState<Set<number>>(() => new Set(safeParseArr(sessionGet(`${storeKey}.mise`))));
  const [showIngs, setShowIngs] = useState(false);
  const [listening, setListening] = useState(false);
  const total = steps.length + 2;
  const go = (n: number) => { const p = Math.max(0, Math.min(total - 1, n)); setPage(p); sessionSet(storeKey, String(p)); };
  const toggleMise = (i: number) => { const s = new Set(mise); s.has(i) ? s.delete(i) : s.add(i); setMise(s); sessionSet(`${storeKey}.mise`, JSON.stringify([...s])); };
  const step: StepItem | undefined = steps[page - 1];

  useWakeLock(prefs.keepAwake);

  // Tastatur: Pfeile/Leertaste blättern, Esc beendet, T startet den ersten Timer
  const stateRef = useRef({ page, step });
  stateRef.current = { page, step };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(stateRef.current.page + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(stateRef.current.page - 1); }
      else if (e.key === 'Escape') onExit();
      else if (e.key.toLowerCase() === 't') startFirstTimer();
      else if (e.key.toLowerCase() === 'z') setShowIngs((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);

  const startFirstTimer = () => {
    const s = stateRef.current.step;
    if (!s) return;
    const t = findTimers(s.text)[0];
    if (t && t.seg.k === 'timer') { startTimer(t.seg.seconds, `${timerLabel(s.text, t.end, rt('cook.step', { n: s.number }))} · ${r.title}`, { recipeId: r.id, step: s.number }); toast(rt('timer.started', { t: t.seg.text })); }
  };

  // Vorlesen
  const speak = (text: string) => {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang() === 'de' ? 'de-DE' : 'en-US';
      u.rate = 0.98;
      speechSynthesis.speak(u);
    } catch { /* ohne Sprache */ }
  };
  useEffect(() => { if (prefs.readAloud && step) speak(`${rt('cook.step', { n: step.number })}. ${step.text}`); }, [page, prefs.readAloud]);
  useEffect(() => () => { try { speechSynthesis.cancel(); } catch { /* egal */ } }, []);

  // Sprachsteuerung
  useVoice(listening, (cmd) => {
    if (cmd === 'next') go(stateRef.current.page + 1);
    else if (cmd === 'back') go(stateRef.current.page - 1);
    else if (cmd === 'timer') startFirstTimer();
    else if (cmd === 'repeat' && stateRef.current.step) speak(stateRef.current.step.text);
    else if (cmd === 'ingredients') setShowIngs((v) => !v);
    else if (cmd === 'stop') setListening(false);
  }, () => setListening(false));

  // Wischen
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY, t: Date.now() }; };
  const onTouchEnd = (e: TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4 && Date.now() - s.t < 700) go(page + (dx < 0 ? 1 : -1));
  };

  const stepIngs = step ? stepIngredientIndexes(step.text, ings) : [];
  const nextSection = step && steps[page]?.section !== step.section ? steps[page]?.section : undefined;

  return (
    <div class="cook" role="dialog" aria-modal="true" aria-label={rt('cook.title', { t: r.title })} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <header class="cook-top">
        <IconButton icon="close" label={rt('cook.exit')} onClick={onExit} />
        <div class="cook-title"><strong>{r.title}</strong><span>{page === 0 ? rt('cook.prepare') : page > steps.length ? rt('cook.finish') : rt('cook.stepOf', { n: page, total: steps.length })}</span></div>
        <IconButton icon="list" label={rt('cook.allIngredients')} active={showIngs} onClick={() => setShowIngs(!showIngs)} />
        <IconButton icon="volume" label={rt('cook.readAloud')} active={prefs.readAloud} onClick={() => { setPrefs({ readAloud: !prefs.readAloud }); if (!prefs.readAloud && step) speak(step.text); else speechSynthesis?.cancel?.(); }} />
        {hasSpeechRecognition() && <IconButton icon="mic" label={listening ? rt('cook.voiceOff') : rt('cook.voiceOn')} active={listening} onClick={() => { unlockAudio(); setListening(!listening); }} />}
      </header>
      <ol class="cook-progress" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <li class={i < page ? 'done' : i === page ? 'now' : ''} onClick={() => go(i)} />)}
      </ol>
      {listening && <p class="cook-listening" role="status"><Glyph name="mic" size={16} />{rt('cook.listening')}</p>}

      <div class={`cook-main ${showIngs ? 'with-side' : ''}`}>
        <main class="cook-stage" aria-live="polite">
          {page === 0 && (
            <div class="cook-prep">
              <div class="cook-prep-head">
                <RecipeImage src={r.image} title={r.title} class="cook-prep-img" eager />
                <div>
                  <h1>{rt('cook.prepareTitle')}</h1>
                  <p class="muted">{rt('cook.prepareHint')}</p>
                  {r.servings ? <div class="cook-serv"><span>{rt('recipe.servings')}</span><Stepper value={servings} onChange={setServings} label={rt('recipe.servings')} /></div> : null}
                </div>
              </div>
              <MiseList ings={ings} factor={factor} done={mise} onToggle={toggleMise} />
            </div>
          )}
          {step && (
            <article class="cook-step" key={page}>
              {step.section && <p class="cook-section">{step.section}</p>}
              <p class="cook-num" aria-hidden="true">{step.number}</p>
              <p class="cook-text"><StepText text={step.text} ingredients={ings} factor={factor} system={prefs.units} timerLabel={r.title} recipeId={r.id} step={step.number} large /></p>
              {photos?.some((p) => p.step === step.number) && <div class="cook-photos">{photos.filter((p) => p.step === step.number).map((p) => <img src={p.url} alt="" />)}</div>}
              {stepIngs.length > 0 && (
                <ul class="cook-step-ings" aria-label={rt('cook.forThisStep')}>
                  {stepIngs.map((i) => { const f = formatIngredient(ings[i], { factor, system: prefs.units, lang: lang() }); return <li class={mise.has(i) ? 'is-done' : ''}><button type="button" onClick={() => toggleMise(i)}><IngImg src={img(ings[i].name)} size={44} />{f.quantity && <strong>{f.quantity}</strong>}<span>{f.name}</span></button></li>; })}
                </ul>
              )}
              {nextSection && <p class="cook-next muted">{rt('cook.nextSection', { s: nextSection })}</p>}
            </article>
          )}
          {page > steps.length && <Finish r={r} servings={r.servings ? servings : null} publicMode={publicMode} onExit={onExit} />}
        </main>
        {showIngs && (
          <aside class="cook-side" aria-label={rt('cook.allIngredients')}>
            <h2>{rt('recipe.ingredients')}</h2>
            <MiseList ings={ings} factor={factor} done={mise} onToggle={toggleMise} highlight={new Set(stepIngs)} />
          </aside>
        )}
      </div>

      <TimerDock inCook onJump={(n) => go(n)} recipeId={r.id} />
      <footer class="cook-nav">
        <button type="button" class="cook-prev" disabled={page === 0} onClick={() => go(page - 1)} aria-label={rt('cook.prev')}><Glyph name="back" size={26} /></button>
        <button type="button" class="cook-next-btn" onClick={() => (page >= total - 1 ? onExit() : go(page + 1))}>
          <span>{page === 0 ? rt('cook.begin') : page === steps.length ? rt('cook.toFinish') : page > steps.length ? rt('cook.close') : rt('cook.next')}</span>
          <Glyph name="forward" size={24} />
        </button>
      </footer>
    </div>
  );
}

function MiseList({ ings, factor, done, onToggle, highlight }: { ings: Ingredient[]; factor: number; done: Set<number>; onToggle: (i: number) => void; highlight?: Set<number> }) {
  const [prefs] = usePrefs();
  const img = useIngredientImage();
  return (
    <ul class="cook-mise">
      {ings.map((g, i) => {
        if (g.section) return <li class="cook-mise-sec">{g.section}</li>;
        const f = formatIngredient(g, { factor, system: prefs.units, lang: lang() });
        return (
          <li class={`${done.has(i) ? 'is-done' : ''} ${highlight?.has(i) ? 'is-now' : ''}`}>
            <label>
              <input type="checkbox" checked={done.has(i)} onChange={() => onToggle(i)} />
              <IngImg src={img(g.name)} size={56} />
              <span class="cook-mise-q">{f.quantity}</span>
              <span class="cook-mise-n">{f.name}{f.note && <em>, {f.note}</em>}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function Finish({ r, servings, publicMode, onExit }: { r: Recipe | PublicRecipe; servings: number | null; publicMode?: boolean; onExit: () => void }) {
  const [rating, setRating] = useState(r.rating ?? 0);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <div class="cook-finish">
      <h1>{rt('cook.enjoy')}</h1>
      {publicMode || !r.id ? <p class="muted">{rt('cook.enjoyPublic')}</p> : saved ? <p>{rt('cooked.saved')}</p> : (
        <form class="form" onSubmit={async (e) => {
          e.preventDefault();
          try {
            await post(`/api/recipes/${r.id}/cooked`, { servings, note: note.trim(), rating: rating || undefined });
            patchLocal(r.id!, { cookedCount: (r.cookedCount ?? 0) + 1, lastCookedAt: Date.now(), rating: rating || r.rating });
            setSaved(true);
            setTimeout(onExit, 900);
          } catch (err) { errorToast(err); }
        }}>
          <p class="muted">{rt('cook.logHint')}</p>
          <Stars value={rating} onChange={setRating} size={34} />
          <textarea class="input" rows={2} placeholder={rt('cooked.notePlaceholder')} value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} aria-label={rt('cooked.note')} />
          <Button variant="primary" type="submit" icon="check">{rt('cooked.save')}</Button>
        </form>
      )}
    </div>
  );
}

// ---------- Bildschirm anlassen ----------
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let alive = true;
    const req = async () => { try { lock = await (navigator as any).wakeLock.request('screen'); } catch { /* z. B. Energiesparmodus */ } };
    const onVis = () => { if (document.visibilityState === 'visible' && alive) void req(); };
    void req();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => undefined); };
  }, [on]);
}

// ---------- Sprachsteuerung ----------
const hasSpeechRecognition = () => typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
type Cmd = 'next' | 'back' | 'timer' | 'repeat' | 'ingredients' | 'stop';
export function voiceCommand(text: string): Cmd | null {
  const t = text.toLowerCase();
  if (/\b(weiter|nächste[rs]?|vor|next|forward|okay weiter)\b/.test(t)) return 'next';
  if (/\b(zurück|vorherige[rs]?|back|previous)\b/.test(t)) return 'back';
  if (/\b(timer|wecker|uhr stellen|start timer)\b/.test(t)) return 'timer';
  if (/\b(wiederhol|nochmal|vorlesen|lies|repeat|read)\w*/.test(t)) return 'repeat';
  if (/\b(zutaten|ingredients)\b/.test(t)) return 'ingredients';
  if (/\b(stopp|stop|aus|ende|beenden)\b/.test(t)) return 'stop';
  return null;
}
function useVoice(on: boolean, onCmd: (c: Cmd) => void, onFail: () => void) {
  const cb = useRef(onCmd);
  cb.current = onCmd;
  useEffect(() => {
    if (!on) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { onFail(); return; }
    let stopped = false;
    const rec = new SR();
    rec.lang = lang() === 'de' ? 'de-DE' : 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e: any) => {
      const res = e.results[e.results.length - 1];
      const cmd = voiceCommand(res[0].transcript);
      if (cmd) cb.current(cmd);
    };
    rec.onerror = (e: any) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopped = true; toast(rt('cook.voiceDenied')); onFail(); } };
    rec.onend = () => { if (!stopped) { try { rec.start(); } catch { /* läuft schon */ } } };
    try { rec.start(); } catch { onFail(); }
    return () => { stopped = true; try { rec.stop(); } catch { /* egal */ } };
  }, [on]);
}

function safeParseArr(raw: string | null): number[] {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
