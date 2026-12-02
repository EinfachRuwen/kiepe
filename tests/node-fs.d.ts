declare module 'node:fs/promises' { export function readFile(p: URL): Promise<Uint8Array & { buffer: ArrayBuffer }>; }
