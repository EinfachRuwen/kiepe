import { useLocalSearchParams } from 'expo-router';
import RecipeScreen from '@/screens/recipe';
export default function Route() { const { id, k } = useLocalSearchParams<{ id: string; k?: string }>(); return <RecipeScreen id={id} k={k} />; }
