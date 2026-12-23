// Erzeugt src/generated/* und assets/* aus den Bildern in ../public. Aufruf: npm run assets
// Alle Lebensmittelfotos und Icons stecken in der App: sofort da, auch ohne Netz im Laden.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const pub = at('../../public/');
const gen = at('../src/generated/');
const out = at('../assets/');
mkdirSync(gen, { recursive: true });
mkdirSync(out, { recursive: true });

const head = '// Erzeugt von scripts/assets.mjs, nicht von Hand ändern.\n';
for (const [dir, name] of [['i', 'pics'], ['ingredients', 'ingredients']]) {
  const files = readdirSync(pub + dir).filter((f) => f.endsWith('.webp')).sort();
  const seen = new Map();
  for (const f of files) {
    // Android macht aus Dateinamen Ressourcennamen (nur a-z, 0-9, _): Doppelte fielen dort still zusammen
    const k = f.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (seen.has(k)) throw new Error(`Gleicher Ressourcenname unter Android: ${f} und ${seen.get(k)}`);
    seen.set(k, f);
  }
  writeFileSync(`${gen}${name}.ts`, `${head}export const ${name}: Record<string, () => number> = {\n${files.map((f) => `  '${f.slice(0, -5)}': () => require('../../../public/${dir}/${f}'),`).join('\n')}\n};\n`);
  const mb = files.reduce((s, f) => s + statSync(`${pub}${dir}/${f}`).size, 0) / 1e6;
  console.log(`${name}: ${files.length} Bilder, ${mb.toFixed(1)} MB`);
}

const sprites = {};
for (const file of ['icons.svg', 'icons-extra.svg']) {
  const s = readFileSync(pub + file, 'utf8');
  for (const m of s.matchAll(/<symbol id="([^"]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)) sprites[m[1]] = [m[2], m[3]];
}
writeFileSync(`${gen}sprites.json`, JSON.stringify(sprites));
console.log(`sprites: ${Object.keys(sprites).length}`);

const { Resvg } = createRequire(at('../../package.json'))('@resvg/resvg-js');
const logo = readFileSync(`${pub}logo.svg`, 'utf8').replace(/<\/?svg[^>]*>/g, '');
/** Logo auf einer Fläche: Anteil `scale` der Kantenlänge, optional mit Grund. */
const render = (file, size, scale, bg, body = logo) => {
  const off = (64 - 64 * scale) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${bg ? `<rect width="64" height="64" fill="${bg}"/>` : ''}<g transform="translate(${off} ${off}) scale(${scale})">${body}</g></svg>`;
  writeFileSync(out + file, new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng());
};
// Einfarbig für Android „Symbole nach Design“ und die Statusleiste: nur die Umrisse
const mono = '<g fill="#fff"><path d="M33 20 45.5 4.6a3 3 0 0 1 4.9 3.4L41 20z"/><path d="M19 20c-2-5-1-10 1-13 1 5 2 9 5 13zm8 0c0-5 3-10 6-12-.4 4-.2 8 1 12z"/><rect width="50" height="6" x="7" y="20" rx="3"/><path d="M9.6 29h44.8c-.6 8-2 18-3.9 24.4A9 9 0 0 1 41.8 60H22.2a9 9 0 0 1-8.6-6.6C11.6 46 10.2 37 9.6 29"/></g>';
render('icon.png', 1024, 0.72, '#f3efe6');
render('icon-dark.png', 1024, 0.72, '#15120e');
render('icon-tinted.png', 1024, 0.72, '#000000', mono);
render('adaptive-foreground.png', 1024, 0.5);
render('adaptive-mono.png', 1024, 0.5, null, mono);
render('notification.png', 96, 0.9, null, mono);
render('splash.png', 512, 0.9);
render('favicon.png', 48, 0.95);
