import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { t } from '@web/i18n';
import { Button, IconButton, Sheet, T, buzz } from '@/ui';
import { L } from './text';

const FOOD: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'qr', 'code39', 'itf14', 'pdf417', 'aztec'];
/** Kamera-Blatt für Strichcodes und QR-Codes. Meldet jeden Code genau einmal. */
export function ScanSheet({ onClose, onCode, title, hint, types = FOOD }: { onClose: () => void; onCode: (code: string, format: string) => void; title?: string; hint?: string; types?: BarcodeType[] }) {
  const [perm, ask] = useCameraPermissions();
  const [light, setLight] = useState(false);
  const hit = useRef(false);
  useEffect(() => { if (perm && !perm.granted && perm.canAskAgain) void ask(); }, [perm?.granted]);
  return (
    <Sheet open onClose={onClose} title={title ?? t('add.scan')}>
      {perm?.granted ? (
        <View style={{ height: 320, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
          <CameraView style={{ flex: 1 }} facing="back" enableTorch={light} barcodeScannerSettings={{ barcodeTypes: types }}
            onBarcodeScanned={({ data, type }) => { if (hit.current || !data) return; hit.current = true; buzz.done(); onCode(data, type); }} />
          <View style={{ position: 'absolute', right: 8, bottom: 8, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)' }}><IconButton icon="sparkles" color="#fff" label={L('Licht', 'Light')} active={light} onPress={() => setLight(!light)} /></View>
        </View>
      ) : perm && !perm.canAskAgain ? (
        <>
          <T tone="ink2">{L('Kiepe darf die Kamera nicht benutzen. Erlaube es in den Einstellungen des Handys.', 'Kiepe may not use the camera. Allow it in your phone settings.')}</T>
          <Button onPress={() => void Linking.openSettings()}>{L('Einstellungen öffnen', 'Open settings')}</Button>
        </>
      ) : <View style={{ height: 320 }} />}
      {hint && <T size="sm" tone="ink2">{hint}</T>}
    </Sheet>
  );
}
