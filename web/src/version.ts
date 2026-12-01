// Beim Build eingebettet (vite.config.ts → define)
declare const __KIEPE_VERSION__: string;
declare const __KIEPE_COMMIT__: string | null;
export const APP_VERSION: string = typeof __KIEPE_VERSION__ === 'string' ? __KIEPE_VERSION__ : 'dev';
export const APP_COMMIT: string | null = typeof __KIEPE_COMMIT__ === 'string' ? __KIEPE_COMMIT__ : null;
