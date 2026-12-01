import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

/**
 * Ein Durable Object pro Liste. Clients verbinden sich per WebSocket (Hibernation-API),
 * der Worker meldet Änderungen per POST /broadcast. Clients laden die Liste daraufhin neu.
 */
export class ListHub extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const msg = await request.text();
      for (const ws of this.ctx.getWebSockets()) {
        try { ws.send(msg); } catch { /* Verbindung bereits zu */ }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const userId = url.searchParams.get('user') ?? '';
      this.ctx.acceptWebSocket(server, [userId]);
      server.send(JSON.stringify({ type: 'hello', online: this.online() }));
      this.broadcastPresence();
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('not found', { status: 404 });
  }

  private online(): string[] {
    return [...new Set(this.ctx.getWebSockets().flatMap((ws) => this.ctx.getTags(ws)))].filter(Boolean);
  }

  private broadcastPresence(): void {
    const msg = JSON.stringify({ type: 'presence', online: this.online() });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(msg); } catch { /* ignorieren */ }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === 'ping') ws.send('pong');
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try { ws.close(code, 'bye'); } catch { /* ignorieren */ }
    this.broadcastPresence();
  }
}

export async function broadcast(env: Env, listId: string, event: Record<string, unknown>): Promise<void> {
  try {
    const stub = env.LIST_HUB.get(env.LIST_HUB.idFromName(listId));
    await stub.fetch('https://hub/broadcast', { method: 'POST', body: JSON.stringify({ listId, at: Date.now(), ...event }) });
  } catch {
    /* Realtime ist optional; Clients pollen als Rückfall */
  }
}
