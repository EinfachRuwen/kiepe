// Anmelden an der eigenen Kiepe: im Browserfenster (OAuth mit PKCE) oder per QR-Code aus den Einstellungen.
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as WebBrowser from 'expo-web-browser';
import { afterLogin, getState, logout, refreshInstance, setState } from '@web/store';
import { clearQueue, queued } from '@/platform/api';
import { cacheClear } from '@/platform/cache';
import { CLIENT, REDIRECT, getSession, revoke, signIn } from '@/platform/session';
import { safeGet, safeRemove, safeSet } from '@web/lib/storage';
import { L } from './text';

const PENDING = 'kiepe.oauth';
const b64url = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => [...Crypto.getRandomBytes(32)].map((x) => x.toString(16).padStart(2, '0')).join('');
const device = () => ({ name: (Device.deviceName || Device.modelName || (Platform.OS === 'ios' ? 'iPhone' : 'Android')).slice(0, 80), platform: Platform.OS });

export function normalizeUrl(input: string): string {
  let s = input.trim().replace(/\s+/g, '');
  if (!s) throw new Error(L('Bitte gib die Adresse deiner Kiepe ein.', 'Please enter the address of your Kiepe.'));
  if (!/^https?:\/\//i.test(s)) {
    const host = s.split(/[/:]/)[0];
    const local = host === 'localhost' || host.endsWith('.local') || /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host);
    s = `${local ? 'http' : 'https'}://${s}`;
  }
  let u: URL;
  try { u = new URL(s); } catch { throw new Error(L('Das ist keine gültige Adresse.', 'That is not a valid address.')); }
  return `${u.protocol}//${u.host}`;
}

/** Prüft vor dem Anmelden, ob dort eine Kiepe läuft, die die App kennt. */
export async function checkServer(url: string): Promise<{ name: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12_000);
  let r: Response;
  try { r = await fetch(`${url}/api/instance`, { headers: { accept: 'application/json' }, signal: ctl.signal, credentials: 'omit' }); }
  catch { throw new Error(L('Unter dieser Adresse antwortet niemand. Stimmt sie, und hast du Internet?', 'Nobody answers at this address. Is it correct, and are you online?')); }
  finally { clearTimeout(timer); }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || typeof d.version !== 'string') throw new Error(L('Unter dieser Adresse läuft keine Kiepe.', 'There is no Kiepe at this address.'));
  if (!d.appLogin) throw new Error(L('Diese Kiepe ist noch zu alt für die App. Bitte aktualisiere sie zuerst.', 'This Kiepe is too old for the app. Please update it first.'));
  return { name: d.name };
}

/** Nach dem Erhalt der Tokens: Konto laden. Offline Erfasstes bleibt nur, wenn sich dasselbe Konto wieder anmeldet. */
async function finish(url: string) {
  const owner = safeGet('kiepe.owner');
  await afterLogin('');
  const me = `${url}|${getState().me?.id}`;
  if (owner && owner !== me) { clearQueue(); cacheClear(); for (const k of ['kiepe.recipes', 'kiepe.today', 'kiepe.inboxSeq', 'kiepe.lastList']) safeRemove(k); setState({ details: {}, queue: queued().length }); }
  safeSet('kiepe.owner', me);
  // Immer frisch: Es kann eine andere Kiepe sein als vorher
  await refreshInstance();
  setState({ ready: true });
}

const done = new Set<string>();
/** Rückkehr aus dem Browser. Kann doppelt ankommen (Fenster und App-Link), eingelöst wird einmal. */
export async function completeLogin(callback: string): Promise<boolean> {
  const q = new URLSearchParams(callback.split('?')[1]?.split('#')[0] ?? '');
  const code = q.get('code');
  const raw = safeGet(PENDING);
  if (!raw) return false;
  const p = JSON.parse(raw) as { url: string; verifier: string; state: string };
  if (q.get('state') !== p.state) return false; // fremder oder alter Aufruf
  safeRemove(PENDING);
  if (!code) { if (q.get('error') === 'access_denied') return false; throw new Error(L('Die Anmeldung wurde abgebrochen.', 'Sign-in was cancelled.')); }
  if (done.has(code)) return false;
  done.add(code);
  await signIn(p.url, { grant: 'code', code, verifier: p.verifier }, device());
  await finish(p.url);
  return true;
}

export async function loginWithBrowser(url: string): Promise<boolean> {
  const verifier = random();
  const state = random();
  const challenge = b64url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }));
  safeSet(PENDING, JSON.stringify({ url, verifier, state }));
  const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256', device: device().name });
  const r = await WebBrowser.openAuthSessionAsync(`${url}/oauth/authorize?${q}`, REDIRECT);
  return r.type === 'success' ? completeLogin(r.url) : !!getSession();
}

/** kiepe://connect?url=…&code=… aus dem QR-Code */
export function parseConnect(link: string): { url: string; code: string } | null {
  if (!/^kiepe:\/\/\/?connect\?/.test(link.trim())) return null;
  const q = new URLSearchParams(link.trim().split('?')[1]);
  const url = q.get('url'); const code = q.get('code');
  return url && code && /^https?:\/\//.test(url) ? { url: normalizeUrl(url), code } : null;
}
export async function connect(link: string): Promise<void> {
  const c = parseConnect(link);
  if (!c) throw new Error(L('Das ist kein Code aus Kiepe. Du findest ihn in den Einstellungen unter Integrationen.', 'That is not a Kiepe code. You find it in the settings under Integrations.'));
  await signIn(c.url, { grant: 'connect', code: c.code }, device());
  await finish(c.url);
}

/** Abmelden: Tokens zurückgeben und alles Persönliche vom Gerät nehmen. */
export async function signOut() {
  await revoke();
  await logout();
  for (const k of ['kiepe.recipes', 'kiepe.today', 'kiepe.inboxSeq', 'kiepe.lastList', 'kiepe.owner', 'kiepe.recentRecipes', 'kiepe.timers', 'kiepe.near', 'kiepe.instance']) safeRemove(k);
}
