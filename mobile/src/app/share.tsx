import { useLocalSearchParams } from 'expo-router';
import ShareTarget from '@/screens/share-target';
export default function Route() { return <ShareTarget {...useLocalSearchParams<{ files?: string; failed?: string }>()} />; }
