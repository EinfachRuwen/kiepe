import { Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import { download } from '@/platform/api';
import { writeTemp } from '@/platform/files';
import { copyToast } from '@/ui';

export async function shareLink(url: string, title?: string, text?: string) {
  if (Platform.OS === 'web' && !(navigator as any).share) { await copyToast(url); return; }
  await Share.share(Platform.OS === 'ios' ? { url, ...(text ? { message: text } : {}) } : { message: text ? `${text}\n${url}` : url, title }, { dialogTitle: title }).catch(() => undefined);
}
/** Datei erzeugen und über das Teilen-Menü weitergeben (Sichern, AirDrop, Mail …). */
export async function shareFile(name: string, data: Uint8Array | string, type: string) {
  const uri = writeTemp(name, data, type);
  if (Platform.OS === 'web') { const a = document.createElement('a'); a.href = uri; a.download = name; a.click(); return; }
  await Sharing.shareAsync(uri, { mimeType: type, dialogTitle: name });
}
export async function shareDownload(path: string, name: string) {
  const f = await download(path);
  await shareFile(name, new Uint8Array(f.data), f.type.split(';')[0]);
}
