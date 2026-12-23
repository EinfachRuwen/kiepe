import { getLang } from '@web/i18n';
/** Texte, die es nur in der App gibt: Deutsch und Englisch nebeneinander. */
export const L = (de: string, en: string) => (getLang() === 'en' ? en : de);
