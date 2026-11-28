import { hashSecret, normalizeCode } from '../public/credentials.mjs';
import { drawAssignments } from './round.mjs';

const MAX_BODY = 8192;
const MAX_WISH = 700;
const METHODS = { '/api/status': 'GET', '/api/invite': 'POST', '/api/wish': 'POST', '/api/result': 'POST', '/api/draw': 'POST' };

function fail(status, error) {
  return [status, { error }];
}

async function readBody(request) {
  if (!/^(?:application\/json|text\/plain)(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '') || !request.body) {
    throw fail(400, 'bad_request');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BODY) {
        await reader.cancel();
        throw fail(413, 'too_large');
      }
      text += decoder.decode(value, { stream: true });
    }
    const body = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch (error) {
    throw Array.isArray(error) ? error : fail(400, 'bad_request');
  } finally {
    reader.releaseLock();
  }
}

function equalHash(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function createApi({ origin, players, adminHash }, transact) {
  const status = ({ entries, assignments }) => ({ count: Object.keys(entries).length, total: players.length, drawn: Boolean(assignments) });
  const withRound = (apply) => transact((state) => apply(state ?? { entries: {}, assignments: null }));

  function finishRound(state) {
    if (state.assignments || status(state).count !== players.length) return state;
    return { ...state, assignments: drawAssignments(players) };
  }

  async function route(request, path) {
    const method = Object.hasOwn(METHODS, path) ? METHODS[path] : null;
    if (!method) return fail(404, 'not_found');
    if (request.method === 'OPTIONS') return [204, null];
    if (request.method !== method) return fail(405, 'wrong_method');
    if (path === '/api/status') return withRound((state) => {
      const next = finishRound(state);
      return [[200, status(next)], next === state ? undefined : next];
    });
    if (path === '/api/draw') {
      const header = request.headers.get('authorization') ?? '';
      const token = /^Bearer ([0-9a-f]{64})$/.exec(header)?.[1];
      if (!token || !equalHash(await hashSecret(token), adminHash)) return fail(401, 'unauthorized');
      return withRound((state) => {
        if (state.assignments) return [[200, status(state)]];
        if (status(state).count !== players.length) return [fail(409, 'not_ready')];
        const next = finishRound(state);
        return [[200, status(next)], next];
      });
    }

    const body = await readBody(request);
    if (path === '/api/result') {
      const code = normalizeCode(body.code);
      if (!code) return fail(400, 'bad_code');
      const codeHash = await hashSecret(code);
      return withRound((state) => {
        const giver = Object.keys(state.entries).find((id) => equalHash(state.entries[id].codeHash, codeHash));
        if (!giver) return [fail(403, 'bad_code')];
        if (!state.assignments) return [fail(409, 'not_drawn')];
        const recipient = players.find(({ id }) => id === state.assignments[giver]);
        return [[200, { recipient: recipient.name, wish: state.entries[recipient.id].wish }]];
      });
    }

    const invite = body.invite;
    if (typeof invite !== 'string' || !/^[0-9a-f]{48}$/.test(invite)) return fail(403, 'bad_invite');
    const inviteHash = await hashSecret(invite);
    const player = players.find((entry) => equalHash(entry.inviteHash, inviteHash));
    if (!player) return fail(403, 'bad_invite');

    if (path === '/api/invite') {
      const code = normalizeCode(body.code);
      const codeHash = code ? await hashSecret(code) : null;
      return withRound((state) => {
        const entry = state.entries[player.id];
        const progress = status(state);
        if (!entry) return [[200, { players: [{ id: player.id, name: player.name }], status: progress }]];
        const confirmed = codeHash && equalHash(entry.codeHash, codeHash);
        return [[200, { used: true, ...(confirmed ? { confirmed: true } : {}), status: progress }]];
      });
    }
    if (body.player !== player.id) return fail(403, 'wrong_player');
    const wish = typeof body.wish === 'string' ? body.wish.trim() : '';
    if (!wish || Array.from(wish).length > MAX_WISH) return fail(400, 'bad_wish');
    const code = normalizeCode(body.code);
    if (!code) return fail(400, 'bad_code');
    const codeHash = await hashSecret(code);
    return withRound((state) => {
      const previous = state.entries[player.id];
      if (previous) {
        if (!equalHash(previous.codeHash, codeHash)) return [fail(409, 'invite_used')];
        return [previous.wish === wish ? [200, status(state)] : fail(409, 'wish_already_saved')];
      }
      if (state.assignments) return [fail(409, 'closed')];
      if (Object.values(state.entries).some((entry) => equalHash(entry.codeHash, codeHash))) {
        return [fail(409, 'code_taken')];
      }
      const next = finishRound({
        ...state, entries: { ...state.entries, [player.id]: { codeHash, wish } },
      });
      return [[201, status(next)], next];
    });
  }

  return async (request) => {
    const path = new URL(request.url).pathname;
    const allowed = request.headers.get('origin') === origin;
    const isServerDraw = path === '/api/draw' && !request.headers.has('origin');
    const headers = {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    let response = fail(403, 'forbidden');
    if (allowed) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
    }
    if (allowed || isServerDraw) {
      try {
        response = await route(request, path);
      } catch (error) {
        response = Array.isArray(error) ? error : fail(500, 'unavailable');
      }
    }
    const [statusCode, data] = response;
    return new Response(statusCode === 204 ? null : JSON.stringify(data), { status: statusCode, headers });
  };
}
