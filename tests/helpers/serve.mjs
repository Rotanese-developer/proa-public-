// Tiny static file server for tests and local use: node tests/helpers/serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const appRoot = path.join(repo, 'app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

// base: serve the app under a sub-folder (e.g. '/proa/', as GitHub Pages does).
export function serve(port = 0, { base = '/' } = {}) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (base !== '/') {
      if (p === base.slice(0, -1)) { res.writeHead(301, { Location: base }); res.end(); return; }
      if (!p.startsWith(base)) { res.writeHead(404); res.end('not found'); return; }
      p = '/' + p.slice(base.length);
    }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(appRoot, p);
    if (!file.startsWith(appRoot + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(port, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}${base}` })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { url } = await serve(Number(process.argv[2]) || 8080);
  console.log('Proa at ' + url);
}
