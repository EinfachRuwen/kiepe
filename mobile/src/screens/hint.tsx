import { useHint, type HintId } from '@web/lib/hints';
import { ix } from '@web/lib/introText';
import { IconButton, Row, T } from '@/ui';
export function Hint({ id, text, active = true }: { id: HintId; text: string; active?: boolean }) {
  const [visible, close] = useHint(id, active);
  if (!visible) return null;
  return <Row gap={4} style={{ marginBottom: 8 }}><T size="sm" tone="ink2" style={{ flex: 1 }}>{text}</T><IconButton icon="close" size={16} label={ix('hint.close')} onPress={close} /></Row>;
}
