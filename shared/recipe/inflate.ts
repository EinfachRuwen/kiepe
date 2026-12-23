/** Entpacken mit Bordmitteln von Browser und Node. Die App (mobile/) ersetzt dieses Modul, dort fehlt DecompressionStream. */
export async function inflate(data: Uint8Array, format: 'deflate-raw' | 'gzip'): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as ArrayBuffer]).stream().pipeThrough(new DecompressionStream(format as any));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
