import test from 'node:test';
import assert from 'node:assert/strict';
import { hashSecret, makeCode, normalizeCode } from '../public/credentials.mjs';
import { drawAssignments } from '../server/round.mjs';
import { createApi } from '../server/api.mjs';

const ORIGIN = 'https://example.github.io';
const admin = 'a'.repeat(64);

async function fixture({ legacyComplete = false } = {}) {
  const invites = Array.from({ length: 8 }, (_, index) => String(index + 1).repeat(48));
  const codes = Array.from({ length: 8 }, makeCode);
  const players = await Promise.all(invites.map(async (invite, index) => ({
    id: String(index + 1), name: 'Игрок ' + (index + 1),
    pair: Math.floor(index / 2), inviteHash: await hashSecret(invite),
  })));
  let state;
  if (legacyComplete) {
    const entries = await Promise.all(players.map(async ({ id }, index) => [id, {
      codeHash: await hashSecret(normalizeCode(codes[index])), wish: 'Подарок ' + (index + 1),
    }]));
    state = { entries: Object.fromEntries(entries), assignments: null };
  }
  const config = { origin: ORIGIN, players, adminHash: await hashSecret(admin) };
  const api = createApi(config, (apply) => {
    const [result, next] = apply(state);
    if (next) state = structuredClone(next);
    return result;
  });
  const request = async (path, body, options = {}) => {
    const headers = { origin: ORIGIN, ...options.headers };
    const response = await api(new Request('https://api.example.org/api/' + path, {
      method: options.method ?? (body ? 'POST' : 'GET'),
      headers: body ? { 'content-type': 'application/json', ...headers } : headers,
      body: body ? JSON.stringify(body) : undefined,
    }));
    return [response.status, response.status === 204 ? null : await response.json(), response.headers];
  };
  const wish = (index, overrides = {}) => ({
    invite: invites[index], player: players[index].id,
    code: codes[index], wish: 'Подарок ' + (index + 1), ...overrides,
  });
  return { request, players, invites, codes, wish };
}

test('the draw is one-to-one, excludes self and partners, and varies', async () => {
  const { players } = await fixture();
  const seen = new Set();
  for (let index = 0; index < 400; index++) {
    const drawn = drawAssignments(players);
    assert.equal(new Set(Object.values(drawn)).size, 8);
    for (const player of players) {
      const recipient = players.find((item) => item.id === drawn[player.id]);
      assert.ok(recipient && recipient.id !== player.id && recipient.pair !== player.pair);
    }
    seen.add(JSON.stringify(drawn));
  }
  assert.ok(seen.size > 40);
});

test('eighth registration draws once and results stay private for all eight players', async () => {
  const { request, players, invites, codes, wish } = await fixture();
  const progress = (count, drawn = false) => ({ count, total: 8, drawn });
  const draw = () => request('draw', {}, { headers: { authorization: 'Bearer ' + admin } });
  for (const [index, { id, name }] of players.entries()) {
    const [status, inviteView] = await request('invite', { invite: invites[index] }, {
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
    });
    assert.equal(status, 200);
    assert.deepEqual(inviteView, { players: [{ id, name }], status: progress(0) });
  }
  assert.equal((await request('invite', { invite: '0'.repeat(48) }))[0], 403);
  assert.equal((await request('wish', wish(0, { player: '2' })))[0], 403);
  assert.equal((await request('wish', wish(0, { wish: ' ' })))[0], 400);
  assert.equal((await request('wish', wish(0, { wish: '🎁'.repeat(701) })))[0], 400);
  assert.equal((await request('wish', wish(0)))[0], 201);
  assert.equal((await request('wish', wish(0)))[0], 200);
  assert.deepEqual((await request('invite', { invite: invites[0], code: codes[0] }))[1], {
    used: true, confirmed: true, status: progress(1),
  });
  assert.deepEqual((await request('invite', { invite: invites[0], code: codes[1] }))[1], {
    used: true, status: progress(1),
  });
  assert.deepEqual((await request('invite', { invite: invites[1], code: codes[0] }))[1], {
    players: [{ id: players[1].id, name: players[1].name }], status: progress(1),
  });
  assert.equal((await request('wish', wish(0, { code: makeCode() })))[0], 409);
  assert.equal((await request('wish', wish(1, { code: codes[0] })))[0], 409);
  assert.equal((await request('result', { code: codes[0] }))[1].error, 'not_drawn');
  assert.equal((await request('result', { code: invites[0] }))[0], 400);
  assert.equal((await draw())[1].error, 'not_ready');
  const registrations = await Promise.all(players.slice(1).map((_, index) => request('wish', wish(index + 1))));
  assert.ok(registrations.every(([status]) => status === 201));
  assert.deepEqual(registrations.filter(([, data]) => data.drawn).map(([, data]) => data), [
    { count: 8, total: 8, drawn: true },
  ]);
  assert.deepEqual((await request('status'))[1], { count: 8, total: 8, drawn: true });
  assert.equal((await request('draw', {}))[0], 401);
  assert.deepEqual((await draw())[1], { count: 8, total: 8, drawn: true });
  const opened = await Promise.all(codes.map(async (code) => {
    assert.equal(normalizeCode(code.toLowerCase().replaceAll('-', ' ')), code.replaceAll('-', ''));
    const [status, data, headers] = await request('result', { code });
    assert.equal(status, 200);
    assert.match(headers.get('cache-control'), /no-store/);
    assert.deepEqual(Object.keys(data).sort(), ['recipient', 'wish']);
    return data;
  }));
  assert.equal(new Set(opened.map(({ recipient }) => recipient)).size, 8);
  for (const [index, { recipient, wish: text }] of opened.entries()) {
    const recipientIndex = players.findIndex(({ name }) => name === recipient);
    assert.notEqual(players[index].pair, players[recipientIndex].pair);
    assert.equal(text, wish(recipientIndex).wish);
  }
  assert.deepEqual((await draw())[1], { count: 8, total: 8, drawn: true });
  assert.deepEqual((await request('result', { code: codes[0] }))[1], opened[0]);
  assert.equal((await request('result', { code: makeCode() }))[0], 403);
  assert.deepEqual((await request('wish', wish(0, { wish: 'Другой подарок' }))).slice(0, 2), [409, { error: 'wish_already_saved' }]);
  assert.deepEqual((await request('invite', { invite: invites[0] }))[1], {
    used: true, status: progress(8, true),
  });
});

test('a complete round saved before automatic drawing is completed on the next status check', async () => {
  const { request, codes } = await fixture({ legacyComplete: true });
  assert.deepEqual((await request('status'))[1], { count: 8, total: 8, drawn: true });
  const result = await request('result', { code: codes[0] });
  assert.equal(result[0], 200);
  assert.deepEqual((await request('status'))[1], { count: 8, total: 8, drawn: true });
  assert.deepEqual((await request('result', { code: codes[0] }))[1], result[1]);
});

test('browser origins and unavailable operations are rejected', async () => {
  const { request } = await fixture();
  assert.equal((await request('status', null, { headers: { origin: 'https://other.example' } }))[0], 403);
  assert.equal((await request('status', null, { method: 'OPTIONS' }))[0], 204);
  assert.equal((await request('invite', null))[0], 405);
  assert.equal((await request('results', {}))[0], 404);
  assert.equal((await request('wish', { wish: 'x'.repeat(10000) }))[0], 413);
});
