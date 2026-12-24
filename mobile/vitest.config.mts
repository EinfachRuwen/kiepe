import path from 'node:path';
import { defineConfig } from 'vitest/config';

const at = (p: string) => path.resolve(import.meta.dirname, p);
// Wie in metro.config.js: gemeinsamer Code aus dem Web, Browser-Module durch die der App ersetzt.
export default defineConfig({
  resolve: {
    alias: [
      { find: 'react-native', replacement: at('tests/fakes/react-native.ts') },
      { find: /^expo-(secure-store|network|crypto|router|location|task-manager|file-system|clipboard)$/, replacement: at('tests/fakes/expo.ts') },
      { find: 'preact/hooks', replacement: at('node_modules/react') },
      { find: 'preact', replacement: at('src/platform/preact.ts') },
      { find: /^(\.\.?\/)+api$/, replacement: at('src/platform/api.ts') },
      { find: /^(\.\.?\/)+lib\/platform$/, replacement: at('src/platform/platform.ts') },
      { find: '@web', replacement: at('../web/src') },
      { find: '@shared', replacement: at('../shared') },
      { find: '@', replacement: at('src') },
    ],
  },
  test: { include: ['tests/*.test.ts'], setupFiles: ['tests/setup.ts'], environment: 'node' },
});
