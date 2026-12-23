// Umsetzung von shared/recipe/inflate.ts: In der App fehlt DecompressionStream, darum fflate.
import { gunzipSync, inflateSync } from 'fflate';
export async function inflate(data: Uint8Array, format: 'deflate-raw' | 'gzip'): Promise<Uint8Array> { return format === 'gzip' ? gunzipSync(data) : inflateSync(data); }
