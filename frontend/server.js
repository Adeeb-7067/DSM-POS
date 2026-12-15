// Serves the Vite build in ./dist for pm2 (like the CMS frontend's server.js); nginx proxies the domain here.
// Node built-ins only, so it keeps working after `npm ci` (this app has no express). Port comes from pm2's env.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const PORT = Number(process.env.PORT);
const ROOT = resolve(import.meta.dirname, 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.map': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

async function fileAt(urlPath) {
  const file = resolve(ROOT, '.' + urlPath);
  if (!file.startsWith(ROOT + sep)) return null; // never serve anything outside dist (../ tricks)
  const info = await stat(file).catch(() => null);
  return info?.isFile() ? { file, size: info.size } : null;
}

createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return res.writeHead(400).end(); }
  const isAsset = urlPath.startsWith('/assets/');
  let found = await fileAt(urlPath);
  if (!found && isAsset) return res.writeHead(404).end(); // an old hashed file must not be cached as index.html
  found ??= await fileAt('/index.html'); // single-page app: every other route gets index.html
  if (!found) return res.writeHead(503).end(); // dist is missing or being rebuilt
  res.writeHead(200, {
    'Content-Type': TYPES[extname(found.file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': found.size,
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(found.file).on('error', () => res.destroy()).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`Serving ${ROOT} on 127.0.0.1:${PORT}`));
