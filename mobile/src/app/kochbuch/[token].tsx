import { useLocalSearchParams } from 'expo-router';
import { CookbookInvite } from '@/screens/books';
export default function Route() { const { token } = useLocalSearchParams<{ token: string }>(); return <CookbookInvite token={token} />; }
