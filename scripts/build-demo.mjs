import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = new URL('../', import.meta.url);
const files = ['public/credentials.mjs', 'server/round.mjs', 'server/api.mjs', 'scripts/demo.mjs', 'public/winter-scene.mjs', 'public/winter.mjs', 'public/app.mjs'];
const sources = await Promise.all(files.map(async (file) => {
  const source = await readFile(new URL(file, root), 'utf8');
  return source.replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
}));
const [template, css, image, sleigh, title, icon] = await Promise.all(
  ['public/index.html', 'public/styles.css', 'public/assets/village.jpg', 'public/assets/sleigh.webp', 'public/assets/gingerbread-title.webp', 'public/assets/star.svg']
    .map((path) => readFile(new URL(path, root))),
);
const script = [...sources.slice(0, -1), 'window.santaDemo = await createDemo();', sources.at(-1)].join('\n');
const page = template.toString()
  .replace('./assets/star.svg', 'data:image/svg+xml;base64,' + icon.toString('base64'))
  .replace('./assets/village.jpg', 'data:image/jpeg;base64,' + image.toString('base64'))
  .replace('./assets/sleigh.webp', 'data:image/webp;base64,' + sleigh.toString('base64'))
  .replace('./assets/gingerbread-title.webp', 'data:image/webp;base64,' + title.toString('base64'))
  .replace('<link rel="stylesheet" href="./styles.css?v=2">', () => '<style>' + css + '</style>')
  .replace(/  <script src="\.\/config\.js" defer><\/script>\n/, '')
  .replace('<script src="./app.mjs?v=3" type="module"></script>', () => '<script type="module">\n' + script + '\n</script>')
  .replace('<title>Тайный Санта — новогодняя почта</title>', '<title>Тайный Санта — демо</title>');
const destination = process.argv[2];
if (!destination) throw new Error('Usage: node scripts/build-demo.mjs <output.html>');
await writeFile(resolve(destination), page);
