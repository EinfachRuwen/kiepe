import { useState } from 'react';
import { Linking } from 'react-native';
import { errorToast, toast } from '@web/store';
import { forgetPlace, nearSupported, placeOf, rememberPlace, type NearResult } from '@/features/near';
import { L } from '@/features/text';
import { Button, Col, Input, Line, IconButton, SectionTitle, T } from '@/ui';

const WHY = (r: NearResult) => (r === 'location' ? L('Kiepe darf deinen Standort nicht sehen.', 'Kiepe may not see your location.')
  : r === 'always' ? L('Damit die Erinnerung auch bei geschlossener App kommt, braucht Kiepe den Standort „Immer“.', 'To remind you while closed, Kiepe needs location access set to “Always”.')
    : L('Mitteilungen sind für Kiepe gesperrt.', 'Notifications are blocked for Kiepe.'));
/** Erinnern, wenn man am Laden ankommt */
export function NearStore({ store }: { store: { id: string; name: string } }) {
  const [place, setPlace] = useState(() => placeOf(store.id));
  const [addr, setAddr] = useState('');
  const [busy, setBusy] = useState('');
  const [blocked, setBlocked] = useState<NearResult | null>(null);
  if (!nearSupported) return null;
  const save = async (address?: string) => {
    setBusy(address ? 'addr' : 'here'); setBlocked(null);
    try {
      const r = await rememberPlace(store, address);
      if (r === 'ok') { setPlace(placeOf(store.id)); setAddr(''); toast(L('Kiepe erinnert dich dort', 'Kiepe will remind you there')); }
      else if (r === 'notfound') toast(L('Diese Adresse habe ich nicht gefunden', 'Could not find that address'));
      else setBlocked(r);
    } catch (e) { errorToast(e); } finally { setBusy(''); }
  };
  return (
    <Col gap={12}>
      <SectionTitle>{L('Am Laden erinnern', 'Remind me at the store')}</SectionTitle>
      {place ? <Line lead="pin" title={place.label} sub={L('Kiepe meldet sich, wenn du ankommst und noch etwas fehlt.', 'Kiepe tells you when you arrive and something is missing.')} lines={2} last end={<IconButton icon="close" label={L('Ort vergessen', 'Forget place')} onPress={() => void forgetPlace(store.id).then(() => setPlace(null))} />} /> : (
        <>
          <T size="sm" tone="ink2">{L('Kiepe merkt sich den Ort nur auf diesem Gerät.', 'Kiepe keeps the place on this device only.')}</T>
          <Button icon="pin" busy={busy === 'here'} onPress={() => void save()}>{L('Ich bin gerade hier', 'I am here right now')}</Button>
          <Input value={addr} onChangeText={setAddr} placeholder={L('Oder Adresse eingeben', 'Or enter the address')} accessibilityLabel={L('Adresse des Ladens', 'Store address')} returnKeyType="search" onSubmitEditing={() => addr.trim() && void save(addr.trim())} />
          {!!addr.trim() && <Button busy={busy === 'addr'} onPress={() => void save(addr.trim())}>{L('Adresse merken', 'Save address')}</Button>}
        </>
      )}
      {blocked && <><T size="sm" tone="danger">{WHY(blocked)}</T><Button onPress={() => void Linking.openSettings()}>{L('Einstellungen öffnen', 'Open settings')}</Button></>}
    </Col>
  );
}
