import { useLocalSearchParams } from 'expo-router';
import { HouseholdInvite } from '@/screens/household';
export default function Route() { const { token } = useLocalSearchParams<{ token: string }>(); return <HouseholdInvite token={token} />; }
