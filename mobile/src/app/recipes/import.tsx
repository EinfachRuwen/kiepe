import { useLocalSearchParams } from 'expo-router';
import Import from '@/screens/import';
export default function Route() { const p = useLocalSearchParams<{ url?: string; tab?: string; text?: string }>(); return <Import url={p.url} tab={p.tab} text={p.text} />; }
