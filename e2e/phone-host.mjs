// Serves the browser build of the phone app, and passes /api on to a real server, so tests can drive the app's own code.
// node phone-host.mjs <port> <server address> [folder]
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const [port, target, folder = fileURLToPath(new URL('../apps/mobile/dist', import.meta.url))] = process.argv.slice(2);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
};
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.startsWith('/api/') || path === '/health') {
    const to = new URL(req.url, target);
    const pass = request(to, { method: req.method, headers: { ...req.headers, host: to.host, origin: to.origin } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    pass.on('error', () => res.writeHead(502).end());
    return void req.pipe(pass);
  }
  const file = join(folder, normalize(path));
  const found = file.startsWith(folder) && existsSync(file) && statSync(file).isFile() ? file : join(folder, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(found)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(found).pipe(res);
}).listen(Number(port), '0.0.0.0');
