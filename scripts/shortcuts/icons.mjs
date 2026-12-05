// Symbole für die Karten-Menüs der Kurzbefehle (vCard-Fotos): runde Farbfläche mit weißem Kiepe-Symbol.
// Gerendert mit Playwright (Chromium) aus den Symbolen von web/src/ui.tsx → shared/shortcut-icons.ts (Base64-PNG).
// Nur neu erzeugen, wenn sich Symbole oder Farben ändern:  node scripts/shortcuts/icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright'); // vorinstalliert oder per npx playwright

const ui = readFileSync(new URL('../../web/src/ui.tsx', import.meta.url), 'utf8');
const glyph = (name) => {
  const m = ui.match(new RegExp(`\\n  ${name}: '([^']+)'`));
  if (!m) throw new Error(`Symbol fehlt: ${name}`);
  return m[1];
};

// Name → [Kiepe-Symbol, Farbe]
export const ICONS = {
  add: ['plus', '#2f6b4f'],
  list: ['basket', '#2f6b4f'],
  lists: ['list', '#2f6b4f'],
  item: ['check', '#5b9a78', 72],
  today: ['pot', '#d9822b'],
  plan: ['calendar', '#3a74c4'],
  recipes: ['book', '#c2552f'],
  recipe: ['pot', '#c2552f'],
  clipboard: ['paste', '#7a5bc4'],
  receipt: ['camera', '#1f8a8a'],
  notify: ['bell', '#c4457a'],
  going: ['users', '#3a74c4'],
  done: ['check', '#2f6b4f'],
  ask: ['bell', '#d9822b'],
  message: ['edit', '#7a5bc4'],
  open: ['globe', '#5f6b73'],
  settings: ['gear', '#5f6b73'],
  update: ['sparkles', '#c4457a'],
  show: ['book', '#c2552f'],
  tomorrow: ['clock', '#3a74c4'],
  cooked: ['heart', '#c4457a'],
  share: ['share', '#5f6b73'],
  ok: ['check', '#5f6b73'],
  reconnect: ['link', '#c2552f'],
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 120, height: 120 }, deviceScaleFactor: 1 });
const out = {};
for (const [name, [g, color, size = 120]] of Object.entries(ICONS)) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <svg width="${size}" height="${size}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
      <circle cx="60" cy="60" r="60" fill="${color}"/>
      <g transform="translate(30 30) scale(2.5)" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${glyph(g)}"/></g>
    </svg></body></html>`);
  out[name] = (await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })).toString('base64');
}
await browser.close();
const body = Object.entries(out).map(([k, b]) => `  ${k}: '${b}',`).join('\n');
writeFileSync(new URL('../../shared/shortcut-icons.ts', import.meta.url), `// Erzeugt von scripts/shortcuts/icons.mjs – nicht von Hand ändern.\n// Symbole (PNG, 120×120 bzw. 72×72, Base64) für die Karten-Menüs der Kurzbefehle.\nexport const SHORTCUT_ICONS = {\n${body}\n} as const;\nexport type ShortcutIcon = keyof typeof SHORTCUT_ICONS;\n`);
console.log(`${Object.keys(out).length} Symbole, ${Math.round(Object.values(out).join('').length / 1024)} KB`);
