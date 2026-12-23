// Prüft, was am Ende wirklich in den Apps steht. Bausteine können sich gegenseitig Rechte wegnehmen
// (etwa Kamera ohne Ton → Mikrofon weg); fehlt auf iOS ein Text, beendet das System die App beim Zugriff.
import { execSync } from 'node:child_process';
const out = execSync('npx expo config --type introspect --json', { encoding: 'utf8', maxBuffer: 1e8, env: { ...process.env, EXPO_NO_TELEMETRY: '1' } });
const cfg = JSON.parse(out.slice(out.indexOf('{')));
const mods = cfg._internal?.modResults ?? {};
const plist = mods.ios?.infoPlist ?? {}, ent = mods.ios?.entitlements ?? {};
const uses = (mods.android?.manifest?.manifest?.['uses-permission'] ?? []).map((p) => p.$);
const has = (n) => { const all = uses.filter((p) => p['android:name'] === `android.permission.${n}`); return all.length > 0 && all.every((p) => p['tools:node'] !== 'remove'); };
const bad = [];
for (const k of ['Camera', 'Microphone', 'SpeechRecognition', 'PhotoLibrary', 'FaceID', 'LocationWhenInUse', 'LocationAlwaysAndWhenInUse', 'LocalNetwork']) {
  const v = plist[`NS${k}UsageDescription`];
  if (!v || !/Kiepe|Damit/.test(v)) bad.push(`iOS: Text für ${k} fehlt oder ist nicht unserer (${v})`);
}
for (const [k, v] of Object.entries(plist)) if (/UsageDescription$/.test(k) && /Allow \$\(/.test(v)) bad.push(`iOS: ${k} ist noch der englische Standardtext`);
if (ent['aps-environment']) bad.push('iOS: aps-environment ist gesetzt, damit lässt sich die App nicht mit kostenlosem Konto signieren');
for (const p of ['RECORD_AUDIO', 'CAMERA', 'USE_EXACT_ALARM', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION']) if (!has(p)) bad.push(`Android: ${p} fehlt`);
for (const p of ['WRITE_SETTINGS', 'SYSTEM_ALERT_WINDOW', 'READ_MEDIA_IMAGES']) if (has(p)) bad.push(`Android: ${p} ist überflüssig`);
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log('Rechte und Texte sind vollständig.');
