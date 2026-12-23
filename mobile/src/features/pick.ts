// Fotos und Dateien wählen, einheitlich als Upload (Adresse auf dem Gerät + Typ).
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { toast } from '@web/store';
import { typeOf, type Upload } from '@/platform/files';
import { L } from './text';

const fromAsset = (a: ImagePicker.ImagePickerAsset): Upload => ({ uri: a.uri, type: a.mimeType ?? typeOf(a.fileName ?? a.uri), name: a.fileName ?? undefined, width: a.width, height: a.height });

export async function pickPhotos(multiple = false): Promise<Upload[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: multiple, quality: 1, exif: false });
  return r.canceled ? [] : r.assets.map(fromAsset);
}
export async function takePhoto(): Promise<Upload | null> {
  const p = await ImagePicker.requestCameraPermissionsAsync();
  if (!p.granted) { toast(L('Kiepe darf die Kamera nicht benutzen. Das lässt sich in den Einstellungen des Handys ändern.', 'Kiepe may not use the camera. You can change that in your phone settings.')); return null; }
  try {
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    return r.canceled ? null : fromAsset(r.assets[0]);
  } catch { toast(L('Hier gibt es keine Kamera.', 'There is no camera here.')); return null; }
}
export async function pickFiles(types: string[] = ['*/*'], multiple = false): Promise<Upload[]> {
  const r = await DocumentPicker.getDocumentAsync({ type: types, multiple, copyToCacheDirectory: true });
  return r.canceled ? [] : r.assets.map((a) => ({ uri: a.uri, type: a.mimeType && a.mimeType !== 'application/octet-stream' ? a.mimeType : typeOf(a.name), name: a.name }));
}
