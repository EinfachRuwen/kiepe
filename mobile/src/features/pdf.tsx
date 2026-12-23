// PDFs lesen (Osta-Rezepte, digitale Kassenbons): pdf.js braucht einen Browser. Deshalb lädt die App bei Bedarf unsichtbar
// die Seite /pdf.html der eigenen Kiepe und lässt dort denselben Code rechnen wie das Web. Die Datei bleibt auf dem Gerät.
import { useEffect, useRef, type ComponentType, type Ref } from 'react';
import { Platform, View } from 'react-native';
import WebView, { type WebViewProps } from 'react-native-webview';
import type { ImportedRecipe } from '@shared/recipe/model';
import { readBytes, toBase64, type Upload } from '@/platform/files';
import { baseUrl } from '@/platform/session';
import { signal } from './signal';

const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;
interface Job { id: string; kind: 'text' | 'osta'; name: string; data: string; done: (r: unknown) => void; fail: (e: Error) => void }
const jobs = signal<Job[]>([]);
const drop = (id: string) => jobs.set(jobs.get().filter((j) => j.id !== id));
const PART = 700_000;
let n = 0;

function read<R>(data: Uint8Array, name: string, kind: Job['kind']): Promise<R> {
  if (Platform.OS === 'web') return Promise.reject(new Error('PDF'));
  return new Promise<R>((res, rej) => {
    const id = `p${++n}`;
    const timer = setTimeout(() => { drop(id); rej(new Error('PDF: Zeit abgelaufen')); }, 45_000);
    const end = () => { clearTimeout(timer); drop(id); };
    jobs.set([...jobs.get(), { id, kind, name, data: toBase64(data), done: (r) => { end(); res(r as R); }, fail: (e) => { end(); rej(e); } }]);
  });
}
export const pdfText = (data: Uint8Array) => read<string>(data, 'bon.pdf', 'text');
/** Rezept aus einem Osta-PDF, null bei jedem anderen PDF. */
export const readOsta = async (f: Upload) => read<ImportedRecipe | null>(await readBytes(f.uri), f.name ?? 'rezept.pdf', 'osta');
export const isPdf = (f: Upload) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name ?? f.uri);

export function PdfHost() {
  const job = jobs.use()[0];
  const view = useRef<WebView>(null);
  const ready = useRef(false);
  const run = () => {
    if (!job || !ready.current) return;
    for (let i = 0; i < job.data.length; i += PART) view.current?.injectJavaScript(`kiepePdf.add("${job.id}","${job.data.slice(i, i + PART)}");true;`);
    view.current?.injectJavaScript(`kiepePdf.run("${job.id}","${job.kind}",${JSON.stringify(job.name)});true;`);
  };
  useEffect(() => { if (job) run(); else ready.current = false; }, [job?.id]);
  if (!job) return null;
  const base = baseUrl();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: -10 }}>
      <Web
        ref={view}
        source={{ uri: `${base}/pdf.html` }}
        originWhitelist={[base, `${base}/*`]}
        onShouldStartLoadWithRequest={(r) => r.url.startsWith(`${base}/`)}
        onError={() => job.fail(new Error('PDF'))}
        onHttpError={() => job.fail(new Error('PDF'))}
        onMessage={(e) => {
          let m: { ready?: boolean; id?: string; ok?: boolean; result?: unknown; error?: string };
          try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
          if (m.ready) { ready.current = true; run(); return; }
          const j = jobs.get().find((x) => x.id === m.id);
          if (m.ok) j?.done(m.result); else j?.fail(new Error(m.error ?? 'PDF'));
        }}
      />
    </View>
  );
}
