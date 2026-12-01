// Erzeugt PWA-/App-Icons in allen Größen aus public/logo.svg (einmalig, Ergebnis liegt im Repo).
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
const logo = readFileSync('public/logo.svg', 'utf8').replace(/<svg[^>]*>/, '').replace('</svg>', '');
const tile = (pad, radius, bg = '#f3efe6') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="${bg}"/><g transform="translate(${pad} ${pad}) scale(${(64 - 2 * pad) / 64})">${logo}</g></svg>`;
const render = (svg, size, file) => writeFileSync(`public/app-icons/${file}`, new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng());
for (const s of [16, 32, 48, 72, 96, 128, 144, 152, 192, 256, 384, 512]) render(tile(6, 14), s, `icon-${s}.png`);
render(tile(6, 0), 180, 'apple-touch-icon.png');
for (const s of [192, 512]) render(tile(14, 0), s, `maskable-${s}.png`);
writeFileSync('public/favicon.svg', tile(4, 14));
console.log('App-Icons erzeugt');
