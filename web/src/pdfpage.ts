// Unsichtbare Hilfsseite für die Kiepe-App: PDFs liest überall derselbe Code (pdf.js braucht einen Browser).
// Die App lädt /pdf.html in einer WebView, reicht die Datei in Stücken herein und bekommt Text oder Rezept zurück.
// Die Datei verlässt das Gerät dabei nicht, die Seite sendet nichts.
interface Bridge { postMessage(s: string): void }
const app = (window as unknown as { ReactNativeWebView?: Bridge }).ReactNativeWebView;
const parts = new Map<string, string[]>();
const send = (m: unknown) => app?.postMessage(JSON.stringify(m));

function bytes(id: string): Uint8Array<ArrayBuffer> {
  const bin = atob((parts.get(id) ?? []).join(''));
  parts.delete(id);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
async function run(id: string, kind: 'text' | 'osta', name: string) {
  try {
    const data = bytes(id);
    const result = kind === 'text' ? await (await import('./lib/pdftext')).pdfText(data) : await (await import('./recipes/ostapdf')).readOstaPdf(new File([data], name, { type: 'application/pdf' }));
    send({ id, ok: true, result });
  } catch (e) { send({ id, ok: false, error: String((e as Error)?.message ?? e) }); }
}
(window as unknown as { kiepePdf: unknown }).kiepePdf = { add: (id: string, s: string) => { parts.set(id, [...(parts.get(id) ?? []), s]); }, run };
send({ ready: true });
