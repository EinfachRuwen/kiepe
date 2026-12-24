import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView } from 'react-native';
import { addItems, bumpQuantity, categoryName, entryToInput, errorToast, getMatcher, itemLabel, learn, realCatalogId, rememberOwn, toast, undo, undoLabel, updateItem, useStore, type AddInput } from '@web/store';
import { getLang, t } from '@web/i18n';
import { applyQty, hasOpt, hasQty, suggestSpecs, toggleOpt } from '@shared/specs';
import { parseEntry, parseInput, splitInput } from '@shared/parser';
import { normalize } from '@shared/normalize';
import type { CatalogItem } from '@shared/types';
import { lookupProduct } from '@/platform/device';
import { focusAdd } from '@/features/signal';
import { ScanSheet } from '@/features/scan';
import { speechSupported, useVoice } from '@/features/voice';
import { L } from '@/features/text';
import { Button, Chip, Col, IconButton, Input, ItemPic, Row, Sheet, T, buzz } from '@/ui';
import { Dock, Suggest } from './dock';

/** Macht einen Schritt rückgängig (den neuesten oder einen bestimmten) und sagt, was passiert ist. */
export async function undoAndTell(listId: string, entryId?: string) {
  try { const e = await undo(listId, entryId); toast(e ? t('undo.undone', { what: undoLabel(e) }) : t('undo.empty')); } catch (err) { errorToast(err); }
}
/** Fügt hinzu; steht ein Artikel schon offen auf der Liste, wird er hervorgehoben und „Menge +1“ angeboten. */
export async function addAndNotify(listId: string, inputs: AddInput[]) {
  const { already } = await addItems(listId, inputs);
  if (already.length === 1) {
    const it = already[0];
    toast(t('add.already', { name: itemLabel(it) }), { label: t('add.more'), run: () => void bumpQuantity(listId, it).catch(errorToast) });
  } else if (already.length > 1) toast(t('add.alreadyMany', { n: already.length }));
}

export const AddBar = memo(function AddBar({ listId, top }: { listId: string; top?: boolean }) {
  useStore((s) => s.catalog);
  const [text, setText] = useState('');
  const [paste, setPaste] = useState(false);
  const [scan, setScan] = useState(false);
  const [listening, voice] = useVoice();
  const input = useRef<any>(null);
  const matcher = getMatcher();
  const [just, setJust] = useState<{ name: string; category: string } | null>(null);
  useEffect(() => { if (!just) return; const id = setTimeout(() => setJust(null), 25000); return () => clearTimeout(id); }, [just]);
  useEffect(() => focusAdd.sub(() => input.current?.focus()), []);

  const parts = splitInput(text);
  const multi = parts.length > 1;
  const last = parts[parts.length - 1] ?? '';
  const parsed = last ? parseEntry(last) : null; // ohne Katalog: nur die Menge abtrennen
  const query = parsed?.name ?? '';
  const suggestions = useMemo(() => (query && !multi ? matcher.search(query, 8) : []), [query, multi, matcher]);

  // Doppeltes Absenden (Enter-Wiederholung, Eigenheiten mancher Tastaturen) zählt nur einmal
  const lastSubmit = useRef({ key: '', at: 0 });
  const once = (key: string) => {
    const now = Date.now();
    if (lastSubmit.current.key === key && now - lastSubmit.current.at < 1500) return false;
    lastSubmit.current = { key, at: now };
    return true;
  };
  const submitAll = async (raw = text) => {
    const entries = parseInput(raw, matcher);
    if (!entries.length || !once(`all:${raw.trim().toLowerCase()}`)) return;
    setText(''); buzz.light();
    const inputs = entries.map(entryToInput);
    if (inputs.length === 1) setJust({ name: inputs[0].name, category: inputs[0].category ?? 'other' });
    await addAndNotify(listId, inputs).catch(errorToast);
  };
  const customName = query ? query.charAt(0).toUpperCase() + query.slice(1) : '';
  /** Eigener Artikel genau so, wie er getippt wurde (ohne Korrektur) */
  const addCustom = async () => {
    if (!customName || !once(`custom:${customName.toLowerCase()}`)) return;
    const hint = matcher.best(customName, 0.5);
    const icon = hint?.item.i ?? 'basket', category = hint?.item.c ?? 'other';
    setText(''); setJust({ name: customName, category }); buzz.light();
    await addAndNotify(listId, [{ name: customName, catalogId: null, icon, category, spec: parsed?.spec ?? '' }]).catch(errorToast);
    void learn(customName, { name: customName, icon, category });
    rememberOwn(customName, icon, category);
  };
  const pick = async (item: CatalogItem) => {
    const spec = parsed?.spec ?? '';
    if (!once(`pick:${item.id}:${spec}`)) return;
    // Korrektur lernen, wenn nicht der erste Vorschlag gewählt wurde
    if (query && suggestions[0] && suggestions[0].item.id !== item.id && realCatalogId(item.id)) void learn(query, { catalogId: item.id });
    setText(''); setJust({ name: item.de, category: item.c }); buzz.light();
    await addAndNotify(listId, [{ name: item.de, catalogId: realCatalogId(item.id), icon: item.i, category: item.c, spec }]).catch(errorToast);
  };
  const guess = (p: ReturnType<typeof parseInput>[number]) => p.item?.i ?? p.hint?.i ?? matcher.guessIcon(p.name);
  const panel = text.trim() ? (multi ? (
    <>
      {parseInput(text, matcher).map((p, i) => <Suggest key={i} lead={<ItemPic item={{ name: p.name, icon: guess(p), catalogId: p.item?.id ?? null }} size={40} />} title={p.name} spec={p.spec} />)}
      <T size="sm" tone="ink3" style={{ paddingVertical: 10 }}>{t('add.enterHint')}</T>
    </>
  ) : (
    <>
      {suggestions.map((s) => <Suggest key={s.item.id} lead={<ItemPic item={{ name: s.item.de, icon: s.item.i, catalogId: s.item.id }} size={40} />} title={getLang() === 'en' ? s.item.en : s.item.de} spec={parsed?.spec} end={categoryName(s.item.c)} onPress={() => void pick(s.item)} />)}
      {!!customName && <Suggest last lead={<ItemPic item={{ name: customName, icon: matcher.guessIcon(query), catalogId: null }} size={40} />} title={t('add.custom', { name: customName })} onPress={() => void addCustom()} />}
    </>
  )) : just ? <QuickSpec listId={listId} {...just} onDone={() => setJust(null)} /> : null;
  return (
    <>
      <Dock inputRef={input} top={top} value={text} onChangeText={setText} onSubmitEditing={() => void submitAll()} placeholder={listening ? t('add.listening') : t('add.placeholder')} accessibilityLabel={t('add.placeholder')}
        actions={text ? <IconButton icon="up" label={t('common.add')} active onPress={() => void submitAll()} /> : (
          <>
            {speechSupported() && <IconButton icon="mic" label={t('add.voice')} active={listening} onPress={() => voice(getLang(), setText, (x) => void submitAll(x))} />}
            <IconButton icon="scan" label={t('add.scan')} onPress={() => setScan(true)} />
            <IconButton icon="paste" label={t('add.paste')} onPress={() => setPaste(true)} />
          </>
        )}>{panel}</Dock>
      <PasteSheet open={paste} onClose={() => setPaste(false)} onSubmit={(s) => { setPaste(false); void submitAll(s); }} />
      {scan && <ScanSheet onClose={() => setScan(false)} onCode={async (code) => {
        setScan(false);
        const name = await lookupProduct(code).catch(() => null);
        if (name) await submitAll(name); else toast(L(`Produkt ${code} nicht gefunden`, `Product ${code} not found`));
      }} />}
    </>
  );
});
/** Direkt nach dem Hinzufügen: Menge und Sorte mit einem Tipp, das Feld bleibt für den nächsten Artikel bereit. */
function QuickSpec({ listId, name, category, onDone }: { listId: string; name: string; category: string; onDone: () => void }) {
  const item = useStore((s) => s.details[listId]?.items.find((i) => normalize(i.name) === normalize(name) && i.status === 'open'));
  const sug = useMemo(() => suggestSpecs(name, category), [name, category]);
  if (!item) return null;
  const spec = item.spec ?? '';
  const set = (v: string) => { buzz.tap(); void updateItem(listId, item.id, { spec: v }).catch(errorToast); };
  const line = (xs: string[], on: (x: string) => boolean, tap: (x: string) => void) => xs.length > 0 && (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 8 }}>{xs.map((x) => <Chip key={x} on={on(x)} onPress={() => tap(x)}>{x}</Chip>)}</ScrollView>
  );
  return (
    <Col gap={8} style={{ paddingVertical: 8 }}>
      <Row between><T w={500} lines={1} style={{ flex: 1 }}>{name}{!!spec && <T tone="ink2">  {spec}</T>}</T><Pressable accessibilityRole="button" hitSlop={12} onPress={onDone}><T size="sm" w={500} tone="accent">{t('quickspec.done')}</T></Pressable></Row>
      {line(sug.qty.slice(0, 8), (q) => hasQty(spec, q), (q) => set(applyQty(spec, q)))}
      {line(sug.opts.slice(0, 10), (o) => hasOpt(spec, o), (o) => set(toggleOpt(spec, o)))}
    </Col>
  );
}
function PasteSheet({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (s: string) => void }) {
  const [v, setV] = useState('');
  const n = splitInput(v).length;
  return (
    <Sheet open={open} onClose={onClose} title={t('add.paste')} footer={<Button variant="primary" full disabled={!n} onPress={() => { onSubmit(v); setV(''); }}>{L(`${n} Artikel hinzufügen`, `Add ${n} items`)}</Button>}>
      <Input multiline value={v} onChangeText={setV} placeholder={'Milch\n2 kg Kartoffeln\n- Brot\n…'} style={{ minHeight: 200 }} />
    </Sheet>
  );
}
