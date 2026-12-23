import { useLocalSearchParams } from 'expo-router';
import Bons from '@/screens/bons';
export default function Route() { const { open } = useLocalSearchParams<{ open?: string }>(); return <Bons open={open} />; }
