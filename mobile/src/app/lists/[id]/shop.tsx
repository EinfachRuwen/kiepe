import { useLocalSearchParams } from 'expo-router';
import Shop from '@/screens/shop';
export default function Route() { const { id } = useLocalSearchParams<{ id: string }>(); return <Shop id={id} />; }
