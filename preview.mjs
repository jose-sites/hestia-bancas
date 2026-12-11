import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./docs/', import.meta.url));
// Todo arquivo que docs/ serve precisa estar aqui. Sem contact.js, o import de
// engine.js falha e a página fica em branco.
const assets = new Map([
  ['/index.html', 'text/html'], ['/404.html', 'text/html'],
  ['/styles.css', 'text/css'], ['/dynamics.css', 'text/css'],
  ['/app.js', 'text/javascript'], ['/engine.js', 'text/javascript'],
  ['/config.js', 'text/javascript'], ['/contact.js', 'text/javascript'],
  ['/referrals.js', 'text/javascript'], ['/dynamics.js', 'text/javascript'],
  ['/dynamics-ui.js', 'text/javascript'], ['/dynamics-art.js', 'text/javascript'],
  ['/logo.png', 'image/png'], ['/obs-banner.png', 'image/png'],
  ['/art/sprites.json', 'application/json'],
]);
// Folhas de sprite entram sem precisar listar uma por uma.
const spritePattern = /^\/art\/[\w.-]+\.(png|webp)$/;
const port = Number(process.env.GIRO_PORT || 4173);
createServer((req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  const path = (req.url || '').split('?')[0];
  const asset = path === '/' ? '/index.html' : path;
  const sprite = spritePattern.test(asset);
  const exists = assets.has(asset) || sprite;
  const selected = exists ? asset : '/404.html';
  res.writeHead(exists ? 200 : 404, {
    'Content-Type': sprite
      ? (asset.endsWith('.webp') ? 'image/webp' : 'image/png')
      : assets.get(selected) + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(resolve(root, selected.slice(1))).on('error', () => res.destroy()).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Local: http://127.0.0.1:${port}/`));
