import { useLocalSearchParams } from 'expo-router';
import { useStore } from '@web/store';
import { OAuthReturn } from '@/screens/login';
export default function Route() {
  const p = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const me = useStore((s) => s.me);
  const q = new URLSearchParams();
  for (const k of ['code', 'state', 'error'] as const) if (typeof p[k] === 'string') q.set(k, p[k]);
  return <OAuthReturn query={q.toString()} signedIn={!!me} />;
}
