import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { baseUrl, getSession, setGuestBase } from '@/platform/session';
import Guest from '@/screens/guest';
export default function Route() {
  const p = useLocalSearchParams<{ token: string; s?: string }>();
  const [server] = useState(() => { const s = /^https?:\/\/[^/]+$/.test(p.s ?? '') ? p.s! : baseUrl(); if (!getSession()) setGuestBase(s); return s; });
  return <Guest server={server} token={p.token} />;
}
