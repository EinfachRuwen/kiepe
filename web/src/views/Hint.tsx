// Ruhiger Hinweis beim ersten Mal: ein Satz in ink-2 mit „Schließen“. Verschwindet nach dem Schließen oder dem ersten Benutzen.
import { useHint, type HintId } from '../lib/hints';
import { ix } from '../lib/introText';
import { Glyph } from '../ui';

export function Hint({ id, text, active = true }: { id: HintId; text: string; active?: boolean }) {
  const [visible, close] = useHint(id, active);
  if (!visible) return null;
  return (
    <p class="hint-once" role="note">
      <span>{text}</span>
      <button type="button" class="hint-x" aria-label={ix('hint.close')} onClick={close}><Glyph name="close" size={16} /></button>
    </p>
  );
}
