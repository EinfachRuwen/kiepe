/** Rezept als Text (zum Teilen in Messengern) und als Markdown (mit Kopfdaten, lässt sich wieder importieren). */
import { formatIngredient, ingredientLine, parseIngredient } from './ingredient';
import { totalTime, type RecipeData, NUTRITION_KEYS } from './model';
import { formatMinutes, structureSteps } from './steps';
import type { UnitSystem } from './units';

export interface ExportOpts { servings?: number | null; system?: UnitSystem; lang?: 'de' | 'en'; link?: string | null }

const L = {
  de: { ingredients: 'Zutaten', steps: 'Zubereitung', notes: 'Notizen', servings: 'Portionen', prep: 'Vorbereitung', cook: 'Kochen', total: 'Gesamt', source: 'Quelle', nutrition: 'Nährwerte', for: 'für',
    n: { calories: 'Kalorien', protein: 'Eiweiß', fat: 'Fett', saturatedFat: 'davon gesättigt', carbs: 'Kohlenhydrate', sugar: 'davon Zucker', fiber: 'Ballaststoffe', salt: 'Salz', sodium: 'Natrium', servingSize: 'Portionsgröße' } },
  en: { ingredients: 'Ingredients', steps: 'Method', notes: 'Notes', servings: 'servings', prep: 'Prep', cook: 'Cook', total: 'Total', source: 'Source', nutrition: 'Nutrition', for: 'for',
    n: { calories: 'Calories', protein: 'Protein', fat: 'Fat', saturatedFat: 'saturated', carbs: 'Carbohydrates', sugar: 'sugar', fiber: 'Fibre', salt: 'Salt', sodium: 'Sodium', servingSize: 'Serving size' } },
};

export const scaleFactor = (r: Pick<RecipeData, 'servings'>, servings?: number | null) => (servings && r.servings ? servings / r.servings : 1);

function metaLine(r: RecipeData, o: ExportOpts): string {
  const l = L[o.lang ?? 'de'];
  const parts: string[] = [];
  const s = o.servings ?? r.servings;
  if (s) parts.push(`${s} ${l.servings}`);
  else if (r.yieldText) parts.push(r.yieldText);
  if (r.prepMin) parts.push(`${l.prep} ${formatMinutes(r.prepMin, o.lang)}`);
  if (r.cookMin) parts.push(`${l.cook} ${formatMinutes(r.cookMin, o.lang)}`);
  const tt = totalTime(r);
  if (tt && (r.prepMin || r.cookMin) && tt !== r.prepMin && tt !== r.cookMin) parts.push(`${l.total} ${formatMinutes(tt, o.lang)}`);
  else if (tt && !r.prepMin && !r.cookMin) parts.push(formatMinutes(tt, o.lang));
  return parts.join(' · ');
}

export function recipeToText(r: RecipeData, o: ExportOpts = {}): string {
  const l = L[o.lang ?? 'de'];
  const factor = scaleFactor(r, o.servings);
  const out: string[] = [r.title];
  const meta = metaLine(r, o);
  if (meta) out.push(meta);
  out.push('', `${l.ingredients}:`);
  for (const line of r.ingredients) {
    const ing = parseIngredient(line);
    out.push(ing.section ? `\n${ing.section}:` : `• ${ingredientLine(ing, { factor, system: o.system, lang: o.lang })}`);
  }
  out.push('', `${l.steps}:`);
  let lastSection: string | undefined;
  for (const s of structureSteps(r.steps)) {
    if (s.section && s.section !== lastSection) { out.push(`\n${s.section}:`); lastSection = s.section; }
    out.push(`${s.number}. ${s.text}`);
  }
  if (r.notes) out.push('', `${l.notes}:`, r.notes);
  const link = o.link ?? r.sourceUrl;
  if (link) out.push('', link);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const yamlStr = (s: string) => (/^[\w äöüÄÖÜß.,()&+-]*$/.test(s) && !/^\s|\s$/.test(s) ? s : JSON.stringify(s));

export function recipeToMarkdown(r: RecipeData, o: ExportOpts & { image?: string | null } = {}): string {
  const l = L[o.lang ?? 'de'];
  const factor = scaleFactor(r, o.servings);
  const fm: string[] = ['---', `title: ${yamlStr(r.title)}`];
  const s = o.servings ?? r.servings;
  if (s) fm.push(`servings: ${s}`);
  if (r.prepMin) fm.push(`prep: ${r.prepMin}`);
  if (r.cookMin) fm.push(`cook: ${r.cookMin}`);
  if (r.totalMin) fm.push(`total: ${r.totalMin}`);
  if (r.tags.length) fm.push(`tags: [${r.tags.map(yamlStr).join(', ')}]`);
  if (r.rating) fm.push(`rating: ${r.rating}`);
  if (r.sourceUrl) fm.push(`source: ${r.sourceUrl}`);
  if (o.image) fm.push(`image: ${o.image}`);
  fm.push('---', '');
  const out: string[] = [...fm, `# ${r.title}`, ''];
  if (r.description) out.push(r.description, '');
  const meta = metaLine(r, o);
  if (meta) out.push(`*${meta}*`, '');
  out.push(`## ${l.ingredients}`, '');
  for (const line of r.ingredients) {
    const ing = parseIngredient(line);
    if (ing.section) { out.push('', `### ${ing.section}`, ''); continue; }
    const f = formatIngredient(ing, { factor, system: o.system, lang: o.lang });
    out.push(`- ${f.quantity ? `**${f.quantity}** ` : ''}${f.name}${f.note ? `, ${f.note}` : ''}`);
  }
  out.push('', `## ${l.steps}`, '');
  let lastSection: string | undefined;
  for (const st of structureSteps(r.steps)) {
    if (st.section && st.section !== lastSection) { out.push('', `### ${st.section}`, ''); lastSection = st.section; }
    out.push(`${st.number}. ${st.text}`);
  }
  if (r.notes) out.push('', `## ${l.notes}`, '', r.notes);
  const nut = NUTRITION_KEYS.filter((k) => r.nutrition[k]);
  if (nut.length) out.push('', `## ${l.nutrition}`, '', ...nut.map((k) => `- ${l.n[k]}: ${r.nutrition[k]}`));
  if (r.sourceUrl) out.push('', `${l.source}: [${r.sourceName || r.sourceUrl}](${r.sourceUrl})`);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export const nutritionLabels = (lang: 'de' | 'en' = 'de') => L[lang].n;
