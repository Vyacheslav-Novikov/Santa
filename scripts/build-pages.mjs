import { cp, mkdir, writeFile } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
const endpoint = process.env.SANTA_API_URL;
if (endpoint) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/' || url.username || url.password) {
    throw new Error('SANTA_API_URL must be an https:// origin without a path.');
  }
  await cp('public', 'dist', { recursive: true });
  await writeFile('dist/config.js', 'window.SANTA_API = ' + JSON.stringify(url.origin) + ';\n');
} else {
  process.argv[2] = 'dist/index.html';
  await import('./build-demo.mjs');
}
await writeFile('dist/.nojekyll', '');
