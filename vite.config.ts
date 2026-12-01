import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Erzeugt dist/sw.js mit der Liste aller gebauten Dateien (App-Shell für offline). */
function serviceWorker(): Plugin {
  return {
    name: 'kiepe-sw',
    apply: 'build',
    closeBundle() {
      const dist = 'dist';
      const files: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push('/' + relative(dist, p).split('\\').join('/'));
        }
      };
      walk(dist);
      const shell = files.filter((f) => !f.endsWith('sw.js') && !f.startsWith('/app-icons/icon-') && !f.endsWith('.map') && !f.includes('maskable') && f !== '/icons-extra.svg');
      shell.push('/app-icons/icon-192.png');
      const tpl = readFileSync('web/sw.template.js', 'utf8');
      writeFileSync(join(dist, 'sw.js'), tpl.replace('__VERSION__', Date.now().toString(36)).replace('__ASSETS__', JSON.stringify(shell)));
    },
  };
}

export default defineConfig({
  root: 'web',
  publicDir: '../public',
  plugins: [preact(), serviceWorker()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', sourcemap: false },
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true }, '/mcp': 'http://localhost:8787' } },
});
