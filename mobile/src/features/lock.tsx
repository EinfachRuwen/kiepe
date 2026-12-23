import { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import * as LocalAuth from 'expo-local-authentication';
import { safeGet, safeSet } from '@web/lib/storage';
import { useTheme } from '@/theme';
import { Button, Glyph, T } from '@/ui';
import { L } from './text';

const KEY = 'kiepe.lock';
const GRACE = 60_000;
export const lockOn = () => safeGet(KEY) === '1';
export async function canLock(): Promise<boolean> { return Platform.OS !== 'web' && (await LocalAuth.getEnrolledLevelAsync().catch(() => 0)) > 0; }
const ask = async () => (await LocalAuth.authenticateAsync({ promptMessage: L('Kiepe entsperren', 'Unlock Kiepe'), cancelLabel: L('Abbrechen', 'Cancel') }).catch(() => ({ success: false }))).success;
export async function setLock(on: boolean): Promise<boolean> { if (!(await ask())) return lockOn(); safeSet(KEY, on ? '1' : '0'); return on; }

/** Sperre mit Face ID, Fingerabdruck oder Gerätecode, nach einer Minute im Hintergrund. */
export function LockGate() {
  const { c } = useTheme();
  const [locked, setLocked] = useState(lockOn);
  const unlock = async () => { if (!(await canLock()) || (await ask())) setLocked(false); };
  useEffect(() => { if (locked) void unlock(); }, [locked]);
  useEffect(() => {
    let left = 0;
    const s = AppState.addEventListener('change', (n) => { if (n === 'background') left = Date.now(); else if (n === 'active' && left && lockOn() && Date.now() - left > GRACE) setLocked(true); });
    return () => s.remove();
  }, []);
  if (!locked) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 100, backgroundColor: c.paper, alignItems: 'center', justifyContent: 'center', gap: 16 }]} accessibilityViewIsModal>
      <Glyph name="key" size={40} color={c.ink3} /><T size="lg" w={500}>{L('Kiepe ist gesperrt', 'Kiepe is locked')}</T>
      <Button variant="primary" onPress={() => void unlock()}>{L('Entsperren', 'Unlock')}</Button>
    </View>
  );
}
