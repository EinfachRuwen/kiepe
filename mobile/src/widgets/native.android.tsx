// Android-Widgets. Der Haken im Einkaufszettel hakt direkt ab, auch wenn die App zu ist (wird sonst nachgereicht).
import { FlexWidget, ListWidget, TextWidget, registerWidgetTaskHandler, requestWidgetUpdate, type WidgetInfo } from 'react-native-android-widget';
import * as Notifications from 'expo-notifications';
import { getState, setStatus } from '@web/store';
import { L } from '@/features/text';
import { fetchData, listData, todayData, type ListWidget as ListProps, type TodayWidget, type WColors } from './data';
import type { TripInfo } from './native';

type Hex = `#${string}`;
const h = (c: string) => c as Hex;
const link = (uri: string) => ({ clickAction: 'OPEN_URI' as const, clickActionData: { uri } });

function ListView({ d, c }: { d: ListProps; c: WColors }) {
  const url = d.id ? `kiepe://lists/${d.id}` : 'kiepe://';
  return (
    <FlexWidget {...link(url)} accessibilityLabel={`${d.title}: ${d.open} ${d.missing}`} style={{ width: 'match_parent', height: 'match_parent', backgroundColor: h(c.paper), borderRadius: 24, paddingTop: 14, flexDirection: 'column' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 6 }}>
        <FlexWidget {...link(url)} style={{ flex: 1, flexDirection: 'row' }}>
          <TextWidget text={`${d.title}  `} maxLines={1} truncate="END" style={{ fontSize: 17, fontWeight: '500', color: h(c.ink) }} />
          <TextWidget text={String(d.open)} style={{ fontSize: 17, color: h(c.ink2) }} />
        </FlexWidget>
        <TextWidget {...link('kiepe://add')} accessibilityLabel={L('Artikel hinzufügen', 'Add an item')} text="+" style={{ fontSize: 26, color: h(c.accent), paddingHorizontal: 10 }} />
      </FlexWidget>
      {d.open === 0 ? <TextWidget text={d.empty} style={{ fontSize: 16, color: h(c.ink2), paddingHorizontal: 16 }} /> : (
        <ListWidget style={{ width: 'match_parent', height: 'match_parent' }}>
          {d.items.map((i) => (
            <FlexWidget key={i.id} clickAction="CHECK" clickActionData={{ list: d.id, item: i.id }} accessibilityLabel={`${i.name} ${L('abhaken', 'check off')}`} style={{ width: 'match_parent', height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 }}>
              <FlexWidget style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: h(c.ink3), marginRight: 12 }} />
              <TextWidget text={i.name} maxLines={1} truncate="END" style={{ fontSize: 16, color: h(c.ink) }} />
              <TextWidget text={i.spec ? `  ${i.spec}` : ''} maxLines={1} truncate="END" style={{ fontSize: 14, color: h(c.ink2) }} />
            </FlexWidget>
          ))}
          {d.open > d.items.length ? <TextWidget text={`+ ${d.open - d.items.length} ${d.more}`} style={{ fontSize: 14, color: h(c.ink3), paddingHorizontal: 16, paddingVertical: 10 }} /> : null}
        </ListWidget>
      )}
    </FlexWidget>
  );
}
function TodayView({ d, c }: { d: TodayWidget; c: WColors }) {
  return (
    <FlexWidget {...link(d.has ? 'kiepe://' : 'kiepe://plan')} accessibilityLabel={`${d.label}: ${d.has ? d.title : d.none}`} style={{ width: 'match_parent', height: 'match_parent', backgroundColor: h(c.paper), borderRadius: 24, padding: 16, flexDirection: 'column', justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'column' }}>
        <TextWidget text={d.label} style={{ fontSize: 14, fontWeight: '500', color: h(c.accent) }} />
        <TextWidget text={d.has ? d.title : d.none} maxLines={2} truncate="END" style={{ fontSize: 21, fontFamily: 'serif', color: h(d.has ? c.ink : c.ink2), marginTop: 2 }} />
        <TextWidget text={d.sub} maxLines={1} style={{ fontSize: 14, color: h(c.ink2) }} />
      </FlexWidget>
      <TextWidget text={d.next ? `${d.nextLabel}: ${d.next}` : ''} maxLines={1} truncate="END" style={{ fontSize: 14, color: h(c.ink3) }} />
    </FlexWidget>
  );
}
const render = ({ widgetName }: Pick<WidgetInfo, 'widgetName'>) => {
  if (widgetName === 'KiepeToday') { const d = todayData(); return { light: <TodayView d={d} c={d.theme.light} />, dark: <TodayView d={d} c={d.theme.dark} /> }; }
  const d = listData(); return { light: <ListView d={d} c={d.theme.light} />, dark: <ListView d={d} c={d.theme.dark} /> };
};

registerWidgetTaskHandler(async ({ widgetInfo, widgetAction, clickAction, clickActionData, renderWidget }) => {
  if (widgetAction === 'WIDGET_DELETED') return;
  if (widgetAction === 'WIDGET_CLICK' && clickAction === 'CHECK') {
    const { list, item } = clickActionData as { list: string; item: string };
    const it = getState().details[list]?.items.find((x) => x.id === item);
    // setStatus ändert den Stand sofort und wirft nur bei echten Fehlern; ohne Netz wartet die Änderung
    if (it?.status === 'open') { const p = setStatus(list, it, 'done').catch(() => undefined); renderWidget(render(widgetInfo)); await p; }
    renderWidget(render(widgetInfo));
    return;
  }
  renderWidget(render(widgetInfo));
  if (widgetAction !== 'WIDGET_RESIZED') { try { await fetchData(); renderWidget(render(widgetInfo)); } catch { /* der letzte Stand bleibt stehen */ } }
});
export async function drawWidgets(): Promise<void> {
  for (const widgetName of ['KiepeList', 'KiepeToday']) await requestWidgetUpdate({ widgetName, renderWidget: render });
}
/** Der laufende Einkauf als stille, stehende Mitteilung */
let shown = false;
export function drawTrip(t: TripInfo | null): void {
  void (async () => {
    if (!t) { if (shown) await Notifications.dismissNotificationAsync('kiepe-trip'); shown = false; return; }
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    if (!shown) await Notifications.setNotificationChannelAsync('trip', { name: L('Laufender Einkauf', 'Current shopping trip'), importance: Notifications.AndroidImportance.LOW });
    shown = true;
    await Notifications.scheduleNotificationAsync({ identifier: 'kiepe-trip', content: { title: `${t.next}${t.aisle ? ` · ${t.aisle}` : ''}`, body: `${t.store || t.list}: ${L(`noch ${t.open} von ${t.total}`, `${t.open} of ${t.total} left`)}`, sticky: true, autoDismiss: false, sound: false, data: { url: '/lists' } }, trigger: { channelId: 'trip' } });
  })().catch(() => undefined);
}
export function onTripCheck(_fn: () => void): () => void { return () => undefined; }
