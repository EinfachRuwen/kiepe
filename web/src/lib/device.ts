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

export async function pushState(): Promise<'unsupported' | 'denied' | 'on' | 'off'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

export async function enablePush(publicKey: string): Promise<boolean> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(publicKey) as BufferSource });
  await post('/api/push/subscribe', sub.toJSON());
  return true;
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
