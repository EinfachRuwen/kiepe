import { useLocalSearchParams } from 'expo-router';
import { Invite } from '@/screens/household';
export default function Route() { const { code } = useLocalSearchParams<{ code: string }>(); return <Invite code={code} />; }
