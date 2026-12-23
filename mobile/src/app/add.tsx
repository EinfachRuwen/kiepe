import { useLocalSearchParams } from 'expo-router';
import QuickAdd from '@/screens/quick-add';
export default function Route() { const p = useLocalSearchParams<{ list?: string; item?: string | string[]; items?: string | string[]; text?: string }>(); return <QuickAdd list={p.list} item={p.item} items={p.items} text={p.text} />; }
