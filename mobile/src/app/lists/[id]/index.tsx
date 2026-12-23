import { useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { go } from '@/features/nav';
/** /lists/:id aus Mitteilungen, Links und Widgets: Liste wählen und in den Reiter „Einkauf“. */
export default function OpenList() {
  const { id } = useLocalSearchParams<{ id: string }>();
  useEffect(() => { go(`/lists/${encodeURIComponent(id)}`); }, [id]);
  return null;
}
