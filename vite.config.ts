import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execSync } from 'node:child_process';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

/** Commit des Builds: aus Workers Builds / GitHub Actions oder per git (wenn vorhanden). */
function gitInfo(): { commit: string | null; commitDate: string | null } {
  const env = process.env;
  let commit = env.WORKERS_CI_COMMIT_SHA || env.GITHUB_SHA || null;
  let commitDate: string | null = null;
  try {
    const out = execSync('git log -1 --format=%H%n%cI', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split('\n');
    commit = commit ?? out[0] ?? null;
    if (out[0] && commit && out[0] === commit) commitDate = out[1] ?? null;
  } catch { /* kein git im Build */ }
  return { commit, commitDate };
}
const build = { version: pkg.version, ...gitInfo(), builtAt: new Date().toISOString() };

/** Schreibt dist/version.json – der Worker liest daraus die laufende Version (Verwaltung → Übersicht). */
function versionFile(): Plugin {
  return {
    name: 'kiepe-version',
    apply: 'build',
    closeBundle() { writeFileSync(join('dist', 'version.json'), JSON.stringify(build, null, 2)); },
  };
}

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
      const shell = files.filter((f) => !f.endsWith('sw.js') && f !== '/version.json' && !f.startsWith('/app-icons/icon-') && !f.endsWith('.map') && !f.includes('maskable') && f !== '/icons-extra.svg' && !f.startsWith('/i/') && !f.startsWith('/ingredients/') && !f.startsWith('/kurzbefehle/') && f !== '/_headers' && !f.startsWith('/fonts/pdf/') && !/^\/assets\/(pdf|ostapdf)[-.]/.test(f));
      shell.push('/app-icons/icon-192.png');
      const tpl = readFileSync('web/sw.template.js', 'utf8');
      writeFileSync(join(dist, 'sw.js'), tpl.replace('__VERSION__', Date.now().toString(36)).replace('__ASSETS__', JSON.stringify(shell)));
    },
  };
}

export default defineConfig({
  root: 'web',
  publicDir: '../public',
  plugins: [preact(), versionFile(), serviceWorker()],
  define: { __KIEPE_VERSION__: JSON.stringify(build.version), __KIEPE_COMMIT__: JSON.stringify(build.commit) },
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', sourcemap: false, rolldownOptions: { input: { main: 'web/index.html', pdfpage: 'web/pdf.html' } } },
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true }, '/mcp': 'http://localhost:8787' } },
});
