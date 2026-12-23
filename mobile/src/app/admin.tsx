import { useLocalSearchParams } from 'expo-router';
import Admin from '@/screens/admin';
export default function Route() { const { t } = useLocalSearchParams<{ t?: string }>(); return <Admin tab={t} />; }
