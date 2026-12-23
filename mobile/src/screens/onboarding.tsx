import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInRight, FadeOutLeft } from 'react-native-reanimated';
import { addItems, applyUser, createList, entryToInput, errorToast, getMatcher, getState, itemLabel, refreshList, removeItem, setState, setStatus, useStore, type Item } from '@web/store';
import { ix } from '@web/lib/introText';
import { STARTER_ITEMS, markOnboarded } from '@web/lib/hints';
import { safeSet } from '@web/lib/storage';
import { parseEntry } from '@shared/parser';
import { normalize } from '@shared/normalize';
import { get, patch, post } from '@/platform/api';
import { D3, useTheme } from '@/theme';
import { Button, Col, Input, ItemPic, Line, Press, Row, Screen, Spinner, T, buzz } from '@/ui';
import { LinkBox } from './code';
import { StrikeText } from './tile';

/** Einstieg in drei Schritten: Name, Haushalt, erste Liste. Jeder Schritt lässt sich überspringen. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const me = useStore((s) => s.me)!;
  const { c } = useTheme();
  const [step, setStep] = useState(1);
  const next = () => setStep((s) => s + 1);
  const finish = () => { markOnboarded(me.id); onDone(); };
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: c.paper }]}>
      <Screen room="table" max={480}>
        <Row between style={{ minHeight: 44, marginBottom: 32 }}><T size="sm" tone="ink2">{ix('ob.of', { n: step })}</T>{step < 3 && <Button variant="quiet" onPress={next}>{ix('ob.skip')}</Button>}</Row>
        <Animated.View key={step} entering={FadeInRight.duration(D3)} exiting={FadeOutLeft.duration(120)}>
          {step === 1 ? <NameStep onNext={next} /> : step === 2 ? <HouseholdStep onNext={next} /> : <ListStep onDone={finish} />}
        </Animated.View>
      </Screen>
    </View>
  );
}
const H = ({ children }: { children: string }) => <T size="2xl" serif w={500} accessibilityRole="header">{children}</T>;

function NameStep({ onNext }: { onNext: () => void }) {
  const me = useStore((s) => s.me)!;
  const [name, setName] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const v = name.trim();
    if (!v || busy) return;
    if (v !== me.name) {
      setBusy(true);
      try { await patch('/api/me', { name: v }); const u = { ...getState().me!, name: v }; applyUser(u); setState({ me: u }); safeSet('kiepe.me', JSON.stringify(u)); } catch (e) { errorToast(e); setBusy(false); return; }
    }
    onNext();
  };
  return <Col gap={16}><H>{ix('ob.name.h')}</H><T tone="ink2">{ix('ob.name.sub')}</T><Input value={name} onChangeText={setName} maxLength={60} autoComplete="name" accessibilityLabel={ix('ob.name.label')} returnKeyType="next" onSubmitEditing={save} /><Button variant="primary" full busy={busy} disabled={!name.trim()} onPress={save}>{ix('ob.next')}</Button></Col>;
}
function HouseholdStep({ onNext }: { onNext: () => void }) {
  const me = useStore((s) => s.me)!;
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      if (!(await get<{ household: unknown }>('/api/household')).household) await post('/api/household', { name: ix('ob.house.name', { n: me.name }) });
      setLink((await post<{ url: string }>('/api/household/invite', {})).url);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  if (link) return <Col gap={16}><H>{ix('ob.house.with')}</H><T tone="ink2">{ix('ob.house.link')}</T><LinkBox qr url={link} title={ix('ob.house.name', { n: me.name })} /><Button variant="primary" full onPress={onNext}>{ix('ob.next')}</Button></Col>;
  return (
    <Col gap={16}>
      <H>{ix('ob.house.h')}</H>
      <Col>
        <Line minHeight={72} lead="user" title={ix('ob.house.alone')} sub={ix('ob.house.aloneSub')} disabled={busy} chevron onPress={onNext} />
        <Line minHeight={72} lead="users" title={ix('ob.house.with')} sub={ix('ob.house.withSub')} disabled={busy} chevron onPress={share} />
        <Line minHeight={72} lead="clock" title={ix('ob.house.later')} sub={ix('ob.house.laterSub')} disabled={busy} chevron last onPress={onNext} />
      </Col>
    </Col>
  );
}
async function targetList(): Promise<string> {
  const s = getState();
  return s.lists.find((l) => l.id === s.me?.default_list_id)?.id ?? s.lists.find((l) => l.kind === 'shopping')?.id ?? createList(ix('ob.list.h'), 'shopping');
}
function ListStep({ onDone }: { onDone: () => void }) {
  const [listId, setListId] = useState<string | null>(null);
  const items = useStore((s) => (listId ? s.details[listId]?.items : undefined)) ?? [];
  const started = useRef(false);
  const added = useRef(new Set<string>());
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const id = await targetList();
        await refreshList(id);
        // Was schon auf der Liste steht, bleibt unberührt: nur Fehlendes anlegen
        const have = new Set((getState().details[id]?.items ?? []).map((i) => normalize(i.name)));
        const missing = STARTER_ITEMS.filter((n) => !have.has(normalize(n)));
        added.current = new Set(missing.map(normalize));
        if (missing.length) await addItems(id, missing.map((n) => entryToInput(parseEntry(n, getMatcher()))));
        setListId(id);
      } catch (e) { errorToast(e); }
    })();
  }, []);
  const mine = STARTER_ITEMS.map((n) => items.find((i) => normalize(i.name) === normalize(n))).filter((x): x is Item => !!x);
  const without = async () => {
    if (listId) for (const i of mine.filter((x) => added.current.has(normalize(x.name)))) await removeItem(listId, i.id, { record: false }).catch(() => undefined);
    onDone();
  };
  return (
    <Col gap={16}>
      <H>{ix('ob.list.h')}</H><T tone="ink2">{ix('ob.list.sub')}</T>
      {!listId ? <Spinner /> : (
        <Col>{mine.map((r) => (
          <Press key={r.id} accessibilityState={{ checked: r.status === 'done' }} onPress={() => { buzz.light(); void setStatus(listId, r, r.status === 'done' ? 'open' : 'done').catch(errorToast); }}>
            <Row gap={16} style={{ minHeight: 72 }}><ItemPic item={r} size={48} /><StrikeText done={r.status === 'done'} size="lg" tone={r.status === 'done' ? 'ink3' : 'ink'}>{itemLabel(r)}</StrikeText></Row>
          </Press>
        ))}</Col>
      )}
      <Button variant="primary" full onPress={onDone}>{ix('ob.list.done')}</Button>
      <Button variant="quiet" onPress={() => void without()}>{ix('ob.list.without')}</Button>
    </Col>
  );
}
