#!/usr/bin/env node
// Signiert die gebauten Kurzbefehle (shortcuts/unsigned/*.shortcut) und legt sie nach public/kurzbefehle/,
// von wo Kiepe sie unter /kurzbefehle/<Name>.shortcut zum Laden anbietet. iOS/macOS importieren seit iOS 15 nur
// signierte Kurzbefehle.
//
//   node scripts/sign-shortcuts.mjs            → auf dem Mac mit `shortcuts sign`, sonst über HubSign (RoutineHub)
//   node scripts/sign-shortcuts.mjs --hubsign  → immer HubSign
//   node scripts/sign-shortcuts.mjs --mac      → immer `shortcuts sign` (nur macOS 12+, mit iCloud angemeldet)
//
// Die Dateien enthalten weder Adresse noch Token (die kommen erst beim Verbinden aufs iPhone), signieren lässt
// sich also gefahrlos über einen Dienst. Anleitung: docs/KURZBEFEHLE.md
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IN = join(ROOT, 'shortcuts', 'unsigned');
const OUT = join(ROOT, 'public', 'kurzbefehle');
const HUBSIGN = 'https://hubsign.routinehub.services/sign';

const want = process.argv.includes('--hubsign') ? 'hubsign' : process.argv.includes('--mac') ? 'mac' : platform() === 'darwin' ? 'mac' : 'hubsign';
const { shortcuts } = JSON.parse(readFileSync(join(IN, 'manifest.json'), 'utf8'));
mkdirSync(OUT, { recursive: true });

// über curl: der Dienst liegt hinter einem Bot-Schutz, der Nodes eingebautes fetch abweist
function hubsign(name, xml) {
  const dir = mkdtempSync(join(tmpdir(), 'kiepe-sign-'));
  try {
    const body = join(dir, 'body.json');
    const out = join(dir, 'out.shortcut');
    writeFileSync(body, JSON.stringify({ shortcutName: name, shortcut: xml }));
    const code = execFileSync('curl', ['-sS', '--retry', '3', '-m', '120', '-o', out, '-w', '%{http_code}', '-X', 'POST', HUBSIGN, '-H', 'Content-Type: application/json', '--data-binary', `@${body}`], { encoding: 'utf8' });
    if (code !== '200') throw new Error(`HubSign antwortet mit ${code}`);
    return readFileSync(out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function macSign(file) {
  const dir = mkdtempSync(join(tmpdir(), 'kiepe-sign-'));
  try {
    // `shortcuts sign` verlangt eine binäre Property List
    const bin = join(dir, 'in.shortcut');
    const out = join(dir, 'out.shortcut');
    execFileSync('plutil', ['-convert', 'binary1', '-o', bin, file]);
    execFileSync('shortcuts', ['sign', '--mode', 'anyone', '--input', bin, '--output', out], { stdio: ['ignore', 'ignore', 'inherit'] });
    return readFileSync(out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const keep = new Set();
const sources = {};
for (const s of shortcuts) {
  const file = join(IN, s.file);
  const signed = want === 'mac' ? macSign(file) : hubsign(s.name, readFileSync(file, 'utf8'));
  // signierte Kurzbefehle sind „Apple Encrypted Archives“ (beginnen mit AEA1)
  if (signed.subarray(0, 4).toString('latin1') !== 'AEA1') throw new Error(`${s.name}: Antwort ist kein signierter Kurzbefehl`);
  writeFileSync(join(OUT, s.file), signed);
  keep.add(s.file);
  sources[s.file] = createHash('sha256').update(readFileSync(file)).digest('hex');
  console.log(`${s.name}: signiert (${want === 'mac' ? 'shortcuts sign' : 'HubSign'}, ${Math.round(signed.length / 1024)} KB) → public/kurzbefehle/${s.file}`);
}
// alte Dateien weg, Liste für die Seite /kurzbefehle
for (const f of readdirSync(OUT)) if (f.endsWith('.shortcut') && !keep.has(f)) rmSync(join(OUT, f));
// `source` = Prüfsumme der unsignierten Datei: tests/shortcuts.test.ts merkt so, wenn neu signiert werden muss
const manifest = JSON.parse(readFileSync(join(IN, 'manifest.json'), 'utf8'));
manifest.shortcuts = manifest.shortcuts.map((x) => ({ ...x, source: sources[x.file] }));
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ ...manifest, signedAt: new Date().toISOString().slice(0, 10), signedWith: want }, null, 2) + '\n');
