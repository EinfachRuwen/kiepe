import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { renderCode } from '@web/lib/barcode';
import { t } from '@web/i18n';
import { shareLink } from '@/features/share';
import { Button, Col, Press, Row, T, copyToast } from '@/ui';

/** QR- oder Strichcode, immer dunkel auf Weiß, damit Kassen und Kameras ihn lesen. */
export function Code({ kind = 'qr', value, size = 200 }: { kind?: string; value: string; size?: number }) {
  const svg = renderCode(kind as 'qr', value);
  if (!svg) return null;
  const flat = !/^(qr|aztec|datamatrix|pdf417)/i.test(kind);
  return <View accessibilityLabel={kind === 'qr' ? 'QR-Code' : value} accessibilityRole="image" style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12, alignSelf: 'center' }}><SvgXml xml={svg} color="#000" width={flat ? Math.round(size * 1.4) : size} height={flat ? Math.round(size * 0.5) : size} /></View>;
}
/** Ein Link zum Weitergeben: QR-Code, Adresse, Teilen, Kopieren */
export function LinkBox({ url, title, text, qr, hint }: { url: string; title: string; text?: string; qr?: boolean; hint?: string }) {
  return (
    <Col gap={12}>
      {qr && <Code value={url} />}
      <Press onPress={() => void copyToast(url)}><T size="sm" tone="ink2" center={qr} selectable>{url}</T></Press>
      <Row gap={8}><Button variant="primary" icon="share" onPress={() => void shareLink(url, title, text)}>{t('list.share')}</Button><Button icon="copy" onPress={() => void copyToast(url)}>{t('common.copy')}</Button></Row>
      {!!hint && <T size="sm" tone="ink3">{hint}</T>}
    </Col>
  );
}
