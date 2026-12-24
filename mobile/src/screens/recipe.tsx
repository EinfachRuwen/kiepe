// Rezeptseite: großes Bild, Portionen und Einheiten umrechnen, Zutaten abhaken, Schritte mit Timern.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { errorToast, refreshList, toast, useStore } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { sessionGet, sessionRemove, sessionSet } from '@web/lib/storage';
import { aiAvailable, getLibrary, loadLibrary, patchLocal, rememberViewed, removeLocal, uploadExtraPhoto, useLibrary, usePrefs, type Recipe, type RecipeDetail, type RecipePhoto } from '@web/recipes/data';
import { needsBuying, usePantry } from '@web/recipes/pantry';
import { formatIngredient, isStaple, parseIngredient, type Ingredient } from '@shared/recipe/ingredient';
import { structureSteps } from '@shared/recipe/steps';
import { NUTRITION_KEYS, hostName, totalTime } from '@shared/recipe/model';
import { nutritionLabels } from '@shared/recipe/export';
import { safeHttpUrl } from '@shared/safe-url';
import type { UnitSystem } from '@shared/recipe/units';
import { copyOf, keep, del, get, patch, post } from '@/platform/api';
import { Room, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { pickPhotos, takePhoto } from '@/features/pick';
import { setEditorDraft } from '@/features/drafts';
import { Button, Check, Col, DateField, Empty, Field, Glyph, IconButton, IngPhoto, Input, Line, Link, Press, Row, SectionTitle, Segmented, Select, Sheet, Spinner, Stepper, T, buzz, confirm, goBack, isoDay, relTime, setDock, showDay, useMargin } from '@/ui';
import { ExtLinks } from './ext-links';
import { RecipeImage, imageSource } from './recipe-image';
import { Stars, StepText, lang, linked, mins } from './recipe-parts';
import { ShareSheet, printRecipe, sharePdf, slug } from './recipe-share';
import { StrikeText } from './tile';

/** Faktor aus Portionen bzw. freier Faktor bei Rezepten ohne Portionsangabe */
export function useScale(r: { servings: number | null; id?: string }) {
  const [prefs, setPrefs] = usePrefs();
  const [servings, setServings] = useState(r.servings ?? 1);
  const [free, setFree] = useState(1);
  useEffect(() => { setServings(r.servings ?? 1); setFree(1); }, [r.id, r.servings]);
  return {
    servings, factor: r.servings ? servings / r.servings : free, system: prefs.units,
    setSystem: (units: UnitSystem) => setPrefs({ units }), setServings: (n: number) => setServings(Math.max(1, n)),
    setFactor: (f: number) => (r.servings ? setServings(Math.max(0.25, Math.round(r.servings * f * 100) / 100)) : setFree(f)),
  };
}
type Scale = ReturnType<typeof useScale>;
const num = (n: number) => String(n).replace('.', lang() === 'de' ? ',' : '.');
export const Portions = ({ value, onChange }: { value: number; onChange: (n: number) => void }) => <Stepper label={rt('recipe.servings')} value={num(value)} minus={value > 1} onStep={(d) => onChange(Math.max(1, d > 0 ? Math.floor(value) + 1 : Math.ceil(value) - 1))} />;

export default function RecipeScreen({ id, k }: { id: string; k?: string }) {
  const lib = useLibrary();
  const cached = lib?.recipes.find((r) => r.id === id) ?? null;
  const [detail, setDetail] = useState<RecipeDetail | null>(() => { const d = copyOf<RecipeDetail>(`/api/recipes/${id}`); return d ? { ...d, recipe: cached ?? d.recipe } : null; });
  const [failed, setFailed] = useState(false);
  const load = () => get<RecipeDetail>(`/api/recipes/${id}`).then((d) => { setDetail(keep<RecipeDetail | null>(d)); patchLocal(id, d.recipe); }).catch((e) => { if (!cached || e?.status === 404) setFailed(true); });
  useEffect(() => {
    setFailed(false);
    if (!k) { void load(); rememberViewed(id); return; }
    // Kiepe-Link (?k=…): öffnen, wenn schon da, sonst ins eigene Kochbuch übernehmen
    void post<{ id: string; imported: boolean; existing?: boolean; cookbook?: string }>(`/api/recipes/${id}/open-link`, { k }).then(async (res) => {
      if (res.imported) { await loadLibrary(true).catch(() => undefined); toast(rt('share.kiepeLinkImported', { book: res.cookbook ?? '' })); } else if (res.existing) toast(rt('share.kiepeLinkExisting'));
      go(`/recipes/${res.id}`, true);
    }).catch((e) => { setFailed(true); errorToast(e); });
  }, [id, k]);
  const r = (detail?.recipe.id === id ? detail.recipe : null) ?? cached;
  return <Room name="book">{r && !(failed && !cached) ? <RecipeView key={r.id} r={r} detail={detail} reload={() => void load()} /> : <Missing failed={failed} />}</Room>;
}
function Missing({ failed }: { failed: boolean }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: inset.top }}><View style={{ padding: 10 }}><IconButton icon="back" label={rt('recipe.backToLib')} onPress={() => goBack('/recipes')} /></View>{failed ? <Empty photo="basil" title={rt('recipe.notFound')} action={<Button onPress={() => go('/recipes')}>{rt('recipe.backToLib')}</Button>} /> : <Spinner center />}</View>;
}

type SheetName = 'list' | 'plan' | 'share' | 'more' | 'cooked' | 'scale' | 'move' | 'folders';
const A = Animated.View;

function RecipeView({ r, detail, reload }: { r: Recipe; detail: RecipeDetail | null; reload: () => void }) {
  const { c, r: rad } = useTheme();
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const m = useMargin();
  const wide = width >= 900;
  const heroH = Math.round(Math.min(width * (wide ? 0.42 : 0.92), height * 0.52));
  const sc = useScale(r);
  const lib = getLibrary();
  const role = detail?.role ?? lib?.cookbooks.find((b) => b.id === r.cookbookId)?.role ?? 'viewer';
  const canEdit = role !== 'viewer';
  const ings = useMemo(() => r.ingredients.map(parseIngredient), [r.ingredients]);
  const steps = useMemo(() => structureSteps(r.steps), [r.steps]);
  const [checked, setChecked] = useState<Set<number>>(() => { try { return new Set(JSON.parse(sessionGet(`kiepe.mise.${r.id}`) ?? '[]')); } catch { return new Set(); } });
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [scaleIng, setScaleIng] = useState<number | null>(null);
  const [photo, setPhoto] = useState<{ step?: number } | null>(null);
  const [zoom, setZoom] = useState<RecipePhoto | null>(null);
  const [ai, setAi] = useState(false);
  const inPantry = usePantry();
  const me = useStore((s) => s.me);
  useEffect(() => { void aiAvailable().then(setAi); setDock(76); return () => setDock(0); }, []);
  const photos = detail?.photos ?? [];
  const gallery = photos.filter((p) => !p.step);
  const book = (lib?.cookbooks.length ?? 0) > 1 ? lib?.cookbooks.find((b) => b.id === r.cookbookId) : undefined;
  const folders = lib?.folders.filter((f) => r.folderIds.includes(f.id)) ?? [];
  const nut = NUTRITION_KEYS.filter((x) => r.nutrition[x]);
  const src = safeHttpUrl(r.sourceUrl);
  const tTotal = totalTime(r);
  const real = ings.filter((g) => !g.section);
  const have = real.filter((g) => inPantry(g)).length;
  const missing = ings.filter((g) => needsBuying(g, inPantry)).length;
  const close = () => setSheet(null);
  const toggle = (i: number) => { buzz.tap(); const s = new Set(checked); if (!s.delete(i)) s.add(i); setChecked(s); sessionSet(`kiepe.mise.${r.id}`, JSON.stringify([...s])); };
  const setField = async (p: Partial<Recipe>) => { const old = Object.fromEntries(Object.keys(p).map((x) => [x, (r as any)[x]])); patchLocal(r.id, p); try { await patch(`/api/recipes/${r.id}`, p); reload(); } catch (e) { patchLocal(r.id, old); errorToast(e); } };
  const act = (f: () => Promise<unknown>) => async () => { close(); try { await f(); } catch (e) { errorToast(e); } };
  const nutrition = act(async () => { const res = await post<{ nutrition: Recipe['nutrition'] }>(`/api/recipes/${r.id}/nutrition`, {}); patchLocal(r.id, { nutrition: res.nutrition }); reload(); toast(rt('ai.nutritionDone')); });
  const upload = async (from: 'camera' | 'library') => {
    const step = photo?.step;
    setPhoto(null);
    try {
      const files = from === 'camera' ? [await takePhoto()] : await pickPhotos(!step);
      for (const f of files) if (f && !(await uploadExtraPhoto(r.id, f as any, step))) toast(L('Dieses Bild lässt sich nicht lesen.', 'This image cannot be read.'));
      if (files.length) reload();
    } catch (e) { errorToast(e); }
  };
  const pdf = { servings: r.servings ? sc.servings : null, system: sc.system, link: detail?.shareUrl ?? null };
  const facts = [r.prepMin ? `${rt('time.prep')} ${mins(r.prepMin)}` : '', r.cookMin ? `${rt('time.cook')} ${mins(r.cookMin)}` : '', !r.prepMin && !r.cookMin && tTotal ? `${rt('time.total')} ${mins(tTotal)}` : ''].filter(Boolean).join(' · ');

  // Kopf: Bild wächst beim Ziehen, wandert beim Scrollen langsamer, die Leiste wird undurchsichtig
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { y.value = e.contentOffset.y; });
  const hero = useAnimatedStyle(() => ({ transform: [{ translateY: y.value < 0 ? y.value / 2 : y.value * 0.3 }, { scale: y.value < 0 ? 1 - y.value / heroH : 1 }] }));
  const bar = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [heroH - inset.top - 110, heroH - inset.top - 60], [0, 1], 'clamp') }));
  const round = { width: 44, height: 44, borderRadius: 22, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' } as const;
  const icon = (name: string, label: string, onPress: () => void, on?: boolean) => <Press onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: on }} style={round}><Glyph name={name} size={22} color={on ? c.accent : c.ink} /></Press>;

  const ingredients = (
    <Section title={rt('recipe.ingredients')} n={real.length || undefined}>
      {real.length > 0 && <Row between gap={8} wrap style={{ minHeight: 44 }}><Link onPress={() => setSheet('list')}>{missing > 0 ? rt('recipe.missingToList', { n: missing }) : rt('recipe.allToList')}</Link>{checked.size > 0 && <Link tone="ink2" size="sm" onPress={() => { setChecked(new Set()); sessionRemove(`kiepe.mise.${r.id}`); }}>{rt('recipe.uncheckAll')}</Link>}</Row>}
      {have > 0 && <T size="sm" tone="ink2" num>{rt('pantry.sum', { n: have, total: real.length })}</T>}
      <IngredientList ings={ings} factor={sc.factor} system={sc.system} checked={checked} onToggle={toggle} onScaleBy={setScaleIng} inPantry={inPantry} />
    </Section>
  );
  const method = (
    <Section title={rt('recipe.steps')}>
      {!steps.length ? <T tone="ink2">{rt('recipe.noSteps')}</T> : steps.map((s, i) => (
        <View key={i}>
          {s.section && s.section !== steps[i - 1]?.section && <T w={500} size="lg" serif style={{ marginTop: 16 }}>{s.section}</T>}
          <Row gap={16} top style={{ paddingVertical: 12 }}>
            <T size="xl" serif w={500} tone="accent" num style={{ width: 28 }}>{s.number}</T>
            <Col flex gap={10} style={{ paddingTop: 4 }}>
              <StepText text={s.text} ingredients={ings} factor={sc.factor} system={sc.system} timerLabel={r.title} recipeId={r.id} step={s.number} />
              {photos.filter((p) => p.step === s.number).map((p) => <Pressable key={p.id} accessibilityLabel={rt('photos.stepAlt', { n: s.number })} onPress={() => setZoom(p)}><Image source={imageSource(p.url)} style={{ width: '100%', aspectRatio: 1.5, borderRadius: rad.md, backgroundColor: c.sunk }} contentFit="cover" transition={120} /></Pressable>)}
            </Col>
            {canEdit && <IconButton icon="camera" size={18} color={c.ink3} label={rt('photos.addStep', { n: s.number })} onPress={() => setPhoto({ step: s.number })} />}
          </Row>
        </View>
      ))}
    </Section>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingBottom: inset.bottom + 120 }}>
        <View style={{ height: heroH, overflow: 'visible' }}><A style={[StyleSheet.absoluteFill, hero]}><RecipeImage src={r.image} title={r.title} recipe={r} style={{ width: '100%', height: '100%' }} eager /></A></View>
        <View style={{ backgroundColor: c.paper, borderTopLeftRadius: rad.lg, borderTopRightRadius: rad.lg, marginTop: -rad.lg, paddingTop: 24, paddingHorizontal: m, width: '100%' }}>
          <View style={{ width: '100%', maxWidth: wide ? 1120 : 720, alignSelf: 'center', gap: 12 }}>
            {r.tags.length > 0 && <Row gap={6} wrap>{r.tags.slice(0, 3).map((x, i) => <Row key={x} gap={6}>{i > 0 && <T size="sm" tone="ink3">·</T>}<Link size="sm" onPress={() => go(`/recipes?q=${encodeURIComponent(`tag:${x}`)}`)}>{x}</Link></Row>)}</Row>}
            <T size="2xl" serif w={500} accessibilityRole="header">{r.title}</T>
            {!!r.description && <T tone="ink2">{r.description}</T>}
            <Row gap={16} wrap between>
              {!!facts && <T size="sm" tone="ink2" num>{facts}</T>}
              <Row gap={4} style={{ marginLeft: r.servings ? -10 : 0 }}>
                {r.servings ? <><Portions value={sc.servings} onChange={sc.setServings} /><T size="sm" tone="ink2">{rt('recipe.servings')}</T></> : !!r.yieldText && <T size="sm" tone="ink2">{r.yieldText}</T>}
                <IconButton icon="scale" label={rt('scale.more')} onPress={() => setSheet('scale')} />
              </Row>
            </Row>
            <View style={wide ? { flexDirection: 'row', gap: 56, alignItems: 'flex-start' } : undefined}>
              <View style={wide ? { width: 380 } : undefined}>{ingredients}</View>
              <View style={wide ? { flex: 1 } : undefined}>
                {method}
                {(r.rating > 0 || canEdit || r.cookedCount > 0) && <Row gap={16} wrap style={{ marginTop: 24 }}><Stars value={r.rating} onChange={canEdit ? (v) => void setField({ rating: v }) : undefined} size={24} />{r.cookedCount > 0 && <T size="sm" tone="ink2" num>{rt('recipe.cookedTimes', { n: r.cookedCount })}{r.lastCookedAt ? ` · ${relTime(r.lastCookedAt)}` : ''}</T>}</Row>}
                {(gallery.length > 0 || canEdit) && (
                  <Section title={rt('photos.gallery')}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingTop: 12 }}>
                      {gallery.map((p) => <Pressable key={p.id} onPress={() => setZoom(p)} accessibilityLabel={rt('photos.gallery')}><Image source={imageSource(p.url)} style={{ width: 148, height: 148, borderRadius: rad.md, backgroundColor: c.sunk }} contentFit="cover" transition={120} /></Pressable>)}
                      {canEdit && photos.length < 40 && <Press onPress={() => setPhoto({})} accessibilityLabel={rt('photos.add')} style={{ width: 148, height: gallery.length ? 148 : 88, borderRadius: rad.md, backgroundColor: c.sunk, alignItems: 'center', justifyContent: 'center', gap: 6 }}><Glyph name="camera" size={24} color={c.ink2} /><T size="sm" tone="ink2">{rt('photos.add')}</T></Press>}
                    </ScrollView>
                  </Section>
                )}
                {!!r.notes && <Section title={rt('recipe.notes')}><Col gap={12} style={{ paddingTop: 12 }}>{r.notes.split(/\n{2,}/).map((p, i) => <T key={i} selectable>{linkify(p)}</T>)}</Col></Section>}
                {nut.length > 0 ? <Section title={rt('recipe.nutrition')}><Col style={{ paddingTop: 4 }}>{nut.map((x) => <Row key={x} between style={{ minHeight: 36 }}><T size="sm" tone="ink2">{nutritionLabels(lang())[x]}</T><T size="sm" w={500} num>{r.nutrition[x]}</T></Row>)}<T size="xs" tone="ink3">{rt('recipe.perServing')}</T></Col></Section>
                  : ai && canEdit && <Button icon="sparkles" style={{ alignSelf: 'flex-start', marginTop: 24 }} onPress={nutrition}>{rt('ai.nutrition')}</Button>}
                {(detail?.cooks.length ?? 0) > 0 && <Section title={rt('recipe.history')} n={detail!.cooks.length}>{detail!.cooks.map((x) => <Line key={x.id} title={showDay(isoDay(new Date(x.at)), { day: 'numeric', month: 'short', year: 'numeric' })} sub={x.note || (x.by ? rt('recipe.cookedBy', { n: x.by }) : '')} end={canEdit ? <IconButton icon="close" size={18} label={rt('common.remove')} onPress={act(async () => { await del(`/api/recipes/${r.id}/cooked/${x.id}`); reload(); })} /> : undefined} />)}</Section>}
                <Comments recipeId={r.id} comments={detail?.comments ?? []} meId={me?.id} owner={role === 'owner'} onChange={reload} />
                <Col gap={4} style={{ marginTop: 24 }}>
                  {(book || folders.length > 0) && <T size="sm" tone="ink2">{[book ? `${rt('recipe.where')} ${book.name}` : '', folders.map((f) => f.name).join(', ')].filter(Boolean).join(' · ')}</T>}
                  {src ? <T size="sm" tone="ink2">{rt('recipe.source')}: <T inherit tone="accent" onPress={() => void Linking.openURL(src).catch(errorToast)}>{r.sourceName || hostName(src)}</T>{r.author ? ` · ${r.author}` : ''}</T> : !!r.sourceName && <T size="sm" tone="ink2">{rt('recipe.source')}: {r.sourceName}</T>}
                </Col>
                <Button icon="pot" variant="quiet" style={{ alignSelf: 'flex-start', marginTop: 16, marginLeft: -12 }} onPress={() => setSheet('cooked')}>{rt('cooked.mark')}</Button>
              </View>
            </View>
          </View>
        </View>
      </Animated.ScrollView>

      <View style={{ position: 'absolute', top: 0, left: 0, right: 0 }} pointerEvents="box-none">
        <A pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.paper, borderBottomWidth: 1, borderBottomColor: c.rule }, bar]} />
        <Row between gap={8} style={{ paddingTop: inset.top + 6, paddingBottom: 6, paddingHorizontal: 12 }}>
          {icon('back', rt('recipe.backToLib'), () => goBack('/recipes'))}
          <A style={[{ flex: 1 }, bar]} pointerEvents="none"><T serif w={500} lines={1}>{r.title}</T></A>
          <Row gap={8}>
            {canEdit && icon('heart', rt(r.favorite ? 'recipe.unfav' : 'recipe.fav'), () => { buzz.light(); void setField({ favorite: !r.favorite }); }, r.favorite)}
            {icon('share', rt('share.title'), () => setSheet('share'))}
            {icon('more', rt('common.more'), () => setSheet('more'))}
          </Row>
        </Row>
      </View>
      <Row gap={12} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: m, paddingTop: 12, paddingBottom: inset.bottom + 12, backgroundColor: c.raised, borderTopWidth: 1, borderTopColor: c.rule }}>
        <Button icon="calendar" onPress={() => setSheet('plan')} label={rt('recipe.plan')}>{rt('recipe.plan')}</Button>
        <View style={{ flex: 1 }}><Button variant="primary" full disabled={!steps.length && !ings.length} onPress={() => go(`/recipes/${r.id}/cook?f=${sc.factor}`)}>{rt('cook.start')}</Button></View>
      </Row>

      {sheet === 'list' && <ToListSheet r={r} ings={ings} servings={sc.servings} factor={sc.factor} inPantry={inPantry} onClose={close} />}
      {sheet === 'plan' && <PlanSheet r={r} servings={r.servings ? sc.servings : 2} onClose={close} />}
      {sheet === 'share' && <ShareSheet r={r} factor={sc.factor} servings={r.servings ? sc.servings : null} system={sc.system} canEdit={canEdit} shareUrl={detail?.shareUrl ?? null} onChanged={reload} onClose={close} />}
      {sheet === 'cooked' && <CookedSheet r={r} servings={r.servings ? sc.servings : null} onClose={close} onDone={reload} />}
      {sheet === 'scale' && <ScaleSheet r={r} sc={sc} onClose={close} />}
      {sheet === 'move' && <MoveSheet r={r} onClose={close} onDone={reload} />}
      {sheet === 'folders' && <FoldersSheet r={r} onClose={close} onDone={reload} />}
      {scaleIng !== null && <ScaleByIngredient ing={ings[scaleIng]} factor={sc.factor} onApply={(f) => { sc.setFactor(f); setScaleIng(null); }} onClose={() => setScaleIng(null)} />}
      <Sheet open={sheet === 'more'} onClose={close} title={r.title}>
        <Col>
          {canEdit && <Line lead="edit" title={rt('common.edit')} onPress={() => { close(); go(`/recipes/${r.id}/edit`); }} />}
          {canEdit && <Line lead="folder" title={rt('folder.choose')} onPress={() => setSheet('folders')} />}
          <Line lead="copy" title={rt('recipe.duplicate')} onPress={act(async () => { const res = await post<{ id: string }>(`/api/recipes/${r.id}/duplicate`, {}); await loadLibrary(true); go(`/recipes/${res.id}/edit`); })} />
          {canEdit && (lib?.cookbooks.length ?? 0) > 1 && <Line lead="move" title={rt('recipe.move')} onPress={() => setSheet('move')} />}
          <ExtLinks place="recipe" vars={{ 'recipe.id': r.id, 'recipe.title': r.title }} onOpen={close} />
          <Line lead="file" title={rt('recipe.pdf')} onPress={act(() => sharePdf([r], slug(r.title), pdf))} />
          <Line lead="printer" title={rt('share.print')} onPress={act(() => printRecipe(r, pdf))} />
          {ai && <Line lead="globe" title={rt('ai.translate')} onPress={act(async () => {
            toast(rt('ai.translating'));
            const to = lang() === 'de' && /\b(the|and|cup|tbsp|minutes)\b/i.test(r.steps.join(' ')) ? 'de' : lang() === 'de' ? 'en' : 'de';
            const res = await post<{ recipe: Partial<Recipe> }>(`/api/recipes/${r.id}/translate`, { lang: to });
            setEditorDraft({ data: res.recipe, image: r.image }); go('/recipes/new');
          })} />}
          {ai && canEdit && nut.length > 0 && <Line lead="sparkles" title={rt('ai.nutritionAgain')} onPress={nutrition} />}
          {canEdit && <Line lead="trash" tone="danger" title={rt('common.delete')} last onPress={async () => {
            if (!(await confirm(rt('recipe.deleteConfirm', { t: r.title }), { danger: true, ok: rt('common.delete') }))) return;
            await act(async () => { await del(`/api/recipes/${r.id}`); goBack('/recipes'); removeLocal(r.id); })();
          }} />}
        </Col>
      </Sheet>
      <Sheet open={!!photo} onClose={() => setPhoto(null)} title={photo?.step ? rt('photos.addStep', { n: photo.step }) : rt('photos.add')}>
        <Col><Line lead="camera" title={L('Foto aufnehmen', 'Take a photo')} onPress={() => void upload('camera')} /><Line lead="image" title={L('Aus der Mediathek', 'From your library')} last onPress={() => void upload('library')} /></Col>
      </Sheet>
      <Sheet open={!!zoom} onClose={() => setZoom(null)} title={zoom?.step ? rt('cook.step', { n: zoom.step }) : r.title} wide full footer={canEdit ? <Button variant="danger" icon="trash" onPress={async () => { const p = zoom!; setZoom(null); try { await del(`/api/recipe-photos/${p.id}`); reload(); } catch (e) { errorToast(e); } }}>{rt('common.remove')}</Button> : undefined}>
        {zoom && <ScrollView maximumZoomScale={4} minimumZoomScale={1} centerContent showsHorizontalScrollIndicator={false}><Image source={imageSource(zoom.url)} style={{ width: '100%', height: height * 0.6 }} contentFit="contain" /></ScrollView>}
      </Sheet>
    </View>
  );
}
const Section = ({ title, n, children }: { title: string; n?: number; children?: ReactNode }) => <View style={{ marginTop: 28 }}><SectionTitle n={n}>{title}</SectionTitle>{children}</View>;
const linkify = (p: string): ReactNode => p.split(/(https?:\/\/[^\s)]+)/g).map((x, i) => (/^https?:\/\//.test(x) && safeHttpUrl(x) ? <T key={i} inherit tone="accent" onPress={() => void Linking.openURL(x)}>{hostName(x)}</T> : linked(x)));

export function IngredientList({ ings, factor, system, checked, onToggle, onScaleBy, inPantry, photo = 40, highlight }: { ings: Ingredient[]; factor: number; system: UnitSystem; checked?: Set<number>; onToggle?: (i: number) => void; onScaleBy?: (i: number) => void; inPantry?: (g: Ingredient) => boolean; photo?: number; highlight?: Set<number> }) {
  const { c } = useTheme();
  return (
    <Col>
      {ings.map((ing, i) => {
        if (ing.section) return <T key={i} w={500} style={{ paddingTop: 20, paddingBottom: 4 }} accessibilityRole="header">{ing.section}</T>;
        const f = formatIngredient(ing, { factor, system, lang: lang() });
        const done = !!checked?.has(i);
        const name = f.name.replace(/\[\[|\]\]/g, '');
        return (
          <Row key={i} gap={12} style={{ minHeight: photo + 12, borderBottomWidth: 1, borderBottomColor: c.rule, backgroundColor: highlight?.has(i) ? c.sunk : undefined }}>
            <Pressable onPress={onToggle && (() => onToggle(i))} disabled={!onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={[f.quantity, name, f.note].filter(Boolean).join(' ')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
              <View style={{ opacity: done ? 0.4 : 1 }}><IngPhoto name={ing.name} size={photo} /></View>
              <Col flex>
                <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>{f.name.includes('[[') && !done ? <T>{linked(f.name)}</T> : <StrikeText done={done} tone={done ? 'ink3' : 'ink'}>{name}</StrikeText>}</View>
                {(!!f.note || inPantry?.(ing)) && <T size="sm" tone="ink2">{[f.note, inPantry?.(ing) ? rt('pantry.have') : ''].filter(Boolean).join(' · ')}</T>}
              </Col>
            </Pressable>
            {!!f.quantity && <Pressable onPress={onScaleBy && (() => onScaleBy(i))} disabled={!onScaleBy} accessibilityHint={onScaleBy ? rt('scale.byIngredient') : undefined} style={{ minHeight: 44, justifyContent: 'center', maxWidth: '38%' }}><T w={500} num right tone={done ? 'ink3' : 'ink'}>{f.quantity}</T></Pressable>}
          </Row>
        );
      })}
    </Col>
  );
}

function ScaleSheet({ r, sc, onClose }: { r: Recipe; sc: Scale; onClose: () => void }) {
  const { c, r: rad } = useTheme();
  return (
    <Sheet open onClose={onClose} title={rt('scale.title')}>
      {r.servings ? <Field label={rt('recipe.servings')}><Portions value={sc.servings} onChange={sc.setServings} /></Field> : null}
      <Field label={rt('scale.factor')}><Row gap={6} wrap>{([[0.25, '¼'], [0.5, '½'], [1, '1'], [1.5, '1½'], [2, '2'], [3, '3'], [4, '4']] as const).map(([f, s]) => { const on = Math.abs(sc.factor - f) < 1e-6; return <Press key={f} onPress={() => { buzz.tap(); sc.setFactor(f); }} accessibilityState={{ selected: on }} style={{ minWidth: 48, height: 48, borderRadius: rad.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.sunk }}><T w={500} num color={on ? c.accentInk : c.ink}>{s}×</T></Press>; })}</Row></Field>
      <Field label={rt('units.title')} hint={rt('units.hint')}><Segmented label={rt('units.title')} value={sc.system} onChange={sc.setSystem} options={[{ value: 'original', label: rt('units.original') }, { value: 'metric', label: rt('units.metric') }, { value: 'us', label: rt('units.us') }]} /></Field>
      <T size="sm" tone="ink2">{rt('scale.tip')}</T>
    </Sheet>
  );
}
function ScaleByIngredient({ ing, factor, onApply, onClose }: { ing: Ingredient; factor: number; onApply: (f: number) => void; onClose: () => void }) {
  const f = formatIngredient(ing, { factor, system: 'original', lang: lang() });
  const now = f.measure?.amount ?? (ing.amount ?? 1) * factor;
  const [v, setV] = useState(num(Math.round(now * 100) / 100));
  const unit = f.quantity.replace(/^[\d½¼¾⅓⅔⅛.,–\s-]+/, '');
  const n = parseFloat(v.replace(',', '.'));
  const ok = n > 0 && !!ing.amount;
  const apply = () => { if (ok) onApply((n / now) * factor); };
  return (
    <Sheet open onClose={onClose} title={rt('scale.byIngredient')} footer={<Button variant="primary" full disabled={!ok} onPress={apply}>{rt('scale.apply')}</Button>}>
      <T>{rt('scale.byIngredientHint', { name: ing.name })}</T>
      <Row gap={12}><Input value={v} onChangeText={setV} keyboardType="decimal-pad" autoFocus selectTextOnFocus accessibilityLabel={ing.name} onSubmitEditing={apply} style={{ width: 120 }} /><T style={{ flex: 1 }}>{unit} {ing.name}</T></Row>
    </Sheet>
  );
}
function ToListSheet({ r, ings, servings, factor, onClose, inPantry }: { r: Recipe; ings: Ingredient[]; servings: number; factor: number; onClose: () => void; inPantry: (g: Ingredient) => boolean }) {
  const all = useStore((s) => s.lists);
  const lists = all.filter((l) => l.kind === 'shopping' && l.role !== 'viewer');
  const mine = useStore((s) => s.me?.default_list_id);
  const [target, setTarget] = useState(() => lists.find((l) => l.id === mine)?.id ?? lists[0]?.id ?? '');
  const [sel, setSel] = useState(() => new Set(ings.map((g, i) => (needsBuying(g, inPantry) ? i : -1)).filter((i) => i >= 0)));
  const [busy, setBusy] = useState(false);
  const items = ings.map((g, i) => ({ g, i })).filter((x) => !x.g.section);
  const add = async () => {
    setBusy(true);
    try {
      // Ohne Portionsangabe trägt der Server die Mengen des Originals ein, dann gilt der Faktor nicht
      const res = await post<{ added: number }>(`/api/recipes/${r.id}/to-list`, { listId: target, servings: r.servings ? servings : null, only: [...sel] });
      buzz.done(); toast(rt('toList.done', { n: res.added, list: lists.find((l) => l.id === target)?.name ?? '' })); void refreshList(target); onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={rt('recipe.toList')} footer={lists.length ? <Button variant="primary" full busy={busy} disabled={!sel.size || !target} onPress={add}>{rt('toList.add', { n: sel.size })}</Button> : undefined}>
      {!lists.length ? <T>{rt('toList.noLists')}</T> : (
        <>
          <Field label={rt('toList.target')}><Select label={rt('toList.target')} value={target} onChange={setTarget} options={lists.map((l) => ({ value: l.id, label: l.name }))} /></Field>
          {factor !== 1 && r.servings ? <T size="sm" tone="ink2" num>{rt('toList.scaled', { f: num(Math.round(factor * 100) / 100) })}</T> : null}
          <Row gap={20}><Link onPress={() => setSel(new Set(items.map((x) => x.i)))}>{rt('lib.selectAll')}</Link><Link onPress={() => setSel(new Set())}>{rt('lib.selectNone')}</Link></Row>
          <Col>{items.map(({ g, i }) => {
            const f = formatIngredient(g, { factor: r.servings ? factor : 1, lang: lang() });
            const name = f.name.replace(/\[\[|\]\]/g, '');
            const note = inPantry(g) ? rt('pantry.have') : isStaple(g) ? rt('toList.staple') : '';
            return <Check key={i} checked={sel.has(i)} label={`${f.quantity} ${name}`} onChange={() => { const s = new Set(sel); if (!s.delete(i)) s.add(i); setSel(s); }}><Row gap={12}><IngPhoto name={g.name} size={36} /><Col flex><T>{name}</T>{!!note && <T size="sm" tone="ink2">{note}</T>}</Col><T w={500} num>{f.quantity}</T></Row></Check>;
          })}</Col>
        </>
      )}
    </Sheet>
  );
}
type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export function PlanSheet({ r, servings, onClose, onDone }: { r: Recipe; servings: number; onClose: () => void; onDone?: () => void }) {
  const { c, r: rad } = useTheme();
  const days = Array.from({ length: 10 }, (_, i) => isoDay(new Date(new Date().setHours(12, 0, 0, 0) + i * 864e5)));
  const [day, setDay] = useState(days[0]);
  const [slot, setSlot] = useState<Slot>('dinner');
  const [n, setN] = useState(servings);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await post('/api/mealplan', { day, slot, recipeId: r.id, servings: n }); buzz.done(); toast(rt('plan.added')); onDone?.(); onClose(); } catch (e) { errorToast(e); } finally { setBusy(false); } };
  return (
    <Sheet open onClose={onClose} title={rt('recipe.plan')} footer={<Button variant="primary" full busy={busy} onPress={save}>{rt('recipe.plan')}</Button>}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
        {days.map((d, i) => { const on = d === day; return <Press key={d} onPress={() => { buzz.tap(); setDay(d); }} accessibilityState={{ selected: on }} accessibilityLabel={showDay(d)} style={{ width: 68, height: 72, borderRadius: rad.md, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.sunk }}><T size="xs" color={on ? c.accentInk : c.ink2}>{i === 0 ? rt('plan.today') : i === 1 ? rt('plan.tomorrow') : showDay(d, { weekday: 'short' })}</T><T size="lg" w={500} num color={on ? c.accentInk : c.ink}>{Number(d.slice(8))}</T></Press>; })}
      </ScrollView>
      <Field label={rt('plan.otherDay')}><DateField label={rt('plan.otherDay')} value={day} onChange={(d) => d && setDay(d)} clearable={false} /></Field>
      <Segmented label={rt('plan.slot')} value={slot} onChange={setSlot} options={(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((s) => ({ value: s, label: rt(`slot.${s}`) }))} />
      <Row between><T>{rt('recipe.servings')}</T><Portions value={n} onChange={setN} /></Row>
    </Sheet>
  );
}
export function CookedSheet({ r, servings, onClose, onDone }: { r: Recipe; servings: number | null; onClose: () => void; onDone?: () => void }) {
  const [note, setNote] = useState('');
  const [rating, setRating] = useState(r.rating);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await post(`/api/recipes/${r.id}/cooked`, { servings, note: note.trim(), rating: rating || undefined }); patchLocal(r.id, { cookedCount: r.cookedCount + 1, lastCookedAt: Date.now(), rating: rating || r.rating }); buzz.done(); toast(rt('cooked.saved')); onDone?.(); onClose(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={rt('cooked.title')} footer={<Button variant="primary" full busy={busy} onPress={save}>{rt('cooked.save')}</Button>}>
      <Field label={rt('rating.title')}><Stars value={rating} onChange={setRating} size={28} /></Field>
      <Field label={rt('cooked.note')} hint={rt('cooked.noteHint')}><Input multiline value={note} onChangeText={setNote} maxLength={1000} style={{ minHeight: 88 }} /></Field>
    </Sheet>
  );
}
function MoveSheet({ r, onClose, onDone }: { r: Recipe; onClose: () => void; onDone: () => void }) {
  const books = (getLibrary()?.cookbooks ?? []).filter((b) => b.role !== 'viewer' && b.id !== r.cookbookId);
  return <Sheet open onClose={onClose} title={rt('recipe.move')}><Col>{books.map((b) => <Line key={b.id} lead={b.memberCount > 1 ? 'users' : 'book'} title={b.name} onPress={async () => { try { await post(`/api/recipes/${r.id}/move`, { cookbookId: b.id }); await loadLibrary(true); onDone(); onClose(); toast(rt('recipe.moved', { b: b.name })); } catch (e) { errorToast(e); } }} />)}</Col></Sheet>;
}
function FoldersSheet({ r, onClose, onDone }: { r: Recipe; onClose: () => void; onDone: () => void }) {
  const folders = (useLibrary()?.folders ?? []).filter((f) => f.cookbookId === r.cookbookId && !f.rule);
  const [sel, setSel] = useState(new Set(r.folderIds));
  const [name, setName] = useState('');
  const add = async () => { if (!name.trim()) return; try { const res = await post<{ id: string }>('/api/recipe-folders', { name: name.trim(), cookbookId: r.cookbookId }); await loadLibrary(true); setSel(new Set([...sel, res.id])); setName(''); } catch (e) { errorToast(e); } };
  return (
    <Sheet open onClose={onClose} title={rt('folder.choose')} footer={<Button variant="primary" full onPress={async () => { try { await patch(`/api/recipes/${r.id}`, { folderIds: [...sel] }); patchLocal(r.id, { folderIds: [...sel] }); await loadLibrary(true); onDone(); onClose(); } catch (e) { errorToast(e); } }}>{rt('common.save')}</Button>}>
      <Col>{folders.map((f) => <Check key={f.id} checked={sel.has(f.id)} label={f.name} onChange={() => { const s = new Set(sel); if (!s.delete(f.id)) s.add(f.id); setSel(s); }}><T>{f.name}</T></Check>)}</Col>
      <Row gap={8}><Input value={name} onChangeText={setName} placeholder={rt('folder.newName')} accessibilityLabel={rt('folder.newName')} onSubmitEditing={add} style={{ flex: 1 }} /><Button icon="plus" disabled={!name.trim()} onPress={add}>{rt('common.add')}</Button></Row>
    </Sheet>
  );
}
function Comments({ recipeId, comments, meId, owner, onChange }: { recipeId: string; comments: NonNullable<RecipeDetail['comments']>; meId?: string; owner: boolean; onChange: () => void }) {
  const [text, setText] = useState('');
  const send = async () => { const v = text.trim(); if (!v) return; try { await post(`/api/recipes/${recipeId}/comments`, { text: v }); setText(''); onChange(); } catch (e) { errorToast(e); } };
  return (
    <Section title={rt('comments.title')} n={comments.length || undefined}>
      <Col gap={16} style={{ paddingTop: 12 }}>
        {comments.map((x) => <Col key={x.id} gap={2}><Row between><T size="sm" tone="ink2">{x.by ?? '–'} · {relTime(x.at)}</T>{(x.userId === meId || owner) && <Link size="sm" onPress={async () => { try { await del(`/api/recipe-comments/${x.id}`); onChange(); } catch (e) { errorToast(e); } }}>{rt('common.delete')}</Link>}</Row><T selectable>{x.text}</T></Col>)}
        <Row gap={8}><Input value={text} onChangeText={setText} maxLength={2000} placeholder={rt('comments.placeholder')} accessibilityLabel={rt('comments.title')} onSubmitEditing={send} returnKeyType="send" style={{ flex: 1 }} />{!!text.trim() && <Button onPress={send}>{rt('comments.send')}</Button>}</Row>
      </Col>
    </Section>
  );
}
