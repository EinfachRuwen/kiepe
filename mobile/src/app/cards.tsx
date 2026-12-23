import { useLocalSearchParams } from 'expo-router';
import Cards from '@/screens/cards';
export default function Route() { const { open } = useLocalSearchParams<{ open?: string }>(); return <Cards open={open} />; }
