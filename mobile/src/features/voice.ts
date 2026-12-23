import { useEffect, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule as SR } from 'expo-speech-recognition';
import { toast } from '@web/store';
import { L } from './text';

export function speechSupported(): boolean { try { return SR.isRecognitionAvailable(); } catch { return false; } }

/** Spracheingabe: Zwischenstände über onText, am Ende onEnd. Gibt eine Funktion zum Abbrechen zurück. */
export function listen(lang: string, onText: (t: string, final: boolean) => void, onEnd: () => void): () => void {
  let over = false;
  let last = '';
  const subs = [
    SR.addListener('result', (e) => { const x = e.results[0]?.transcript ?? ''; if (x) { last = x; onText(x, e.isFinal); } }),
    SR.addListener('end', () => finish()),
    SR.addListener('error', (e) => { if (e.error === 'not-allowed') toast(L('Kiepe darf das Mikrofon nicht benutzen. Das lässt sich in den Einstellungen des Handys ändern.', 'Kiepe may not use the microphone. You can change that in your phone settings.')); finish(); }),
  ];
  const finish = () => { if (over) return; over = true; subs.forEach((s) => s.remove()); if (last) onText(last, true); onEnd(); };
  void (async () => {
    try {
      const p = await SR.requestPermissionsAsync();
      if (!p.granted) { toast(L('Ohne Mikrofon geht die Spracheingabe nicht.', 'Voice input needs the microphone.')); finish(); return; }
      if (over) return;
      SR.start({ lang: lang === 'en' ? 'en-US' : 'de-DE', interimResults: true, continuous: false, addsPunctuation: false });
    } catch { finish(); }
  })();
  return () => { try { SR.stop(); } catch { /* läuft nicht */ } finish(); };
}
/** Merkt sich einen laufenden Mitschnitt und beendet ihn, wenn die Ansicht verschwindet. */
export function useVoice(): [boolean, (lang: string, onText: (t: string) => void, onDone: (t: string) => void) => void] {
  const [stop, setStop] = useState<(() => void) | null>(null);
  useEffect(() => () => stop?.(), [stop]);
  return [!!stop, (lang, onText, onDone) => {
    if (stop) { stop(); return; }
    let text = '';
    const s = listen(lang, (x) => { text = x; onText(x); }, () => { setStop(null); if (text) onDone(text); });
    setStop(() => s);
  }];
}

/** Dauerhaft zuhören und auf Befehle reagieren (Kochmodus). `quiet` sagt, wann Gehörtes nicht zählt, etwa beim Vorlesen. */
export function useCommands<C extends string>(on: boolean, lang: string, find: (text: string) => C | null, onCmd: (c: C) => void, onFail: () => void, quiet: () => boolean) {
  const cb = useRef({ onCmd, onFail });
  cb.current = { onCmd, onFail };
  useEffect(() => {
    if (!on) return;
    let over = false;
    let used = 0; // so viel vom laufenden Mitschnitt ist schon ausgewertet
    let fails = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => { if (over) return; used = 0; try { SR.start({ lang: lang === 'en' ? 'en-US' : 'de-DE', interimResults: true, continuous: true, addsPunctuation: false }); } catch { /* läuft schon */ } };
    const subs = [
      SR.addListener('result', (e) => {
        const text = e.results[0]?.transcript ?? '';
        fails = 0;
        if (text.length < used) used = 0;
        if (quiet()) { used = text.length; return; }
        const cmd = find(text.slice(used));
        if (cmd) { used = text.length; cb.current.onCmd(cmd); }
        if (e.isFinal) used = 0;
      }),
      SR.addListener('error', (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || ++fails > 6) { over = true; toast(L('Die Sprachsteuerung ist gerade nicht möglich.', 'Voice control is not available right now.')); cb.current.onFail(); }
      }),
      SR.addListener('end', () => { if (!over) timer = setTimeout(start, 300); }),
    ];
    void SR.requestPermissionsAsync().then((p) => { if (p.granted) start(); else { over = true; toast(L('Ohne Mikrofon geht die Sprachsteuerung nicht.', 'Voice control needs the microphone.')); cb.current.onFail(); } }).catch(() => cb.current.onFail());
    return () => { over = true; clearTimeout(timer); subs.forEach((x) => x.remove()); try { SR.stop(); } catch { /* egal */ } };
  }, [on, lang]);
}
