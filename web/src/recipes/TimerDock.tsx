// Laufende Küchentimer: im Kochmodus über der Navigation, sonst überall in der App unten rechts.
import { useEffect, useState } from 'preact/hooks';
import { Glyph, IconButton } from '../ui';
import { navigate } from '../router';
import { rt } from './i18n';
import { formatClock } from '../../../shared/recipe/steps';
import { addTime, pauseTimer, remainingMs, removeTimer, resumeTimer, unlockAudio, useTimers, startTimer } from './timers';

export function TimerDock({ inCook, onJump, recipeId }: { inCook?: boolean; onJump?: (page: number) => void; recipeId?: string }) {
  const timers = useTimers();
  const [open, setOpen] = useState(false);
  const [, setNow] = useState(0);
  const [custom, setCustom] = useState(false);
  useEffect(() => {
    if (!timers.some((t) => t.endsAt !== null || t.ringing)) return;
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(i);
  }, [timers]);
  const ringing = timers.some((t) => t.ringing);
  if (!timers.length && !inCook) return null;
  const sorted = [...timers].sort((a, b) => Number(b.ringing) - Number(a.ringing) || remainingMs(a) - remainingMs(b));
  const showAll = inCook || open || ringing;
  return (
    <section class={`tdock ${inCook ? 'in-cook' : 'is-global'} ${ringing ? 'is-ringing' : ''}`} aria-label={rt('timer.title')}>
      {!showAll && sorted[0] ? (
        <button type="button" class="tchip" onClick={() => setOpen(true)} aria-label={rt('timer.showAll')}>
          <Glyph name="timer" size={18} />
          <span class="tchip-time">{formatClock(remainingMs(sorted[0]) / 1000)}</span>
          {timers.length > 1 && <span class="count">+{timers.length - 1}</span>}
        </button>
      ) : (
        <ul class="tlist">
          {sorted.map((t) => {
            const rem = remainingMs(t);
            const pct = t.total ? Math.min(100, 100 - (rem / t.total) * 100) : 0;
            const running = t.endsAt !== null;
            return (
              <li class={`titem ${t.ringing ? 'is-ringing' : ''} ${!running && !t.ringing ? 'is-paused' : ''}`} style={{ '--pct': `${pct}%` } as any}>
                <button type="button" class="titem-label" onClick={() => { if (t.recipeId && t.recipeId === recipeId && t.step && onJump) onJump(t.step); else if (t.recipeId) navigate(`/recipes/${t.recipeId}`); }}>
                  <span class="titem-time">{t.ringing ? rt('timer.ring') : formatClock(rem / 1000)}</span>
                  <span class="titem-name">{t.label}</span>
                </button>
                {t.ringing ? (
                  <>
                    <button type="button" class="tbtn" onClick={() => addTime(t.id, 60)}>+1 {rt('timer.min')}</button>
                    <button type="button" class="tbtn tbtn-stop" onClick={() => removeTimer(t.id)}>{rt('timer.stop')}</button>
                  </>
                ) : (
                  <>
                    <button type="button" class="tbtn" onClick={() => addTime(t.id, 60)} aria-label={rt('timer.plusMinute')}>+1</button>
                    <IconButton icon={running ? 'pause' : 'play'} label={running ? rt('timer.pause') : rt('timer.resume')} onClick={() => (running ? pauseTimer(t.id) : resumeTimer(t.id))} />
                    <IconButton icon="close" label={rt('timer.remove')} onClick={() => removeTimer(t.id)} />
                  </>
                )}
              </li>
            );
          })}
          {inCook && (custom ? <CustomTimer onDone={() => setCustom(false)} /> : <li class="titem-add"><button type="button" class="link" onClick={() => { unlockAudio(); setCustom(true); }}><Glyph name="plus" size={16} />{rt('timer.custom')}</button></li>)}
          {!inCook && <li class="titem-add"><button type="button" class="link" onClick={() => setOpen(false)}>{rt('timer.collapse')}</button></li>}
        </ul>
      )}
    </section>
  );
}

function CustomTimer({ onDone }: { onDone: () => void }) {
  const [m, setM] = useState('10');
  const [label, setLabel] = useState('');
  return (
    <li class="titem-new">
      <form onSubmit={(e) => { e.preventDefault(); const n = parseFloat(m.replace(',', '.')); if (n > 0) { startTimer(Math.round(n * 60), label.trim() || rt('timer.title')); onDone(); } }}>
        <input class="input" inputMode="decimal" value={m} onInput={(e) => setM((e.target as HTMLInputElement).value)} aria-label={rt('timer.minutes')} />
        <span>{rt('timer.min')}</span>
        <input class="input" value={label} placeholder={rt('timer.namePlaceholder')} onInput={(e) => setLabel((e.target as HTMLInputElement).value)} aria-label={rt('timer.name')} />
        <button type="submit" class="tbtn">{rt('timer.go')}</button>
      </form>
    </li>
  );
}
