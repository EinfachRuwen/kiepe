import { useLocalSearchParams } from 'expo-router';
import { useStore } from '@web/store';
import { ConnectLink } from '@/screens/login';
export default function Route() {
  const p = useLocalSearchParams<{ url?: string; code?: string }>();
  const me = useStore((s) => s.me);
  return <ConnectLink url={String(p.url ?? '')} code={String(p.code ?? '')} signedIn={!!me} />;
}
