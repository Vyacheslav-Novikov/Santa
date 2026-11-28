import { makeCode, hashSecret } from '../public/credentials.mjs';
import { createApi } from '../server/api.mjs';

export async function createDemo() {
  const origin = 'https://demo.santa.invalid';
  const admin = 'a'.repeat(64);
  const names = [
    'Михаил Морозов', 'Полина Морозова', 'Арсений Волков', 'Софья Волкова',
    'Фёдор Лисин', 'Дарья Лисина', 'Павел Соловьёв', 'Вера Соловьёва',
  ];
  const wishes = [
    'Тёплые шерстяные носки.', 'Кружка с зимним рисунком.', 'Карманная настольная игра.',
    'Свеча с ароматом корицы.', 'Пачка хороших кофейных зёрен.', 'Красивый блокнот без линеек.',
    'Зимний чай с апельсином.', 'Книга с короткими рассказами.',
  ];
  const invites = names.map((_, index) => String(index + 1).repeat(48));
  const players = await Promise.all(names.map(async (name, index) => ({
    id: 'p' + (index + 1), name, pair: Math.floor(index / 2) + 1, inviteHash: await hashSecret(invites[index]),
  })));
  const registered = new Set();
  let state;
  const config = { origin, players, adminHash: await hashSecret(admin) };
  const api = createApi(config, (apply) => {
    const [result, next] = apply(state);
    if (next) state = next;
    return result;
  });

  async function send(path, body, extraHeaders = {}) {
    const request = new Request(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
    const headers = new Headers({ origin, 'Content-Type': 'application/json', ...extraHeaders });
    const response = await api({ url: request.url, method: request.method, body: request.body, headers });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }

  async function call(path, body) {
    if (path === 'invite') {
      return { players: players.map(({ id, name }) => ({ id, name })), status: await send('status') };
    }
    if (path !== 'wish') return send(path, body);
    const index = players.findIndex(({ id }) => id === body.player);
    const response = await send(path, { ...body, invite: invites[index] });
    registered.add(index);
    return response;
  }

  async function draw() {
    for (const [index, player] of players.entries()) {
      if (!registered.has(index)) {
        await call('wish', { player: player.id, wish: wishes[index], code: makeCode() });
      }
    }
    return send('draw', {}, { authorization: 'Bearer ' + admin });
  }

  return { call, draw };
}
