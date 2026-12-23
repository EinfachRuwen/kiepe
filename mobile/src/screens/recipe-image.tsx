import { memo, useMemo, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { composeMise, miseHue, pickMiseIds } from '@web/recipes/mise-core';
import { ingredients as photos } from '@/generated/ingredients';
import { remote } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { oklch } from '@/theme/color';
import { useTheme } from '@/theme';
import { T, ingredientKey } from '@/ui';

export interface MiseSource { id?: string | null; title?: string; ingredients: string[] }

/** Bildquelle eines Rezepts: eigener Server mit Anmeldung, fremde Adressen direkt. */
export const imageSource = (src: string) => (src.startsWith('/') ? { ...remote(src), cacheKey: baseUrl() + src } : { uri: src });

/** Rezeptfoto. Ohne Foto liegen die Zutaten freigestellt auf getönter Fläche (Mise en place). Füllt seinen Rahmen. */
export const RecipeImage = memo(function RecipeImage({ src, title, recipe, style, eager }: { src: string | null | undefined; title: string; recipe?: MiseSource; style?: StyleProp<ViewStyle>; eager?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const { dark, c } = useTheme();
  const show = !!src && broken !== src;
  const ids = useMemo(() => (show || !recipe ? [] : pickMiseIds(recipe.ingredients, ingredientKey)), [show, recipe?.ingredients]);
  if (show) {
    return <View style={[{ overflow: 'hidden', backgroundColor: c.sunk }, style]}><Image source={imageSource(src!)} style={{ flex: 1 }} contentFit="cover" transition={160} priority={eager ? 'high' : 'normal'} recyclingKey={src!} onError={() => setBroken(src!)} accessible={false} /></View>;
  }
  const items = composeMise(recipe?.id ?? recipe?.title ?? title, ids);
  const min = Math.min(box.w, box.h);
  return (
    <View onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} accessible={false} importantForAccessibility="no-hide-descendants"
      style={[{ overflow: 'hidden', backgroundColor: oklch(dark ? 29 : 92, dark ? 0.026 : 0.036, miseHue(ids)), alignItems: 'center', justifyContent: 'center' }, style]}>
      {min > 0 && (items.length ? items.map((it) => {
        const s = (it.size / 100) * min;
        return <Image key={it.id} source={photos[it.id]()} contentFit="contain" style={{ position: 'absolute', width: s, height: s, left: (it.x / 100) * box.w - s / 2, top: (it.y / 100) * box.h - s / 2, transform: [{ rotate: `${it.rot}deg` }] }} />;
      }) : <T serif w={500} tone="ink3" allowFontScaling={false} style={{ fontSize: min * 0.22, lineHeight: min * 0.28 }}>{(title.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '·').toUpperCase()}</T>)}
    </View>
  );
});
