import { memo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { catalogItem, iconStyle, itemIcon, itemIconKind, picIcons, useStore } from '@web/store';
import { photoLookupName } from '@web/lib/itemphoto';
import { GLYPHS } from '@web/lib/glyphs';
import { makeIngredientImageMatcher } from '@shared/recipe/ingredient-image';
import { INGREDIENT_TERMS } from '@shared/recipe/ingredient-images.generated';
import { pics } from '@/generated/pics';
import { ingredients } from '@/generated/ingredients';
import spriteData from '@/generated/sprites.json';
import { remote } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { useTheme } from '@/theme';

const sprites = spriteData as unknown as Record<string, [string, string]>;

/** Strich-Symbol, Formen gemeinsam mit dem Web. */
export function Glyph({ name, size = 20, color, style }: { name: string; size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <Path d={GLYPHS[name] ?? ''} stroke={color ?? c.ink2} strokeWidth={name === 'more' ? 3 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Symbol eines Artikels: eigenes vom Server, mitgeliefertes Bild oder Zeichnung. */
export const Icon = memo(function Icon({ name, size = 40, label }: { name: string | null | undefined; size?: number; label?: string }) {
  useStore((s) => s.catalog);
  let key = name || 'basket';
  const box = { width: size, height: size };
  if (key.startsWith('ci_')) return <Image source={{ ...remote(`/api/icons/${key}`), cacheKey: `${baseUrl()}/${key}` }} style={box} contentFit="contain" accessibilityLabel={label} recyclingKey={key} />;
  const classic = picIcons[key];
  if (classic && iconStyle === 'klassisch') key = classic;
  else if (classic && pics[key]) return <Image source={pics[key]()} style={box} contentFit="contain" accessibilityLabel={label} recyclingKey={key} />;
  const s = sprites[key] ?? sprites.basket;
  return <SvgXml xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${s[0]}">${s[1]}</svg>`} width={size} height={size} accessibilityLabel={label} />;
});

const matchIngredient = makeIngredientImageMatcher(INGREDIENT_TERMS);
const memo1 = new Map<string, string | null>();
/** Zutatenname → Schlüssel des mitgelieferten Fotos */
export function ingredientKey(name: string): string | null {
  if (!memo1.has(name)) { if (memo1.size > 3000) memo1.clear(); memo1.set(name, matchIngredient(name) ?? null); }
  const id = memo1.get(name)!;
  return id && ingredients[id] ? id : null;
}
/** Freigestelltes Foto einer Zutat; ohne Treffer bleibt der Platz frei, damit Spalten bündig sind. */
export function IngPhoto({ name, id, size, style }: { name?: string; id?: string; size: number; style?: any }) {
  const key = id ?? (name ? ingredientKey(name) : null);
  return key && ingredients[key] ? <Image source={ingredients[key]()} style={[{ width: size, height: size }, style]} contentFit="contain" recyclingKey={key} accessible={false} /> : <View style={{ width: size, height: size }} />;
}

export function ItemPic({ item, size = 72 }: { item: { name: string; icon: string | null; iconManual?: number | boolean | null; catalogId: string | null }; size?: number }) {
  const icon = itemIcon(item);
  const lookup = photoLookupName(iconStyle, itemIconKind(item), { name: item.name, catalogId: item.catalogId, catalogDe: catalogItem(item.catalogId)?.de, hasIcon: !!icon && icon !== 'basket' });
  const key = lookup ? ingredientKey(lookup) : null;
  return key ? <IngPhoto id={key} size={size} /> : <Icon name={icon} size={size} />;
}
