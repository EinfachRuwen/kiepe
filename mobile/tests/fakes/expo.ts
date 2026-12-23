import { createHash, randomBytes, randomUUID as uuid } from 'node:crypto';
// secure-store
export const AFTER_FIRST_UNLOCK = 1;
// Bleibt über vi.resetModules() hinweg dasselbe, wie der Schlüsselbund über einen Neustart
export const vault: Map<string, string> = ((globalThis as any).__vault ??= new Map());
export const getItem = (k: string) => vault.get(k) ?? null;
export const setItem = (k: string, v: string) => { vault.set(k, v); };
export const deleteItemAsync = async (k: string) => { vault.delete(k); };
// network
export const getNetworkStateAsync = async () => ({ isConnected: true });
export const addNetworkStateListener = () => ({ remove() {} });
// crypto
export const randomUUID = () => uuid();
export const getRandomBytes = (n: number) => new Uint8Array(randomBytes(n));
export const CryptoDigestAlgorithm = { SHA256: 'sha256' };
export const CryptoEncoding = { BASE64: 'base64' };
export const digestStringAsync = async (_a: string, s: string) => createHash('sha256').update(s).digest('base64');
// router
export const calls: Array<[string, string]> = ((globalThis as any).__calls ??= []);
export const router = { navigate: (p: string) => calls.push(['navigate', p]), push: (p: string) => calls.push(['push', p]), replace: (p: string) => calls.push(['replace', p]) };
// file-system
export class File { constructor(public uri: string) {} }
export const Paths = { cache: '' };
// clipboard
export const setStringAsync = async () => true;
// location, task-manager
export const GeofencingEventType = { Enter: 1, Exit: 2 };
export const defineTask = () => undefined;
