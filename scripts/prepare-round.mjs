import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from "node:url";
import { hashSecret } from '../public/credentials.mjs';

const [siteArgument, rosterPath, outputPath] = process.argv.slice(2);
if (!siteArgument || !rosterPath || !outputPath) {
  throw new Error('Usage: node scripts/prepare-round.mjs <site-url> <roster.json> <private-output-directory>');
}
const site = new URL(siteArgument);
if (site.protocol !== 'https:' || site.search || site.hash || site.username || site.password) {
  throw new Error('The website needs a plain HTTPS URL.');
}
if (!site.pathname.endsWith('/')) site.pathname += '/';
const roster = JSON.parse(await readFile(rosterPath, 'utf8'));
if (!Array.isArray(roster) || roster.length !== 4 || roster.some((pair) =>
  !Array.isArray(pair) || pair.length !== 2 || pair.some((name) => typeof name !== 'string' || !name.trim()))) {
  throw new Error('The roster must contain four pairs of names.');
}
const names = roster.flat().map((name) => name.trim());
if (new Set(names).size !== 8) throw new Error('Use a different display name for each participant.');

const out = resolve(outputPath);
const project = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
if (out === project || out.startsWith(project + '/')) {
  throw new Error('Keep the private output directory outside the repository.');
}
const admin = randomBytes(32).toString('hex');
const invitations = [];
const players = [];
for (const [index, name] of names.entries()) {
  const invite = randomBytes(24).toString('hex');
  const link = new URL(site);
  link.hash = new URLSearchParams({ invite }).toString();
  invitations.push(name + '\n' + link);
  players.push({ id: 'p' + (index + 1), name, pair: Math.floor(index / 2) + 1, inviteHash: await hashSecret(invite) });
}
const secrets = {
  SANTA_CONFIG: JSON.stringify({
    origin: site.origin, roundId: randomBytes(16).toString('hex'), adminHash: await hashSecret(admin), players,
  }),
};
await mkdir(out, { mode: 0o700 });
const writePrivate = (file, contents) => writeFile(join(out, file), contents, { mode: 0o600, flag: 'wx' });
await writePrivate('worker-secrets.json', JSON.stringify(secrets) + '\n');
await writePrivate('draw-token.txt', admin + '\n');
await writePrivate('invitations.txt', invitations.join('\n\n') + '\n');
console.log('Созданы 8 приглашений и конфигурация раунда. Каталог: ' + out);
