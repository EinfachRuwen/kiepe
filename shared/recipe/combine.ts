/** Angaben auf der Einkaufsliste zusammenführen: „500 g · für A“ + „200 g · für B“ → „700 g · für A, B“. */
import { parseIngredient } from './ingredient';
import { formatMeasure, normalizeMagnitude, unitById } from './units';

interface Spec { amount?: number; unit?: string; qty?: string; notes: string[]; fors: string[] }

function split(s: string): Spec {
  const out: Spec = { notes: [], fors: [] };
  s.split(/\s+[·+]\s+/).map((p) => p.trim()).filter(Boolean).forEach((p, i) => {
    const f = /^(?:für|for)\s+(.+)$/i.exec(p);
    if (f) { out.fors.push(...f[1].split(/,\s*/)); return; }
    if (i === 0 || out.amount === undefined) {
      const ing = parseIngredient(`${p} x`);
      if (ing.amount !== undefined && ing.name === 'x' && !ing.note) { if (out.amount === undefined) { out.amount = ing.amount; out.unit = ing.unit; out.qty = p; } return; }
    }
    out.notes.push(p);
  });
  return out;
}

/** Summe zweier Mengen, wenn sie zusammenpassen (gleiche Größe: Gewicht, Volumen oder gleiche Stückeinheit). */
function add(a: Spec, b: Spec): string | null {
  if (a.amount === undefined || b.amount === undefined) return null;
  const ua = unitById(a.unit);
  const ub = unitById(b.unit);
  if (!ua && !ub) return formatMeasure({ amount: a.amount + b.amount });
  if (!ua || !ub || ua.dim !== ub.dim) return null;
  if (ua.dim === 'count') return ua.id === ub.id ? formatMeasure({ amount: a.amount + b.amount, unit: ua.id }) : null;
  if (!ua.metric || !ub.metric) return ua.id === ub.id ? formatMeasure({ amount: a.amount + b.amount, unit: ua.id }) : null;
  const base = a.amount * ua.base + b.amount * ub.base;
  return formatMeasure(normalizeMagnitude({ amount: base, unit: ua.dim === 'mass' ? 'g' : 'ml' }));
}

export function combineSpecs(a: string, b: string): string {
  if (!a) return b;
  if (!b || a === b) return a;
  const sa = split(a);
  const sb = split(b);
  const sum = add(sa, sb);
  const qty = sum ?? [sa.qty, sb.qty].filter(Boolean).join(' + ');
  const notes = [...new Set([...sa.notes, ...sb.notes])];
  const fors = [...new Set([...sa.fors, ...sb.fors])];
  return [qty, ...notes, fors.length ? `für ${fors.join(', ')}` : ''].filter(Boolean).join(' · ').slice(0, 200);
}

/** Rezepte, für die ein Artikel auf der Liste steht („… · für A, B“). */
export function recipesOfSpec(spec: string): string[] {
  return split(spec).fors;
}
