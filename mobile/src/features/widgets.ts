// Widgets und laufender Einkauf. Darf nie etwas kaputt machen: Unter SideStore kann die Widget-Erweiterung fehlen.
import { getState, subscribe } from '@web/store';
import { drawTrip, drawWidgets, type TripInfo } from '@/widgets/native';
import { fetchData, fetchMeals, widgetListId } from '@/widgets/data';
import { todayDirty } from './signal';

export async function refreshWidgets(fetchFirst = false): Promise<void> {
  try { await (fetchFirst ? fetchData() : fetchMeals()); } catch { /* letzter Stand */ }
  try { await drawWidgets(); } catch { /* keine Widgets auf diesem Gerät */ }
}
export function tripActivity(s: TripInfo | null) { try { drawTrip(s); } catch { /* Live-Aktivitäten ausgeschaltet */ } }
/** Solange die App läuft: Widgets folgen der Liste (gebündelt) und dem Plan */
export function followWidgets() {
  let timer: ReturnType<typeof setTimeout> | undefined; let seen: unknown;
  subscribe(() => {
    const d = getState().details[widgetListId() ?? ''];
    if (d === seen) return; seen = d;
    clearTimeout(timer); timer = setTimeout(() => void drawWidgets().catch(() => undefined), 1500);
  });
  todayDirty.sub(() => { setTimeout(() => void refreshWidgets(), 800); });
}
