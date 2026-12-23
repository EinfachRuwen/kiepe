import { useLocalSearchParams } from 'expo-router';
import CookPage from '@/screens/cook';
export default function Route() { const { id, f } = useLocalSearchParams<{ id: string; f?: string }>(); return <CookPage id={id} factor={Number(f) || 1} />; }
