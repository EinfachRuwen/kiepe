import { useEffect, useRef, useState } from 'react';
import { setState, useStore } from '@web/store';
import { useLibrary } from '@web/recipes/data';
import { hasData, isOnboarded, markOnboarded, needsOnboarding } from '@web/lib/hints';
import { safeSet } from '@web/lib/storage';
import { patch } from '@/platform/api';
import Today from '@/screens/today';
import { Onboarding } from '@/screens/onboarding';

/** „Heute“, bei einem neuen, leeren Konto zuerst der Einstieg (wie Home in web/src/main.tsx). */
export default function Home() {
  const me = useStore((s) => s.me);
  const lists = useStore((s) => s.lists);
  const lib = useLibrary();
  const [over, setOver] = useState(false);
  const shown = useRef(false);
  const input = { done: over || !me || isOnboarded(me.id), lists, recipes: lib ? lib.recipes.length : null, createdAt: (me as { created_at?: number } | null)?.created_at ?? null, now: Date.now() };
  if ((!over && !!me?.show_intro) || needsOnboarding(input)) shown.current = true;
  useEffect(() => { if (me && !input.done && !shown.current && lib && hasData(input)) markOnboarded(me.id); }, [input.done, !!lib, lists]);
  if (!me) return null;
  const done = () => {
    setOver(true);
    if (!me.show_intro) return;
    const u = { ...me, show_intro: 0 };
    setState({ me: u }); safeSet('kiepe.me', JSON.stringify(u));
    void patch('/api/me', { introSeen: true }).catch(() => undefined);
  };
  return shown.current && !over ? <Onboarding onDone={done} /> : <Today />;
}
