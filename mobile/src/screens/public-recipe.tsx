// Geteiltes Rezept (/r/…): ohne Konto lesbar, skalierbar, mit Kochmodus.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Linking, View, useWindowDimensions } from 'react-native';
import { errorToast, toast, useStore } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { createRecipe } from '@web/recipes/data';
import { parseIngredient } from '@shared/recipe/ingredient';
import { structureSteps } from '@shared/recipe/steps';
import { NUTRITION_KEYS, hostName, totalTime } from '@shared/recipe/model';
import { nutritionLabels } from '@shared/recipe/export';
import { safeHttpUrl } from '@shared/safe-url';
import { OfflineError, publicFetch } from '@/platform/api';
import { fetchImage } from '@/platform/image';
import { useTheme } from '@/theme';
import { t } from '@web/i18n';
import { L } from '@/features/text';
import { go } from '@/features/nav';
import { Button, Col, Empty, Header, IconButton, Link, Row, Screen, SectionTitle, Spinner, T, buzz } from '@/ui';
import { CookMode, type Cookable } from './cook';
import { IngredientList, Portions, useScale } from './recipe';
import { RecipeImage } from './recipe-image';
import { StepText, lang, mins } from './recipe-parts';
import { sharePdf, slug } from './recipe-share';
import { TimerDock } from './timer-dock';

export default function PublicRecipe({ server, token }: { server: string; token: string }) {
  const { r: rad } = useTheme();
  const wide = useWindowDimensions().width >= 900;
  const me = useStore((s) => s.me);
  const [d, setD] = useState<{ recipe: Cookable & { sharedBy: string | null }; instance: string } | null>(null);
  const [err, setErr] = useState<'gone' | 'net' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [cook, setCook] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Set<number>>(new Set());
  useEffect(() => { publicFetch(`${server}/api/public/recipes/${encodeURIComponent(token)}`).then((x) => { const abs = x.recipe.image?.startsWith('/') ? server + x.recipe.image : x.recipe.image; setD({ ...x, recipe: { ...x.recipe, image: abs } }); }).catch((e) => setErr(e instanceof OfflineError || (e as { status?: number }).status! >= 500 ? 'net' : 'gone')); }, [server, token, attempt]);
  const r = d?.recipe;
  const sc = useScale(r ? { servings: r.servings, id: token } : { servings: null });
  const ings = useMemo(() => r?.ingredients.map(parseIngredient) ?? [], [r]);
  const steps = useMemo(() => (r ? structureSteps(r.steps) : []), [r]);
  if (err === 'net') return <Screen><Header title="" back="/" /><Empty icon="basket" title={L('Gerade nicht erreichbar', 'Not reachable right now')} action={<Button onPress={() => { setErr(null); setAttempt(attempt + 1); }}>{t('common.retry')}</Button>}>{L('Prüf deine Verbindung und versuch es noch einmal.', 'Check your connection and try again.')}</Empty></Screen>;
  if (err) return <Screen><Header title="" back="/" /><Empty icon="book" title={rt('pub.gone')}>{rt('pub.goneHint')}</Empty></Screen>;
  if (!r) return <Screen room="book"><Spinner center /></Screen>;
  if (cook) return <CookMode r={r} factor={sc.factor} open onExit={() => setCook(false)} />;
  const link = `${server}/r/${token}`;
  const src = safeHttpUrl(r.sourceUrl);
  const total = totalTime(r);
  const cal = r.nutrition.calories;
  const facts = [r.prepMin ? `${rt('time.prep')} ${mins(r.prepMin)}` : '', r.cookMin ? `${rt('time.cook')} ${mins(r.cookMin)}` : '', total && total !== r.prepMin && total !== r.cookMin ? `${rt('time.total')} ${mins(total)}` : '', cal ? (/^\d+([.,]\d+)?$/.test(cal) ? `${cal} kcal` : cal) : ''].filter(Boolean).join(' · ');
  const nut = NUTRITION_KEYS.filter((k) => r.nutrition[k]);
  const save = async () => {
    setBusy(true);
    try {
      const { sharedBy, image, id: _i, ...rest } = r;
      const s = await createRecipe({ ...rest, sourceUrl: r.sourceUrl ?? link, sourceName: r.sourceName || (sharedBy ?? '') }, image ? (await fetchImage(image)) as never : r.imageUrl || null);
      buzz.done(); toast(rt('pub.saved')); go(`/recipes/${s.id}`, true);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const list = (
    <View style={wide ? { width: 360 } : undefined}>
      <SectionTitle>{rt('recipe.ingredients')}</SectionTitle>
      {r.servings ? <Row between style={{ paddingBottom: 8 }}><T>{rt('recipe.servings')}</T><Portions value={sc.servings} onChange={sc.setServings} /></Row> : r.yieldText ? <T tone="ink2">{r.yieldText}</T> : null}
      <IngredientList ings={ings} factor={sc.factor} system={sc.system} checked={done} onToggle={(i) => { const s = new Set(done); if (!s.delete(i)) s.add(i); setDone(s); }} />
    </View>
  );
  const text = (
    <View style={wide ? { flex: 1 } : undefined}>
      <SectionTitle>{rt('recipe.steps')}</SectionTitle>
      <Col gap={20}>{steps.map((s, i) => <Fragment key={i}>{!!s.section && s.section !== steps[i - 1]?.section && <T w={500}>{s.section}</T>}<Row gap={16} top><T serif size="lg" tone="ink3" num style={{ width: 24 }}>{s.number}</T><View style={{ flex: 1 }}><StepText text={s.text} ingredients={ings} factor={sc.factor} system={sc.system} timerLabel={r.title} /></View></Row></Fragment>)}</Col>
      {!!r.notes && <><SectionTitle>{rt('recipe.notes')}</SectionTitle><T selectable>{r.notes}</T></>}
      {nut.length > 0 && <><SectionTitle>{rt('recipe.nutrition')}</SectionTitle>{nut.map((k) => <Row key={k} between style={{ minHeight: 36 }}><T tone="ink2">{nutritionLabels(lang())[k]}</T><T num>{r.nutrition[k]}</T></Row>)}<T size="sm" tone="ink3">{rt('recipe.perServing')}</T></>}
      {src && <Row gap={8} style={{ paddingTop: 20 }}><T size="sm" tone="ink2">{rt('recipe.source')}:</T><Link size="sm" onPress={() => void Linking.openURL(src)}>{r.sourceName || hostName(src)}</Link></Row>}
    </View>
  );
  return (
    <>
      <Screen room="book" max={1000}>
        <Header title="" back="/" actions={<IconButton icon="share" label="PDF" onPress={() => void sharePdf([r], slug(r.title), { servings: r.servings ? sc.servings : null, system: sc.system, link }).catch(errorToast)} />} />
        <Col gap={16}>
          <RecipeImage src={r.image} title={r.title} recipe={{ id: token, title: r.title, ingredients: r.ingredients }} eager style={{ width: '100%', aspectRatio: wide ? 2 : 1.3, borderRadius: rad.img }} />
          <T size="sm" tone="ink2">{r.sharedBy ? rt('pub.sharedBy', { n: r.sharedBy, i: d!.instance }) : d!.instance}</T>
          <T size="3xl" serif w={500}>{r.title}</T>
          {!!r.description && <T tone="ink2">{r.description}</T>}
          {!!facts && <T size="sm" tone="ink2" num>{facts}</T>}
          <Row gap={8} wrap><Button variant="primary" icon="pot" onPress={() => setCook(true)}>{rt('pub.cook')}</Button>{me && <Button icon="plus" busy={busy} onPress={save}>{rt('pub.save')}</Button>}</Row>
          {wide ? <Row gap={48} top>{list}{text}</Row> : <>{list}{text}</>}
        </Col>
      </Screen>
      <TimerDock />
    </>
  );
}
