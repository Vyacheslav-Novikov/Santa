import { readFile } from 'node:fs/promises';

const [apiArgument, tokenPath] = process.argv.slice(2);
if (!apiArgument || !tokenPath) throw new Error('Usage: node scripts/draw.mjs <worker-url> <draw-token-file>');
const url = new URL(apiArgument);
if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) throw new Error('Use a plain HTTPS Worker URL.');
const token = (await readFile(tokenPath, 'utf8')).trim();
if (!/^[0-9a-f]{64}$/.test(token)) throw new Error('Invalid draw token file.');
const response = await fetch(new URL('/api/draw', url), {
  method: 'POST', headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(15000),
});
const data = await response.json();
if (response.ok && data.drawn === true) console.log(`Жеребьёвка проведена. Конверты готовы для ${data.total} участников.`);
else if (data.error === 'not_ready') {
  console.error('Есть участники, которые ещё не отправили пожелания.');
  process.exitCode = 1;
} else {
  console.error('Жеребьёвку не удалось запустить. Код ответа: ' + response.status);
  process.exitCode = 1;
}
