// Profil: das Blatt hinter dem Profil-Symbol auf „Heute“ (und unten in der Seitenleiste am Desktop).
// Hier liegt, was man seltener braucht: Kundenkarten, Vorrat und Listen, Statistik, Einstellungen, Verwaltung.
import { Glyph, Icon, Sheet } from '../ui';
import { getLang, t } from '../i18n';
import { useStore } from '../store';

export function Profile({ open, onClose, onNewList }: { open: boolean; onClose: () => void; onNewList: () => void }) {
  const me = useStore((s) => s.me);
  const lists = useStore((s) => s.lists);
  const pantry = lists.filter((l) => l.kind === 'pantry');
  const others = lists.filter((l) => l.kind !== 'pantry');
  const row = (l: (typeof lists)[number]) => (
    <li key={l.id}><a href={`/lists/${l.id}`}><Icon name={l.icon} size={28} /><span class="grow">{l.name}</span>{!!l.openCount && <span class="count">{l.openCount}</span>}</a></li>
  );
  return (
    <Sheet open={open} onClose={onClose} title={t('profile.title')}>
      <div class="profile">
        {me && <p class="profile-who"><strong>{me.name}</strong><span>{me.email}</span></p>}
        <ul class="more-list profile-main" onClick={onClose}>
          <li><a href="/cards" class="profile-big"><Glyph name="card" size={24} /><span class="grow">{t('nav.cards')}</span><Glyph name="forward" size={18} /></a></li>
          <li><a href="/stats"><Glyph name="chart" />{t('nav.stats')}</a></li>
          <li><a href="/bons"><Glyph name="file" />{getLang() === 'en' ? 'Receipts' : 'Bons'}</a></li>
          <li><a href="/settings"><Glyph name="gear" />{t('nav.settings')}</a></li>
          {me?.role === 'admin' && <li><a href="/admin"><Glyph name="shield" />{t('nav.admin')}</a></li>}
        </ul>
        {others.length > 0 && (
          <section>
            <h3 class="profile-h">{t('profile.lists')}</h3>
            <ul class="more-list" onClick={onClose}>{others.map(row)}</ul>
          </section>
        )}
        {pantry.length > 0 && (
          <section>
            <h3 class="profile-h">{t('profile.pantry')}</h3>
            <ul class="more-list" onClick={onClose}>{pantry.map(row)}</ul>
          </section>
        )}
        <ul class="more-list" onClick={onClose}><li><button type="button" onClick={onNewList}><Glyph name="plus" />{t('nav.newList')}</button></li></ul>
      </div>
    </Sheet>
  );
}
