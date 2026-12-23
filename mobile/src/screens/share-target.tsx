import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { setPendingFiles, takePendingShare } from '@/features/drafts';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import type { Upload } from '@/platform/files';
import { Button, Col, Empty, Header, Line, Row, Screen, Spinner } from '@/ui';

export default function ShareTarget({ files: stamp, failed }: { files?: string; failed?: string }) {
  const [files, setFiles] = useState<Upload[] | null>(null);
  const [late, setLate] = useState(false);
  useEffect(() => { if (!stamp) return; const f = takePendingShare(); if (f.length) setFiles(f); }, [stamp]);
  useEffect(() => { const id = setTimeout(() => setLate(true), 5000); return () => clearTimeout(id); }, []);
  const use = (path: string) => { setPendingFiles(files!); go(path, true); };
  const plain = !!files && !files.some((f) => /^image\/|pdf$/.test(f.type));
  useEffect(() => { if (plain) use('/recipes/import'); }, [plain]); // Rezeptdateien anderer Apps
  if (!files && (failed || late)) return <Screen><Header title={L('Teilen', 'Share')} back="/" /><Empty icon="share" title={L('Es ist nichts angekommen', 'Nothing arrived')} action={<Button onPress={() => go('/', true)}>{L('Zu Kiepe', 'Go to Kiepe')}</Button>}>{L('Nimm in der anderen App den Link, oder kopiere den Text und füge ihn hier ein.', 'Use the link in the other app, or copy the text and paste it here.')}</Empty></Screen>;
  if (!files || plain) return <Screen><Spinner center /></Screen>;
  return (
    <Screen max={560}>
      <Header title={L('Was ist das?', 'What is this?')} back="/" />
      <Col gap={20}>
        <Row gap={8} wrap>{files.filter((f) => f.type.startsWith('image/')).slice(0, 5).map((f) => <Image key={f.uri} source={{ uri: f.uri }} style={{ width: 88, height: 88, borderRadius: 10 }} contentFit="cover" />)}</Row>
        <Col>
          <Line lead="book" title={L('Ein Rezept', 'A recipe')} sub={L('Kiepe liest Zutaten und Schritte aus.', 'Kiepe reads ingredients and steps.')} chevron onPress={() => use('/recipes/import')} />
          <Line lead="file" title={L('Ein Kassenbon', 'A receipt')} sub={L('Kiepe merkt sich Preise und Einkäufe.', 'Kiepe remembers prices and purchases.')} chevron last onPress={() => use('/bons')} />
        </Col>
      </Col>
    </Screen>
  );
}
