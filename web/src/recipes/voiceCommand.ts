/** Gesprochene Befehle im Kochmodus (Web und App). */
export type Cmd = 'next' | 'back' | 'timer' | 'repeat' | 'ingredients' | 'stop';
export function voiceCommand(text: string): Cmd | null {
  const t = text.toLowerCase();
  if (/\b(weiter|nächste[rs]?|vor|next|forward|okay weiter)\b/.test(t)) return 'next';
  if (/\b(zurück|vorherige[rs]?|back|previous)\b/.test(t)) return 'back';
  if (/\b(timer|wecker|uhr stellen|start timer)\b/.test(t)) return 'timer';
  if (/\b(wiederhol|nochmal|vorlesen|lies|repeat|read)\w*/.test(t)) return 'repeat';
  if (/\b(zutaten|ingredients)\b/.test(t)) return 'ingredients';
  if (/\b(stopp|stop|aus|ende|beenden)\b/.test(t)) return 'stop';
  return null;
}
