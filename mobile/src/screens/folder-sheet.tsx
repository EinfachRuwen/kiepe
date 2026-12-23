import { useState } from 'react';
import { View } from 'react-native';
import { errorToast } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { loadLibrary, type Folder, type Library } from '@web/recipes/data';
import { matchRule, tagCounts, type FolderRule } from '@shared/recipe/search';
import { del, patch, post } from '@/platform/api';
import { Button, Chip, Field, Input, Row, Segmented, Select, Sheet, Switch, T, confirm } from '@/ui';

const clean = (r: FolderRule) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as FolderRule;
const num = (s: string) => Number(s.replace(/\D/g, '')) || undefined;

/** Ordner anlegen oder ändern, wahlweise als intelligenter Ordner mit Regel */
export function FolderSheet({ lib, folder, defaultBook, onClose, onDeleted }: { lib: Library; folder: Folder | null; defaultBook?: string; onClose: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [book, setBook] = useState(folder?.cookbookId ?? defaultBook ?? '');
  const [smart, setSmart] = useState(!!folder?.rule);
  const [rule, setRule] = useState<FolderRule>(folder?.rule ?? {});
  const [busy, setBusy] = useState(false);
  const mine = lib.recipes.filter((r) => r.cookbookId === book);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const body = { name: name.trim(), rule: smart ? clean(rule) : null };
      if (folder) await patch(`/api/recipe-folders/${folder.id}`, body); else await post('/api/recipe-folders', { ...body, cookbookId: book });
      await loadLibrary(true);
      onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!folder || !(await confirm(rt('folder.deleteConfirm', { f: folder.name }), { danger: true, ok: rt('common.delete') }))) return;
    try { await del(`/api/recipe-folders/${folder.id}`); await loadLibrary(true); onDeleted(); onClose(); } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open onClose={onClose} title={rt(folder ? 'folder.edit' : 'folder.new')} footer={<Row between>{folder ? <Button variant="danger" icon="trash" onPress={remove}>{rt('common.delete')}</Button> : <View />}<Button variant="primary" busy={busy} disabled={!name.trim()} onPress={save}>{rt('common.save')}</Button></Row>}>
      <Field label={rt('folder.name')}><Input value={name} onChangeText={setName} maxLength={60} /></Field>
      {!folder && lib.cookbooks.length > 1 && <Field label={rt('books.one')}><Select label={rt('books.one')} value={book} onChange={setBook} options={lib.cookbooks.filter((b) => b.role !== 'viewer').map((b) => ({ value: b.id, label: b.name }))} /></Field>}
      <Switch checked={smart} onChange={setSmart} label={rt('folder.smart')} hint={rt('folder.smartHint')} />
      {smart && (
        <>
          <Field label={rt('rule.tags')}><Row wrap gap={8}>{tagCounts(mine).slice(0, 30).map((t) => { const on = !!rule.tags?.includes(t.name); return <Chip key={t.name} on={on} onPress={() => setRule({ ...rule, tags: on ? (rule.tags ?? []).filter((x) => x !== t.name) : [...(rule.tags ?? []), t.name] })}>{t.name}</Chip>; })}</Row></Field>
          {(rule.tags?.length ?? 0) > 1 && <Segmented label={rt('rule.tags')} value={rule.anyTags ? 'any' : 'all'} onChange={(v) => setRule({ ...rule, anyTags: v === 'any' })} options={[{ value: 'all', label: rt('rule.allTags') }, { value: 'any', label: rt('rule.anyTags') }]} />}
          <Field label={rt('rule.maxMinutes')}><Input keyboardType="number-pad" value={rule.maxMinutes ? String(rule.maxMinutes) : ''} onChangeText={(v) => setRule({ ...rule, maxMinutes: num(v) })} /></Field>
          <Field label={rt('rule.minRating')}><Select label={rt('rule.minRating')} value={String(rule.minRating ?? '')} onChange={(v) => setRule({ ...rule, minRating: Number(v) || undefined })} options={[{ value: '', label: '–' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: '★'.repeat(n) }))]} /></Field>
          <Field label={rt('rule.query')} hint={rt('rule.queryHint')}><Input value={rule.query ?? ''} onChangeText={(v) => setRule({ ...rule, query: v || undefined })} autoCapitalize="none" /></Field>
          <Switch checked={!!rule.favorite} onChange={(v) => setRule({ ...rule, favorite: v || undefined })} label={rt('rule.favorite')} />
          <Switch checked={!!rule.neverCooked} onChange={(v) => setRule({ ...rule, neverCooked: v || undefined })} label={rt('rule.neverCooked')} />
          <Field label={rt('rule.notCooked')}><Input keyboardType="number-pad" value={rule.notCookedDays ? String(rule.notCookedDays) : ''} onChangeText={(v) => setRule({ ...rule, notCookedDays: num(v) })} /></Field>
          <T size="sm" tone="ink2" num>{rt('folder.preview', { n: mine.filter((r) => matchRule(r, rule)).length })}</T>
        </>
      )}
    </Sheet>
  );
}
