import { memo } from 'react';
import { View } from 'react-native';
import { rt } from '@web/recipes/i18n';
import type { QuickFilter } from '@web/recipes/filters';
import type { Recipe } from '@web/recipes/data';
import { totalTime } from '@shared/recipe/model';
import type { Availability } from '@shared/recipe/suggest';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { Col, Glyph, Press, Row, T, relTime } from '@/ui';
import { RecipeImage } from './recipe-image';
import { mins } from './recipe-parts';

/** „Alles da“, „Dir fehlt nur Sahne“, „3 fehlen“ */
export function availNote(av?: Availability): string {
  if (!av) return '';
  const m = av.missing;
  return !m.length ? rt('cook.all') : m.length === 1 ? rt('cook.one', { a: m[0] }) : m.length === 2 ? rt('cook.two', { a: m[0], b: m[1] }) : rt('cook.n', { n: m.length });
}
/** Cover: Foto oder Mise en place, Titel in Vollkorn, darunter eine Zeile. */
export const RecipeCard = memo(function RecipeCard({ r, quick, note, list, selecting, selected, onSelect, onLong }: { r: Recipe; quick?: QuickFilter; note?: string; list?: boolean; selecting?: boolean; selected?: boolean; onSelect?: (id: string) => void; onLong?: (id: string) => void }) {
  const { c, r: rad } = useTheme();
  const time = totalTime(r);
  const meta = [note || (quick === 'old' ? (r.lastCookedAt ? relTime(r.lastCookedAt) : '') : r.sourceName || r.tags[0] || (r.cookedCount > 0 ? rt('lib.timesCooked', { n: r.cookedCount }) : '')), time ? mins(time) : ''].filter(Boolean).join(' · ');
  const open = () => (selecting ? onSelect?.(r.id) : go(`/recipes/${r.id}`));
  const mark = selecting && <View style={{ position: 'absolute', top: 8, left: 8, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.accent : c.raised, borderWidth: selected ? 0 : 1, borderColor: c.rule }}>{selected && <Glyph name="check" size={18} color={c.accentInk} />}</View>;
  const fav = r.favorite && <View accessibilityLabel={rt('coll.fav')} style={{ position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised }}><Glyph name="heart" size={15} color={c.accent} /></View>;
  const press = { onPress: open, onLongPress: onLong && (() => onLong(r.id)), accessibilityLabel: [r.title, meta].filter(Boolean).join(', '), accessibilityState: { selected } };
  if (list) {
    return (
      <Press {...press}><Row gap={16} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.rule }}>
        <View><RecipeImage src={r.image} title={r.title} recipe={r} style={{ width: 88, height: 66, borderRadius: rad.sm }} />{mark}</View>
        <Col flex><T serif w={500} lines={2}>{r.title}</T>{!!meta && <T size="sm" tone="ink2" lines={1} num>{meta}</T>}</Col>{r.favorite && <Glyph name="heart" size={16} color={c.accent} />}
      </Row></Press>
    );
  }
  return (
    <Press {...press}>
      <View style={{ aspectRatio: 0.86, borderRadius: rad.img, overflow: 'hidden' }}><RecipeImage src={r.image} title={r.title} recipe={r} style={{ width: '100%', height: '100%' }} />{fav}{mark}</View>
      <T serif w={500} lines={2} style={{ marginTop: 8 }}>{r.title}</T>{!!meta && <T size="xs" tone="ink2" lines={1} num>{meta}</T>}
    </Press>
  );
});
