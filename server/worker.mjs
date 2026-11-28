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
    this.api = createApi(getConfig(env), (apply) => ctx.storage.transactionSync(() => {
      const [result, state] = apply(ctx.storage.kv.get('round'));
      if (state) ctx.storage.kv.put('round', state);
      return result;
    }));
  }

  fetch(request) {
    return this.api(request);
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
