import { useLocalSearchParams } from 'expo-router';
import Editor from '@/screens/editor';
export default function Route() { const { id } = useLocalSearchParams<{ id: string }>(); return <Editor id={id} />; }
