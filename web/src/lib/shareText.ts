// Offene Artikel einer Liste als saubere Textliste (für Messenger, Notizen, Zwischenablage).

export interface ShareItem { name: string; spec: string; category: string | null; status: string; dueDate: string | null }

export interface ShareOptions {
  title: string;
  /** nach Bereichen gruppieren (Reihenfolge = order) */
  grouped: boolean;
  order: string[];
  categoryName: (id: string) => string;
  label?: (i: ShareItem) => string;
  today?: string;
  locale?: string;
}

/**
 * Beispiel (gruppiert):
 *   Einkauf (3)
 *
 *   Obst & Gemüse
 *   • Äpfel – 2 kg
 *   • Bananen
 *
 *   Milchprodukte
 *   • Milch – 1 l
 */
export function listToText(items: ShareItem[], o: ShareOptions): string {
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const label = o.label ?? ((i: ShareItem) => i.name);
  const open = items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today));
  const line = (i: ShareItem) => `• ${label(i)}${i.spec?.trim() ? ` – ${i.spec.trim()}` : ''}`;
  const byName = (a: ShareItem, b: ShareItem) => label(a).localeCompare(label(b), o.locale ?? 'de');
  const head = `${o.title} (${open.length})`;
  if (!open.length) return head;
  if (!o.grouped) return [head, '', ...[...open].sort(byName).map(line)].join('\n');
  const order = [...o.order, 'other'];
  const groups = new Map<string, ShareItem[]>();
  for (const i of open) {
    const c = i.category && order.includes(i.category) ? i.category : 'other';
    groups.set(c, [...(groups.get(c) ?? []), i]);
  }
  const ids = order.filter((c, idx) => groups.has(c) && order.indexOf(c) === idx);
  // nur ein Bereich: Überschrift wäre überflüssig
  if (ids.length === 1) return [head, '', ...groups.get(ids[0])!.sort(byName).map(line)].join('\n');
  const parts = [head];
  for (const c of ids) parts.push('', o.categoryName(c), ...groups.get(c)!.sort(byName).map(line));
  return parts.join('\n');
}
