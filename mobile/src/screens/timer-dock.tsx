import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rt } from '@web/recipes/i18n';
import { formatClock } from '@shared/recipe/steps';
import { addTime, pauseTimer, remainingMs, removeTimer, resumeTimer, startTimer, useTimers } from '@/platform/timers';
import { NAV_H, useTheme } from '@/theme';
import { Button, Col, Glyph, IconButton, Input, Press, Row, T } from '@/ui';
import { go } from '@/features/nav';

/** Laufende Küchentimer: im Kochmodus eingebettet, sonst als kleine Uhr unten rechts. */
export function TimerDock({ inCook, onJump, recipeId }: { inCook?: boolean; onJump?: (step: number) => void; recipeId?: string }) {
  const timers = useTimers();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const { c, r } = useTheme();
  const inset = useSafeAreaInsets();
  if (!timers.length && !inCook) return null;
  const ringing = timers.some((x) => x.ringing);
  const sorted = [...timers].sort((a, b) => Number(b.ringing) - Number(a.ringing) || remainingMs(a) - remainingMs(b));
  const all = inCook || open || ringing;
  const wrap = inCook ? undefined : { position: 'absolute' as const, right: 16, bottom: inset.bottom + NAV_H + 76, maxWidth: 420, left: all ? 16 : undefined, alignSelf: 'flex-end' as const };
  const card = { backgroundColor: c.raised, borderRadius: r.md, borderWidth: 1, borderColor: c.rule };
  if (!all) {
    return (
      <Press onPress={() => setOpen(true)} accessibilityLabel={rt('timer.showAll')} style={[wrap, card, { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 14, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 }]}>
        <Glyph name="timer" color={c.accent} /><T w={600} num>{formatClock(remainingMs(sorted[0]) / 1000)}</T>{timers.length > 1 && <T size="sm" tone="ink3">+{timers.length - 1}</T>}
      </Press>
    );
  }
  return (
    <Col gap={8} style={wrap} accessibilityLabel={rt('timer.title')}>
      {sorted.map((x) => {
        const rem = remainingMs(x);
        const running = x.endsAt !== null;
        return (
          <View key={x.id} style={[card, { overflow: 'hidden' }, x.ringing && { backgroundColor: c.accent, borderColor: c.accent }]}>
            {!x.ringing && <View style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${x.total ? Math.min(100, 100 - (rem / x.total) * 100) : 0}%`, backgroundColor: c.accent, opacity: running ? 1 : 0.4 }} />}
            <Row gap={4} style={{ paddingLeft: 14, paddingRight: 4, minHeight: 56 }}>
              <Press style={{ flex: 1 }} onPress={() => { if (x.recipeId && x.recipeId === recipeId && x.step && onJump) onJump(x.step); else if (x.recipeId) go(`/recipes/${x.recipeId}`); }}>
                <T size="lg" w={600} num color={x.ringing ? c.accentInk : running ? c.ink : c.ink2}>{x.ringing ? rt('timer.ring') : formatClock(rem / 1000)}</T>
                <T size="xs" lines={1} color={x.ringing ? c.accentInk : c.ink2}>{x.label}</T>
              </Press>
              {x.ringing ? (
                <>
                  <Press onPress={() => addTime(x.id, 60)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}><T w={500} color={c.accentInk}>+1 {rt('timer.min')}</T></Press>
                  <Press onPress={() => removeTimer(x.id)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: r.sm, backgroundColor: c.accentInk }}><T w={500} tone="accent">{rt('timer.stop')}</T></Press>
                </>
              ) : (
                <>
                  <Press onPress={() => addTime(x.id, 60)} accessibilityLabel={rt('timer.plusMinute')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><T w={500} tone="ink2">+1</T></Press>
                  <IconButton icon={running ? 'pause' : 'play'} label={running ? rt('timer.pause') : rt('timer.resume')} onPress={() => (running ? pauseTimer(x.id) : resumeTimer(x.id))} />
                  <IconButton icon="close" label={rt('timer.remove')} onPress={() => removeTimer(x.id)} />
                </>
              )}
            </Row>
          </View>
        );
      })}
      {inCook && (custom ? <CustomTimer onDone={() => setCustom(false)} /> : <Button icon="plus" variant="quiet" style={{ alignSelf: 'flex-start' }} onPress={() => setCustom(true)}>{rt('timer.custom')}</Button>)}
      {!inCook && !ringing && <Button variant="quiet" onPress={() => setOpen(false)}>{rt('timer.collapse')}</Button>}
    </Col>
  );
}

function CustomTimer({ onDone }: { onDone: () => void }) {
  const [m, setM] = useState('10');
  const [label, setLabel] = useState('');
  const start = () => { const n = parseFloat(m.replace(',', '.')); if (n > 0) { startTimer(Math.round(n * 60), label.trim() || rt('timer.title')); onDone(); } };
  return (
    <Row gap={8}>
      <Input value={m} onChangeText={setM} keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel={rt('timer.minutes')} style={{ width: 72, textAlign: 'center' }} />
      <T tone="ink2">{rt('timer.min')}</T>
      <Input value={label} onChangeText={setLabel} placeholder={rt('timer.namePlaceholder')} accessibilityLabel={rt('timer.name')} onSubmitEditing={start} style={{ flex: 1 }} />
      <Button onPress={start}>{rt('timer.go')}</Button>
    </Row>
  );
}
