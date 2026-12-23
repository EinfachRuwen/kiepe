// Widgets für Startbildschirm, Sperrbildschirm und StandBy sowie der laufende Einkauf in der Dynamic Island.
// Die Funktionen mit 'widget' laufen in der Widget-Erweiterung: Sie dürfen nur auf props und env zugreifen, nichts von außen.
import { addUserInteractionListener, createLiveActivity, createWidget, type LiveActivityEnvironment, type WidgetEnvironment } from 'expo-widgets';
import { Button, HStack, Image, Link, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { activityBackgroundTint, buttonStyle, containerBackground, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, padding, progressViewStyle, tint, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { L } from '@/features/text';
import { listData, readMeals, todayData, type ListWidget, type TodayWidget } from './data';
import type { TripInfo } from './native';

const ListView = (props: ListWidget, env: WidgetEnvironment) => {
  'widget';
  const f = env.widgetFamily;
  const c = env.colorScheme === 'dark' ? props.theme?.dark : props.theme?.light;
  const open = props.open ?? 0;
  const items = props.items ?? [];
  const url = props.id ? `kiepe://lists/${props.id}` : 'kiepe://';
  if (f === 'accessoryInline') return <Text>{open ? `${open} ${props.missing}` : props.empty ?? 'Kiepe'}</Text>;
  if (f === 'accessoryCircular') {
    return (
      <VStack spacing={0} modifiers={[containerBackground('clear', 'widget'), widgetURL(url)]}>
        <Image systemName="basket" size={16} />
        <Text modifiers={[font({ size: 22, weight: 'semibold' })]}>{String(open)}</Text>
      </VStack>
    );
  }
  if (f === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[containerBackground('clear', 'widget'), widgetURL(url), frame({ maxWidth: 1000, alignment: 'leading' })]}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), lineLimit(1)]}>{open ? `${open} ${props.missing}` : props.empty ?? 'Kiepe'}</Text>
        <Text modifiers={[font({ size: 14 }), lineLimit(2)]}>{items.slice(0, 6).map((i) => i.name).join(', ')}</Text>
      </VStack>
    );
  }
  if (!c) return <Text modifiers={[containerBackground('clear', 'widget')]}>Kiepe</Text>;
  const small = f === 'systemSmall';
  const rows = small ? 4 : f === 'systemLarge' ? 11 : 4;
  const cols = f === 'systemMedium' ? 2 : 1;
  const shown = items.slice(0, rows * cols);
  const rest = open - shown.length;
  const row = (i: { id: string; name: string; spec: string }) => (
    <HStack key={i.id} spacing={7}>
      <Image systemName="circle" size={11} color={c.ink3} />
      <Text modifiers={[font({ size: 14 }), foregroundStyle(c.ink), lineLimit(1)]}>{i.name}</Text>
      {!small && i.spec ? <Text modifiers={[font({ size: 13 }), foregroundStyle(c.ink2), lineLimit(1)]}>{i.spec}</Text> : null}
      <Spacer minLength={0} />
    </HStack>
  );
  return (
    <VStack alignment="leading" spacing={small ? 5 : 7} modifiers={[containerBackground(c.paper, 'widget'), widgetURL(url)]}>
      <HStack spacing={6}>
        <Text modifiers={[font({ size: small ? 15 : 17, weight: 'semibold' }), foregroundStyle(c.ink), lineLimit(1)]}>{props.title}</Text>
        <Text modifiers={[font({ size: small ? 15 : 17 }), foregroundStyle(c.ink2)]}>{String(open)}</Text>
        <Spacer minLength={0} />
        {small ? null : <Link destination="kiepe://add"><Image systemName="plus" size={17} color={c.accent} /></Link>}
      </HStack>
      {open === 0 ? <Text modifiers={[font({ size: 15 }), foregroundStyle(c.ink2)]}>{props.empty}</Text> : cols === 1 ? shown.map(row) : (
        <HStack alignment="top" spacing={14}>
          <VStack alignment="leading" spacing={6}>{shown.slice(0, rows).map(row)}</VStack>
          <VStack alignment="leading" spacing={6}>{shown.slice(rows).map(row)}</VStack>
        </HStack>
      )}
      <Spacer minLength={0} />
      {rest > 0 && !small ? <Text modifiers={[font({ size: 13 }), foregroundStyle(c.ink3)]}>{`+ ${rest} ${props.more}`}</Text> : null}
    </VStack>
  );
};
const TodayView = (props: TodayWidget, env: WidgetEnvironment) => {
  'widget';
  const f = env.widgetFamily;
  const c = env.colorScheme === 'dark' ? props.theme?.dark : props.theme?.light;
  const title = props.has ? props.title : props.none ?? 'Kiepe';
  if (f === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[containerBackground('clear', 'widget'), widgetURL('kiepe://plan'), frame({ maxWidth: 1000, alignment: 'leading' })]}>
        <Text modifiers={[font({ size: 13 })]}>{props.label ?? ''}</Text>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), lineLimit(2)]}>{title}</Text>
      </VStack>
    );
  }
  if (!c) return <Text modifiers={[containerBackground('clear', 'widget')]}>Kiepe</Text>;
  return (
    <VStack alignment="leading" spacing={4} modifiers={[containerBackground(c.paper, 'widget'), widgetURL(props.has ? 'kiepe://' : 'kiepe://plan'), frame({ maxWidth: 1000, alignment: 'leading' })]}>
      <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(c.accent)]}>{props.label}</Text>
      <Text modifiers={[font({ size: f === 'systemSmall' ? 18 : 22, weight: 'medium', design: 'serif' }), foregroundStyle(props.has ? c.ink : c.ink2), lineLimit(3), minimumScaleFactor(0.8)]}>{title}</Text>
      {props.has ? <Text modifiers={[font({ size: 13 }), foregroundStyle(c.ink2), lineLimit(1)]}>{props.sub}</Text> : null}
      <Spacer minLength={0} />
      {props.next ? <Text modifiers={[font({ size: 13 }), foregroundStyle(c.ink3), lineLimit(f === 'systemSmall' ? 2 : 1)]}>{`${props.nextLabel}: ${props.next}`}</Text> : null}
    </VStack>
  );
};
type Trip = TripInfo & { ink: string; ink2: string; paper: string; accent: string; check: string };
const TripView = (p: Trip, _env: LiveActivityEnvironment) => {
  'widget';
  const done = p.total - p.open;
  const count = <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(p.accent)]}>{`${done}/${p.total}`}</Text>;
  const check = (
    <Button target="check" modifiers={[buttonStyle('borderedProminent'), tint(p.accent)]}>
      <Text modifiers={[font({ size: 15, weight: 'medium' }), foregroundStyle(p.paper)]}>{p.check}</Text>
    </Button>
  );
  const next = (
    <VStack alignment="leading" spacing={2}>
      <Text modifiers={[font({ size: 13 }), foregroundStyle(p.ink2), lineLimit(1)]}>{p.aisle}</Text>
      <Text modifiers={[font({ size: 20, weight: 'semibold' }), foregroundStyle(p.ink), lineLimit(1)]}>{p.next}</Text>
    </VStack>
  );
  return {
    banner: (
      <VStack alignment="leading" spacing={10} modifiers={[padding({ all: 16 }), activityBackgroundTint(p.paper)]}>
        <HStack><Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(p.ink2), lineLimit(1)]}>{p.store || p.list}</Text><Spacer />{count}</HStack>
        <HStack>{next}<Spacer />{check}</HStack>
        <ProgressView value={p.total ? done / p.total : 0} modifiers={[progressViewStyle('linear'), tint(p.accent)]} />
      </VStack>
    ),
    compactLeading: <Image systemName="basket" size={14} color={p.accent} />,
    compactTrailing: <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(p.accent)]}>{String(p.open)}</Text>,
    minimal: <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(p.accent)]}>{String(p.open)}</Text>,
    expandedLeading: <Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(p.ink2), lineLimit(1)]}>{p.store || p.list}</Text>,
    expandedTrailing: count,
    expandedBottom: <HStack>{next}<Spacer />{check}</HStack>,
  };
};

const list = createWidget<ListWidget>('KiepeList', ListView);
const today = createWidget<TodayWidget>('KiepeToday', TodayView);
const trip = createLiveActivity<Trip>('KiepeTrip', TripView);

export async function drawWidgets(): Promise<void> {
  list.updateSnapshot(listData());
  // Ein Eintrag je Tag: Das Widget blättert um Mitternacht selbst um, auch wenn die App zu ist
  const days = readMeals().length ? 7 : 1;
  today.updateTimeline(Array.from({ length: days }, (_, i) => { const d = new Date(); if (i) { d.setDate(d.getDate() + i); d.setHours(0, 0, 0, 0); } return { date: d, props: todayData(i) }; }));
}
let live: ReturnType<typeof trip.start> | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** Nacheinander, damit schnelles Abhaken keine alten Stände nach vorne holt */
const next = (fn: () => Promise<unknown>) => { queue = queue.then(fn).catch(() => undefined); };
export function drawTrip(t: TripInfo | null): void {
  next(async () => {
    if (!t) { const all = trip.getInstances(); live = null; for (const a of all) await a.end('immediate'); return; }
    const c = listData().theme.dark;
    const props: Trip = { ...t, ink: c.ink, ink2: c.ink2, paper: c.paper, accent: c.accent, check: L('Liegt drin', 'Got it') };
    const stale = new Date(Date.now() + 2 * 3600_000);
    if (live) await live.update(props, stale); else live = trip.start(props, 'kiepe://lists', stale);
  });
}
/** Der Knopf auf dem Sperrbildschirm */
export function onTripCheck(fn: () => void): () => void {
  const s = addUserInteractionListener((e) => { if (e.target === 'check') fn(); });
  return () => s.remove();
}
