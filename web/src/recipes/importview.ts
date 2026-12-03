// Hilfen für die Import-Ansicht: Plattform und Account aus dem Quellnamen, Originaltext aus den Notizen.

/** „Instagram · @kochmitlea“ → Plattform und Account. Ohne Account bleibt nur die Quelle („chefkoch.de“). */
export function splitSource(sourceName: string, sourceUrl?: string | null): { platform: string; account: string } {
  const [first, ...rest] = sourceName.split(' · ');
  const account = rest.join(' · ').trim();
  let platform = first.trim();
  if (!platform && sourceUrl) { try { platform = new URL(sourceUrl).hostname.replace(/^www\./, ''); } catch { /* keine Adresse */ } }
  return { platform, account };
}

/** Der beim Import angehängte Originaltext („Originaltext (Instagram, @konto):\n…“), sonst leer. */
export function originalText(notes: string): string {
  const m = notes.match(/(?:^|\n)Originaltext(?: \([^)\n]*\))?:\n([\s\S]*)$/);
  return m ? m[1].trim() : '';
}

/** Zwei Buchstaben für den Platzhalter neben dem Account („@kochmitlea“ → „KO“). */
export const accountInitials = (account: string) => account.replace(/^@/, '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase();
