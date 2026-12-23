// Kochmodus: ein Schritt pro Bildschirm, große Schrift, Bildschirm bleibt an. Wischen, Tippen oder Sprache blättern.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Speech from 'expo-speech';
import { Image } from 'expo-image';
import { errorToast, toast } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { sessionGet, sessionSet } from '@web/lib/storage';
import { getLibrary, patchLocal, usePrefs, type Recipe, type RecipeDetail } from '@web/recipes/data';
import { voiceCommand } from '@web/recipes/voiceCommand';
import { formatIngredient, parseIngredient } from '@shared/recipe/ingredient';
import { findTimers, stepIngredientIndexes, structureSteps, timerLabel } from '@shared/recipe/steps';
import { get, post } from '@/platform/api';
import { startTimer } from '@/platform/timers';
import { D3, EASE, Room, useTheme } from '@/theme';
import { speechSupported, useCommands } from '@/features/voice';
import { Button, Col, Glyph, IconButton, IngPhoto, Input, Press, Row, Sheet, Spinner, T, buzz, goBack, useMargin } from '@/ui';
import { RecipeImage, imageSource } from './recipe-image';
import { IngredientList, Portions } from './recipe';
import { Stars, StepText, lang } from './recipe-parts';
import { TimerDock } from './timer-dock';

export type Cookable = Omit<Recipe, 'id' | 'cookbookId'> & { id?: string };
const setOf = (raw: string | null) => { try { return new Set<number>(JSON.parse(raw ?? '[]')); } catch { return new Set<number>(); } };

export default function CookPage({ id, factor }: { id: string; factor: number }) {
  const cached = getLibrary()?.recipes.find((r) => r.id === id) ?? null;
  const [r, setR] = useState<Recipe | null>(cached);
  const [photos, setPhotos] = useState<RecipeDetail['photos']>([]);
  useEffect(() => { get<RecipeDetail>(`/api/recipes/${id}`).then((d) => { setR(d.recipe); setPhotos(d.photos ?? []); }).catch((e) => { if (!cached) errorToast(e); }); }, [id]);
  return <Room name="herd">{r ? <CookMode r={r} photos={photos} factor={factor > 0 ? factor : 1} onExit={() => goBack(`/recipes/${id}`)} /> : <Waiting />}</Room>;
}
function Waiting() { const { c } = useTheme(); return <View style={{ flex: 1, backgroundColor: c.paper }}><Spinner center /></View>; }

export function CookMode({ r, factor: start = 1, onExit, open, photos = [] }: { r: Cookable; factor?: number; onExit: () => void; /** öffentlicher Link: nichts vermerken */ open?: boolean; photos?: RecipeDetail['photos'] }) {
  const { c, r: rad } = useTheme();
  const inset = useSafeAreaInsets();
  const m = useMargin();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [prefs, setPrefs] = usePrefs();
  const ings = useMemo(() => r.ingredients.map(parseIngredient), [r.ingredients]);
  const steps = useMemo(() => structureSteps(r.steps), [r.steps]);
  const [servings, setServings] = useState(() => (r.servings ? Math.max(1, Math.round(r.servings * start * 100) / 100) : 1));
  const factor = r.servings ? servings / r.servings : start;
  // Seite 0: Bereitstellen, 1..n: Schritte, n+1: Fertig
  const key = `kiepe.cook.${r.id ?? r.title}`;
  const total = steps.length + 2;
  const [page, setPage] = useState(() => Math.min(Number(sessionGet(key) ?? 0) || 0, steps.length + 1));
  /** null: noch nicht geblättert, dann steht die erste Seite sofort da */
  const [back, setBack] = useState<boolean | null>(null);
  const [mise, setMise] = useState(() => setOf(sessionGet(`${key}.mise`)));
  const [showIngs, setShowIngs] = useState(false);
  const [listening, setListening] = useState(false);
  const speaking = useRef(false);
  const step = steps[page - 1];
  const now = useRef({ page, step });
  now.current = { page, step };
  const turn = (n: number) => { const p = Math.max(0, Math.min(total - 1, n)); if (p === now.current.page) return; buzz.tap(); setBack(p < now.current.page); setPage(p); sessionSet(key, String(p)); };
  const by = (d: number) => turn(now.current.page + d);
  const toggle = (i: number) => { buzz.tap(); const s = new Set(mise); if (!s.delete(i)) s.add(i); setMise(s); sessionSet(`${key}.mise`, JSON.stringify([...s])); };
  const leave = () => { if (now.current.page >= total - 1) sessionSet(key, '0'); onExit(); };

  useEffect(() => { if (!prefs.keepAwake) return; void activateKeepAwakeAsync('kochen').catch(() => undefined); return () => { void Promise.resolve(deactivateKeepAwake('kochen')).catch(() => undefined); }; }, [prefs.keepAwake]);
  const hush = () => { speaking.current = false; void Promise.resolve(Speech.stop()).catch(() => undefined); };
  const speak = (text: string) => {
    hush();
    speaking.current = true;
    const end = () => { setTimeout(() => { speaking.current = false; }, 400); };
    try { Speech.speak(text, { language: lang() === 'de' ? 'de-DE' : 'en-US', rate: 0.98, onDone: end, onStopped: end, onError: end }); } catch { end(); }
  };
  useEffect(() => { if (prefs.readAloud && step) speak(`${rt('cook.step', { n: step.number })}. ${step.text}`); else hush(); }, [page, prefs.readAloud]);
  useEffect(() => hush, []);
  const firstTimer = () => {
    const s = now.current.step;
    const x = s && findTimers(s.text)[0];
    if (!s || !x || x.seg.k !== 'timer') return;
    buzz.light();
    startTimer(x.seg.seconds, `${timerLabel(s.text, x.end, rt('cook.step', { n: s.number }))} · ${r.title}`, { recipeId: r.id, step: s.number });
    toast(rt('timer.started', { t: x.seg.text }));
  };
  useCommands(listening, lang(), voiceCommand, (cmd) => {
    if (cmd === 'next') by(1); else if (cmd === 'back') by(-1); else if (cmd === 'timer') firstTimer();
    else if (cmd === 'repeat' && now.current.step) speak(now.current.step.text);
    else if (cmd === 'ingredients') setShowIngs((v) => !v); else if (cmd === 'stop') setListening(false);
  }, () => setListening(false), () => speaking.current);
  // Tastatur am iPad und am Computer: Pfeile und Leertaste blättern, Esc beendet, T startet den Timer
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const f = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea')) return;
      if (['ArrowRight', ' ', 'PageDown'].includes(e.key)) { e.preventDefault(); by(1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); by(-1); }
      else if (e.key === 'Escape') onExit(); else if (e.key === 't') firstTimer(); else if (e.key === 'z') setShowIngs((v) => !v);
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);
  const pan = usePanGesture({
    activeOffsetX: [-24, 24], failOffsetY: [-20, 20],
    onDeactivate: (e) => { 'worklet'; if (Math.abs(e.translationX) > 60 || Math.abs(e.velocityX) > 700) scheduleOnRN(by, e.translationX < 0 ? 1 : -1); },
  });

  const idx = step ? stepIngredientIndexes(step.text, ings) : [];
  const after = step && steps[page]?.section !== step.section ? steps[page]?.section : undefined;
  const label = page === 0 ? rt('cook.prepare') : page > steps.length ? rt('cook.finish') : rt('cook.progress', { n: page, total: steps.length });
  const all = <IngredientList ings={ings} factor={factor} system={prefs.units} checked={mise} onToggle={toggle} photo={56} highlight={new Set(idx)} />;
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={{ paddingTop: inset.top + 4, paddingHorizontal: 8 }}>
        <Row between>
          <IconButton icon="close" label={rt('cook.exit')} onPress={leave} />
          <T size="sm" tone="ink2" num style={{ flex: 1 }} center>{label}</T>
          <Row>
            <IconButton icon="list" label={rt('cook.allIngredients')} active={showIngs} onPress={() => setShowIngs(!showIngs)} />
            <IconButton icon="volume" label={rt('cook.readAloud')} active={prefs.readAloud} onPress={() => setPrefs({ readAloud: !prefs.readAloud })} />
            {speechSupported() && <IconButton icon="mic" label={rt(listening ? 'cook.voiceOff' : 'cook.voiceOn')} active={listening} onPress={() => setListening(!listening)} />}
          </Row>
        </Row>
        <Row gap={4} style={{ paddingHorizontal: 12, height: 20 }}>{steps.map((_, i) => <Pressable key={i} onPress={() => turn(i + 1)} accessibilityLabel={rt('cook.step', { n: i + 1 })} style={{ flex: 1, height: 20, justifyContent: 'center' }}><View style={{ height: 4, borderRadius: 2, backgroundColor: page > i ? c.accent : c.rule, opacity: page > i + 1 ? 0.55 : 1 }} /></Pressable>)}</Row>
        {listening && <Row gap={8} style={{ justifyContent: 'center', paddingVertical: 4 }}><Glyph name="mic" size={16} color={c.accent} /><T size="sm" tone="accent" style={{ flexShrink: 1 }}>{rt('cook.listening')}</T></Row>}
      </View>

      <Row flex style={{ alignItems: 'stretch' }}>
        <GestureDetector gesture={pan}>
          <View style={{ flex: 1 }} collapsable={false}>
            <Animated.View key={page} entering={back === null ? undefined : (back ? FadeInLeft : FadeInRight).duration(D3).easing(EASE)} style={{ flex: 1 }}>
              <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: m, paddingVertical: 20, width: '100%', maxWidth: 820, alignSelf: 'center' }}>
                {page === 0 && (
                  <Col gap={16}>
                    <Row gap={16} top><RecipeImage src={r.image} title={r.title} recipe={r as Recipe} style={{ width: 112, height: 112, borderRadius: rad.md }} eager /><Col flex gap={4}><T size="xl" serif w={500} accessibilityRole="header">{rt('cook.prepareTitle')}</T><T size="sm" tone="ink2">{rt('cook.prepareHint')}</T></Col></Row>
                    {r.servings ? <Row between><T>{rt('recipe.servings')}</T><Portions value={servings} onChange={setServings} /></Row> : null}
                    {all}
                  </Col>
                )}
                {step && (
                  <Col gap={20} style={{ flexGrow: 1, justifyContent: 'center' }} accessibilityLiveRegion="polite">
                    <Col gap={4}>{!!step.section && <T tone="ink2">{step.section}</T>}<T size="3xl" serif w={500} tone="accent" num>{step.number}</T></Col>
                    <StepText text={step.text} ingredients={ings} factor={factor} system={prefs.units} timerLabel={r.title} recipeId={r.id} step={step.number} size={step.text.length > 420 ? 'lg' : 'xl'} serif />
                    {photos.filter((p) => p.step === step.number).map((p) => <Image key={p.id} source={imageSource(p.url)} style={{ width: '100%', aspectRatio: 1.5, borderRadius: rad.md }} contentFit="cover" />)}
                    {idx.length > 0 && (
                      <Row wrap gap={10} accessibilityLabel={rt('cook.forThisStep')}>
                        {idx.map((i) => { const f = formatIngredient(ings[i], { factor, system: prefs.units, lang: lang() }); const on = mise.has(i); return <Press key={i} onPress={() => toggle(i)} accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingLeft: 6, paddingRight: 14, borderRadius: rad.md, backgroundColor: c.raised, opacity: on ? 0.5 : 1 }}><IngPhoto name={ings[i].name} size={44} /><View style={{ flexShrink: 1 }}>{!!f.quantity && <T w={500} num>{f.quantity}</T>}<T size="sm" tone="ink2" strike={on}>{f.name.replace(/\[\[|\]\]/g, '')}</T></View></Press>; })}
                      </Row>
                    )}
                    {!!after && <T size="sm" tone="ink2">{rt('cook.nextSection', { s: after })}</T>}
                  </Col>
                )}
                {page > steps.length && <Finish r={r} servings={r.servings ? servings : null} open={open} onExit={leave} />}
              </ScrollView>
            </Animated.View>
          </View>
        </GestureDetector>
        {showIngs && wide && page > 0 && <ScrollView style={{ width: 360, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: c.rule }} contentContainerStyle={{ padding: 20 }}><T w={500}>{rt('recipe.ingredients')}</T>{all}</ScrollView>}
      </Row>
      <TimerDock inCook onJump={turn} recipeId={r.id} />
      <Row gap={12} style={{ paddingHorizontal: m, paddingTop: 12, paddingBottom: inset.bottom + 12, borderTopWidth: 1, borderTopColor: c.rule }}>
        <Button variant="quiet" disabled={page === 0} onPress={() => by(-1)}>{rt('cook.prev')}</Button>
        <View style={{ flex: 1 }}><Button variant="primary" full onPress={() => (page >= total - 1 ? leave() : by(1))}>{page === 0 ? rt('cook.begin') : page === steps.length ? rt('cook.toFinish') : page > steps.length ? rt('cook.close') : rt('cook.next')}</Button></View>
      </Row>
      <Sheet open={showIngs && !(wide && page > 0)} onClose={() => setShowIngs(false)} title={rt('cook.allIngredients')} room="herd">{all}</Sheet>
    </View>
  );
}
function Finish({ r, servings, open, onExit }: { r: Cookable; servings: number | null; open?: boolean; onExit: () => void }) {
  const [rating, setRating] = useState(r.rating ?? 0);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await post(`/api/recipes/${r.id}/cooked`, { servings, note: note.trim(), rating: rating || undefined }); patchLocal(r.id!, { cookedCount: (r.cookedCount ?? 0) + 1, lastCookedAt: Date.now(), rating: rating || r.rating }); buzz.done(); setSaved(true); setTimeout(onExit, 900); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Col gap={20} style={{ flexGrow: 1, justifyContent: 'center' }}>
      <T size="2xl" serif w={500} accessibilityRole="header">{rt('cook.enjoy')}</T>
      {open || !r.id ? <T tone="ink2">{rt('cook.enjoyPublic')}</T> : saved ? <T>{rt('cooked.saved')}</T> : (
        <><T tone="ink2">{rt('cook.logHint')}</T><Stars value={rating} onChange={setRating} size={34} /><Input multiline value={note} onChangeText={setNote} placeholder={rt('cooked.notePlaceholder')} accessibilityLabel={rt('cooked.note')} style={{ minHeight: 72 }} /><Button icon="check" busy={busy} onPress={save}>{rt('cooked.save')}</Button></>
      )}
    </Col>
  );
}
