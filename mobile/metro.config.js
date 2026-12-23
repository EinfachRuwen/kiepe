// Die App teilt sich Logik, Texte und Bilder mit der Weboberfläche (../shared, ../web/src, ../public).
// Module, die im Browser am DOM hängen, werden hier durch die Umsetzung der App ersetzt.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const root = __dirname;
const repo = path.resolve(root, '..');
const web = (p) => path.join(repo, 'web/src', p);
const own = (p) => path.join(root, 'src/platform', p);

/** Browser-Modul → Umsetzung der App (gleiche Exporte) */
const SWAP = new Map([
  [web('api.ts'), own('api.ts')],
  [web('lib/platform.ts'), own('platform.ts')],
  [web('lib/device.ts'), own('device.ts')],
  [web('lib/imageIcon.ts'), own('imageIcon.ts')],
  [web('lib/aiimage.ts'), own('aiimage.ts')],
  [web('recipes/image.ts'), own('image.ts')],
  [web('recipes/timers.ts'), own('timers.ts')],
  [web('recipes/pdfassets.ts'), own('pdfassets.ts')],
  [path.join(repo, 'shared/recipe/inflate.ts'), own('inflate.ts')],
]);

const config = getDefaultConfig(root);
config.watchFolders = [path.join(repo, 'shared'), path.join(repo, 'web/src'), path.join(repo, 'public'), path.join(repo, 'docs')];
config.resolver.assetExts.push('md'); // Anleitung der Erweiterungen, wird als Datei mitgeliefert
config.resolver.nodeModulesPaths = [path.join(root, 'node_modules')];
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (name === 'preact/hooks') return ctx.resolveRequest(ctx, 'react', platform);
  if (name === 'preact') return { type: 'sourceFile', filePath: own('preact.ts') };
  const outside = !ctx.originModulePath.startsWith(root + path.sep);
  // Pakete für geteilten Code kommen immer aus mobile/node_modules, nie aus dem Web-Projekt daneben
  if (outside && !name.startsWith('.') && !path.isAbsolute(name)) return ctx.resolveRequest({ ...ctx, originModulePath: path.join(root, 'package.json') }, name, platform);
  const hit = ctx.resolveRequest(ctx, name, platform);
  if (hit.type === 'sourceFile' && SWAP.has(hit.filePath)) return { type: 'sourceFile', filePath: SWAP.get(hit.filePath) };
  return hit;
};

// Vorschau im Browser (npm run web): API-Anfragen an die lokale Kiepe weiterreichen
const target = process.env.KIEPE_DEV_SERVER;
if (target) {
  const http = require('http');
  const to = new URL(target);
  const before = config.server.enhanceMiddleware;
  config.server.enhanceMiddleware = (mw, server) => {
    const next = before ? before(mw, server) : mw;
    return (req, res, done) => {
      if (!/^\/(api|i|ingredients|fonts\/pdf)\//.test(req.url)) return next(req, res, done);
      const p = http.request({ hostname: to.hostname, port: to.port, path: req.url, method: req.method, headers: { ...req.headers, host: to.host, origin: to.origin } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      p.on('error', () => { res.writeHead(502); res.end(); });
      req.pipe(p);
    };
  };
}

module.exports = config;
