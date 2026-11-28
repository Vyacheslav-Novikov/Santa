import { DurableObject } from 'cloudflare:workers';
import { createApi } from './api.mjs';

function getConfig(env) {
  const config = JSON.parse(env.SANTA_CONFIG);
  const { roundId, origin, players, adminHash } = config;
  const pairs = new Map();
  if (!/^[0-9a-f]{32}$/.test(roundId) || new URL(origin).origin !== origin || !origin.startsWith('https://')
    || !/^[0-9a-f]{64}$/.test(adminHash) || !Array.isArray(players) || players.length !== 8) {
    throw new Error('Invalid configuration');
  }
  for (const player of players) {
    if (!/^p[1-8]$/.test(player.id) || typeof player.name !== 'string' || !player.name.trim()
      || !/^[0-9a-f]{64}$/.test(player.inviteHash)
      || !Number.isInteger(player.pair) || player.pair < 1 || player.pair > 4) {
      throw new Error('Invalid participant');
    }
    pairs.set(player.pair, (pairs.get(player.pair) ?? 0) + 1);
  }
  for (const field of ['id', 'name', 'inviteHash']) {
    if (new Set(players.map((player) => player[field])).size !== 8) throw new Error('Duplicate participant');
  }
  if (pairs.size !== 4 || [...pairs.values()].some((size) => size !== 2)) throw new Error('Invalid pairs');
  return config;
}

export class SantaRound extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const config = getConfig(env);
    this.origin = config.origin;
    this.api = createApi(config, (apply) => ctx.storage.transactionSync(() => {
      const [result, state] = apply(ctx.storage.kv.get('round'));
      if (state) ctx.storage.kv.put('round', state);
      return result;
    }));
  }

  fetch(request) {
    if (new URL(request.url).pathname === '/api/socket') return this.openSocket(request);
    return this.api(request);
  }

  openSocket(request) {
    if (request.headers.get('Origin') !== this.origin) return new Response(null, { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const expiry = setTimeout(() => server.close(1008), 15_000);
    server.addEventListener('close', () => {
      clearTimeout(expiry);
      server.close(1000);
    });
    server.addEventListener('message', async ({ data }) => {
      try {
        if (typeof data !== 'string' || data.length > 9_000) return server.close(1009);
        const { endpoint, payload } = JSON.parse(data);
        if (!['status', 'invite', 'wish', 'result'].includes(endpoint)) return server.close(1008);
        const method = endpoint === 'status' ? 'GET' : 'POST';
        const response = await this.api(new Request(new URL('/api/' + endpoint, request.url), {
          method,
          headers: { Origin: this.origin, 'Content-Type': 'application/json' },
          body: method === 'POST' ? JSON.stringify(payload) : undefined,
        }));
        if (server.readyState === WebSocket.OPEN) {
          server.send(JSON.stringify({ status: response.status, data: await response.json() }));
          server.close(1000);
        }
      } catch {
        if (server.readyState === WebSocket.OPEN) server.close(1011);
      }
    }, { once: true });
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    try {
      const { roundId } = getConfig(env);
      return await env.ROUNDS.getByName(roundId).fetch(request);
    } catch {
      return new Response('{"error":"unavailable"}', {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
  },
};
