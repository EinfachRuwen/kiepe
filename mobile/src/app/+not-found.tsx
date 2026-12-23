import { t } from '@web/i18n';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { Button, Empty, Header, Screen } from '@/ui';
export default function NotFound() { return <Screen><Header title="" back="/" /><Empty icon="basket" title={L('Diese Seite gibt es nicht', 'This page does not exist')} action={<Button variant="primary" onPress={() => go('/', true)}>{t('nav.today')}</Button>} /></Screen>; }
