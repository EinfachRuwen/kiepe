import { useEffect, useRef, useState } from 'preact/hooks';
import { entryToInput, errorToast, getMatcher, toast, useStore } from '../store';
import { parseInput } from '../../../shared/parser';
import { collectEntries, quickAddMessage, resolveListRef } from '../../../shared/quickadd';
import { t, getLang } from '../i18n';
import { navigate } from '../router';
import { Button, Empty, Spinner } from '../ui';
import { addAndNotify } from './ListView';

/**
 * Schnell hinzufügen per Link, z. B. aus Siri/Kurzbefehle: /add?list=Einkauf&item=Milch&item=2%20kg%20Äpfel
 * oder /add?list=<id>&text=Milch,%20Brot. Ohne list gilt die Standardliste.
 * Kommt der Link von einer fremden Seite, fragt Kiepe vorher nach (niemand soll dir per Link etwas unterschieben).
 */
export function QuickAdd() {
  const lists = useStore((s) => s.lists);
  const me = useStore((s) => s.me)!;
  const params = new URLSearchParams(location.search);
  const ref = params.get('list');
  const raw = collectEntries({ item: params.getAll('item'), items: params.getAll('items'), text: params.get('text') ?? undefined });
  const target = resolveListRef(lists, ref, me.default_list_id);
  const foreign = (() => { try { return !!document.referrer && new URL(document.referrer).origin !== location.origin; } catch { return true; } })();
  const [asking, setAsking] = useState(foreign);
  const started = useRef(false);

  const run = async () => {
    if (started.current || !target) return;
    started.current = true;
    if (!raw) { navigate(`/lists/${target.id}`, true); return; }
    const entries = parseInput(raw, getMatcher()).slice(0, 100);
    try {
      await addAndNotify(target.id, entries.map(entryToInput));
      toast(quickAddMessage(entries.map((e) => (e.spec ? `${e.spec} ${e.name}` : e.name)), target.name, getLang()));
    } catch (e) { errorToast(e); }
    // Adresse ersetzen: Neuladen oder Zurück fügt nichts ein zweites Mal hinzu
    navigate(`/lists/${target.id}`, true);
  };

  useEffect(() => { if (!asking) void run(); }, [asking, target?.id]);

  if (!target) {
    return <div class="page"><Empty icon="basket" title={t('quick.noList', { name: ref ?? '' })}>{t('quick.noListHint')}</Empty></div>;
  }
  if (!asking) return <div class="center-pad"><Spinner /></div>;
  const names = parseInput(raw, getMatcher()).map((e) => (e.spec ? `${e.spec} ${e.name}` : e.name));
  return (
    <div class="page">
      <div class="empty">
        <h3>{t('quick.confirm', { list: target.name })}</h3>
        <p>{names.join(', ') || '–'}</p>
        <div class="row-actions">
          <Button variant="primary" icon="plus" disabled={!names.length} onClick={() => setAsking(false)}>{t('common.add')}</Button>
          <Button variant="quiet" onClick={() => navigate(`/lists/${target.id}`, true)}>{t('common.cancel')}</Button>
        </div>
      </div>
    </div>
  );
}
