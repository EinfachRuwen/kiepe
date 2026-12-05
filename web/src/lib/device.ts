// Gerätefunktionen: Spracheingabe, Strichcode-Scanner, Push-Abo, Bildverkleinerung.
import { post } from '../api';

export function speechSupported(): boolean {
  return 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
}

export function listen(lang: string, onText: (t: string, final: boolean) => void, onEnd: () => void): () => void {
  const SR: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = lang === 'en' ? 'en-US' : 'de-DE';
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (ev: any) => {
    const r = ev.results[ev.results.length - 1];
    onText(r[0].transcript, r.isFinal);
  };
  rec.onend = onEnd;
  rec.onerror = onEnd;
  rec.start();
  return () => rec.stop();
}

export function scannerSupported(): boolean {
  return 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

/** Startet die Kamera im übergebenen Video-Element und liefert den ersten erkannten Code. */
export async function scanBarcode(video: HTMLVideoElement, signal: AbortSignal): Promise<{ value: string; format: string } | null> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  video.srcObject = stream;
  await video.play();
  const detector = new (window as any).BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'upc_a', 'upc_e', 'code_39'] });
  try {
    while (!signal.aborted) {
      const codes = await detector.detect(video).catch(() => []);
      if (codes.length) return { value: codes[0].rawValue, format: codes[0].format };
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Produktname zu einem Strichcode aus der freien Open-Food-Facts-Datenbank */
export async function lookupProduct(ean: string): Promise<string | null> {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json?fields=product_name_de,product_name,generic_name_de,brands`);
    if (!r.ok) return null;
    const d = await r.json();
    const p = d.product;
    if (!p) return null;
    return p.generic_name_de || p.product_name_de || p.product_name || null;
  } catch {
    return null;
  }
}

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlB64ToUint8Array(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export type PushStateName = 'unsupported' | 'install' | 'denied' | 'on' | 'off';

/** iPhone/iPad im Browser statt als Home-Bildschirm-App: dort gibt es Push erst nach „Zum Home-Bildschirm“. */
export function needsInstallForPush(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

export async function pushState(): Promise<PushStateName> {
  if (!pushSupported()) return needsInstallForPush() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return 'off';
  // Server-Stand auffrischen: ein Gerät, das der Server vergessen hat (abgelaufen, neue Schlüssel), sieht sonst „an“ aus
  if (Notification.permission === 'granted') void post('/api/push/subscribe', sub.toJSON()).catch(() => undefined);
  return Notification.permission === 'granted' ? 'on' : 'off';
}

/** Wartet auf den Service Worker, aber nicht ewig (sonst „passiert gar nichts“ beim Tippen). */
async function swReady(ms = 8000): Promise<ServiceWorkerRegistration> {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined);
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('sw_timeout')), ms)),
  ]);
}

/**
 * Push einschalten. Ergebnis statt stillem Abbruch: 'on' | 'denied' (abgelehnt) | 'dismissed' (Abfrage geschlossen).
 * Fehler (kein Service Worker, Push-Dienst nicht erreichbar) werfen mit verständlicher Meldung.
 */
export async function enablePush(publicKey: string): Promise<'on' | 'denied' | 'dismissed'> {
  // die Abfrage muss direkt im Tippen passieren (iOS): deshalb zuerst, vor jedem await
  const perm = await Notification.requestPermission();
  if (perm === 'denied') return 'denied';
  if (perm !== 'granted') return 'dismissed';
  const key = publicKey || ((await fetch('/api/push/key').then((r) => r.json()).catch(() => ({}))) as { publicKey?: string }).publicKey || '';
  if (!key) throw new Error('push_key');
  let reg: ServiceWorkerRegistration;
  try { reg = await swReady(); } catch { throw new Error('sw_missing'); }
  const appKey = urlB64ToUint8Array(key) as BufferSource;
  let sub: PushSubscription;
  try {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  } catch {
    // altes Abo mit anderem Schlüssel: abmelden und neu anmelden
    const old = await reg.pushManager.getSubscription();
    if (!old) throw new Error('push_subscribe');
    await old.unsubscribe().catch(() => undefined);
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  }
  await post('/api/push/subscribe', sub.toJSON());
  return 'on';
}

/** Endpunkt des Push-Abos dieses Geräts (für „Test senden“ nur an dieses Gerät). */
export async function pushEndpoint(): Promise<string | undefined> {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription())?.endpoint;
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await post('/api/push/unsubscribe', { endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
}

/** Verkleinert ein Foto im Browser (max. 1280 px, WebP/JPEG), damit es in D1 passt. */
export async function shrinkImage(file: File, max = 1280): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.8));
  return blob ?? (await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.8)));
}

export function formatMoney(cents: number | null | undefined, currency = 'EUR', lang = 'de'): string {
  if (cents === null || cents === undefined) return '';
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'de-DE', { style: 'currency', currency }).format(cents / 100);
}

export function parseMoney(s: string): number | null {
  const v = parseFloat(s.replace(/[^\d,.-]/g, '').replace(',', '.'));
  return Number.isFinite(v) ? Math.round(v * 100) : null;
}
