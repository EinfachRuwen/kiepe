import { useLocalSearchParams } from 'expo-router';
import Settings from '@/screens/settings';
export default function Route() { const { g } = useLocalSearchParams<{ g?: string }>(); return <Settings group={g} />; }
