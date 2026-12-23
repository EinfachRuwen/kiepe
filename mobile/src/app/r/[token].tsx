import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { baseUrl, getSession, setGuestBase } from '@/platform/session';
import PublicRecipe from '@/screens/public-recipe';
export default function Route() {
  const p = useLocalSearchParams<{ token: string; s?: string }>();
  const [server] = useState(() => { const s = /^https?:\/\/[^/]+$/.test(p.s ?? '') ? p.s! : baseUrl(); if (!getSession()) setGuestBase(s); return s; });
  return <PublicRecipe server={server} token={p.token} />;
}
