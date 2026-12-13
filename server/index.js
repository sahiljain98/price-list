/**
 * Zero-dependency Node server: static frontend + the JSON API in ./app.js.
 * Use this anywhere Node runs with a disk (your PC, a VPS, Render, Railway…).
 * On Netlify the API runs as a Function instead: see netlify/functions/api.mjs.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import config from './config.js';
import { createRepositories } from './repositories/index.js';
import { createApp, SECURITY_HEADERS } from './app.js';

const app = createApp({ repos: createRepositories(config), config });
const MAX_BODY = 8 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const body = await readBody(req);
      if (body === null) return reply(req, res, { status: 413, headers: { 'Content-Type': 'application/json' }, body: '{"error":"Request too large"}' });
      const out = await app.handle({ method: req.method, url, headers: req.headers, body, ip: req.socket.remoteAddress || '' });
      return reply(req, res, out);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(req, res, { status: 405, headers: {}, body: 'Method not allowed' });
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error(err);
    reply(req, res, { status: 500, headers: { 'Content-Type': 'application/json' }, body: '{"error":"Internal error"}' });
  }
});

/** Resolves to the body Buffer, or null if it is too large. */
function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return Promise.resolve(Buffer.alloc(0));
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c); // past the limit: keep reading, but drop it
    });
    req.on('end', () => resolve(size > MAX_BODY ? null : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function reply(req, res, { status, headers = {}, body }) {
  const h = { ...SECURITY_HEADERS, ...headers };
  if (body === undefined || status === 204 || status === 304) { res.writeHead(status, h); return res.end(); }
  let payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && payload.length > 1024) {
    payload = zlib.gzipSync(payload);
    h['Content-Encoding'] = 'gzip';
    h['Vary'] = 'Accept-Encoding';
  }
  h['Content-Length'] = payload.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : payload);
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, ''); }
  catch { return reply(req, res, { status: 400, body: 'Bad path' }); }
  const file = path.resolve(config.publicDir, rel);
  if (!file.startsWith(config.publicDir + path.sep)) return reply(req, res, { status: 403, body: 'Forbidden' });

  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      if (!path.extname(rel)) return serveStatic(req, res, '/'); // app shell
      return reply(req, res, { status: 404, body: 'Not found' });
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': type.startsWith('image/') ? 'public, max-age=604800' : 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

server.listen(config.port, config.host, () => {
  console.log(`Price list running at http://${config.host}:${config.port} (data: ${config.dataSource}, editing: ${app.auth.enabled ? 'on' : 'off - set ADMIN_PIN'})`);
});
