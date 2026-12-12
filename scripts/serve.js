import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  host: { type: 'string', default: '127.0.0.1' },
  port: { type: 'string', default: process.env.PORT || '4173' },
} });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('Choose a port between 0 and 65535.');
}
const root = await realpath(fileURLToPath(new URL('../web/', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const type = types[path.extname(pathname)];
  if (!type || /[\\:\0]/u.test(pathname)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const file = await realpath(path.join(root, pathname));
    if (file.startsWith(root + path.sep)) {
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
  } catch { /* absent file */ }
  res.writeHead(404).end();
});

server.on('error', err => {
  console.error('Could not start Stilltime:', err.message);
  process.exitCode = 1;
});
server.listen(port, values.host, () => {
  const { port: bound } = server.address();
  const exposed = values.host === '0.0.0.0' || values.host === '::';
  const host = values.host.includes(':') ? `[${values.host}]` : values.host;
  console.log(`Stilltime is available at http://${exposed ? 'localhost' : host}:${bound}/`);
  if (exposed) {
    for (const info of Object.values(networkInterfaces()).flat()) {
      if (info && info.family === 'IPv4' && !info.internal) {
        console.log(`On your network: http://${info.address}:${bound}/`);
      }
    }
  }
});
