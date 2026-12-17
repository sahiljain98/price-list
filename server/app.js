/**
 * The JSON API, free of any hosting platform. Both the Node server (server/index.js)
 * and the Netlify Function (netlify/functions/api.mjs) wrap this.
 *
 * Public (read-only):
 *   GET  /api/health
 *   GET  /api/session                 { editingEnabled, authenticated }
 *   GET  /api/catalog                 everything the UI needs, in one call (ETag-cached)
 *   GET  /api/products?brandId=&subBrandId=&q=&limit=&offset=
 *   GET  /api/products/:id
 *   POST /api/dlp                     { pin } -> { costs } (independent read-only PIN)
 *   POST /api/login                   { pin } -> { token, expiresAt }
 *
 * Needs "Authorization: Bearer <token>" from /api/login:
 *   GET    /api/admin/products        all products, hidden ones too
 *   PATCH  /api/admin/products/:id    { customerPrice, effectiveFrom, mrp, active }
 *   PUT    /api/admin/tier-discounts  { subBrandId?, discounts: { retailer, distributor, premium } }
 *                                     no subBrandId: the defaults; with it: that line (null = default)
 *   GET    /api/admin/prices.csv      every product as a spreadsheet (built from the catalog)
 *   POST   /api/admin/import          { csv, dryRun } merge an edited sheet into the catalog
 *   GET    /api/admin/backup.json     the whole catalog + saved quotes, for safe keeping
 *   GET    /api/quotes                saved quotes
 *   POST   /api/quotes                { name, tier (customer|retailer|distributor|premium), items: [{ productId, qty }] }
 *   PUT    /api/quotes/:id
 *   DELETE /api/quotes/:id
 *
 * handle() takes { method, url (URL), headers (lower-case keys), body (Buffer|string|null), ip }
 * and returns { status, headers, body }.
 */
import { createCatalogService } from './services/catalogService.js';
import { createAdminService, ValidationError } from './services/adminService.js';
import { createQuoteService } from './services/quoteService.js';
import { createSheetService } from './services/sheetService.js';
import { createDlpCheck } from './dlp.js';
import { createAuth } from './auth.js';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function createApp({ repos, config }) {
  const catalog = createCatalogService(repos.products);
  const admin = createAdminService(repos.products, catalog);
  const sheets = createSheetService(repos.products);
  const quotes = createQuoteService(repos.quotes, catalog);
  const checkDlp = createDlpCheck();
  const auth = createAuth({ pin: config.adminPin, secret: config.sessionSecret, ttlDays: config.sessionDays, requireSecret: !!config.requireSessionSecret });

  const json = (status, body, headers = {}) => ({
    status,
    headers: { ...SECURITY_HEADERS, ...(body === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  function readJson(req, limit = 256 * 1024) {
    if (!/application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send JSON (Content-Type: application/json)');
    const text = req.body == null ? '' : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (Buffer.byteLength(text) > limit) throw new HttpError(413, 'Request too large');
    try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'Invalid JSON'); }
  }

  async function route(req) {
    const p = req.url.pathname;
    const m = req.method;

    // ---------- public ----------
    if (m === 'GET' && p === '/api/health') return json(200, { ok: true });

    if (m === 'GET' && p === '/api/session') {
      return json(200, { editingEnabled: auth.enabled, editingNote: auth.disabledReason, authenticated: auth.verify(req) }, { 'Cache-Control': 'no-store' });
    }

    if (m === 'POST' && p === '/api/login') {
      const body = readJson(req);
      const r = auth.login(String(body.pin || ''), req.ip || '');
      return r.ok ? json(200, { token: r.token, expiresAt: r.expiresAt }) : json(r.status, { error: r.error });
    }

    if (m === 'GET' && p === '/api/catalog') {
      const meta = await catalog.getMeta();
      const etag = `"${meta.version}"`;
      if (req.headers['if-none-match'] === etag) return json(304, undefined, { ETag: etag });
      return json(200, await catalog.getCatalog(), { ETag: etag, 'Cache-Control': 'no-cache' });
    }

    if (m === 'GET' && p === '/api/products') {
      const q = req.url.searchParams;
      const limit = clampInt(q.get('limit'), 1, 500, 100);
      const offset = clampInt(q.get('offset'), 0, 1e6, 0);
      const result = await catalog.listProducts({
        brandId: q.get('brandId') || undefined,
        subBrandId: q.get('subBrandId') || undefined,
        q: (q.get('q') || '').slice(0, 100),
        limit, offset,
      });
      return json(200, { ...result, limit, offset });
    }

    let mm = p.match(/^\/api\/products\/([\w.-]+)$/);
    if (m === 'GET' && mm) {
      const product = await catalog.getProduct(mm[1]);
      return product ? json(200, product) : json(404, { error: 'Not found' });
    }

    if (m === 'POST' && p === '/api/dlp') {
      const status = await checkDlp(readJson(req, 512)?.pin, req.ip || '');
      const headers = { 'Cache-Control': 'no-store' };
      if (status !== 200) {
        const error = status === 429 ? 'Too many attempts. Try again in 15 minutes.'
          : status === 503 ? 'Please try again shortly.' : 'Wrong DLP PIN';
        return json(status, { error }, headers);
      }
      return json(200, { costs: await catalog.listCosts() }, headers);
    }

    // ---------- everything below needs a login ----------
    if (p.startsWith('/api/admin/') || p.startsWith('/api/quotes')) {
      if (!auth.enabled) return json(503, { error: `Editing is turned off. ${auth.disabledReason}` });
      if (!auth.verify(req)) return json(401, { error: 'Please unlock with your PIN' });
    }

    if (m === 'GET' && p === '/api/admin/products') {
      return json(200, { items: await catalog.listAllProducts() }, { 'Cache-Control': 'no-store' });
    }

    mm = p.match(/^\/api\/admin\/products\/([\w.-]+)$/);
    if (m === 'PATCH' && mm) {
      const saved = await admin.updateProduct(mm[1], readJson(req));
      return saved ? json(200, saved) : json(404, { error: 'Not found' });
    }

    if (m === 'PUT' && p === '/api/admin/tier-discounts') {
      return json(200, await admin.setTierDiscounts(readJson(req)));
    }

    if (m === 'GET' && p === '/api/admin/prices.csv') {
      return {
        status: 200,
        headers: {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="prices-${today()}.csv"`,
          'Cache-Control': 'no-store',
        },
        body: '﻿' + await sheets.exportCsv(), // BOM so Excel opens ₹ and accents correctly
      };
    }

    if (m === 'POST' && p === '/api/admin/import') {
      const body = readJson(req, 8 * 1024 * 1024);
      const result = await sheets.importCsv(body.csv, { dryRun: body.dryRun !== false });
      return json(200, result); // problems come back as { ok: false, errors } for the preview
    }

    if (m === 'GET' && p === '/api/admin/backup.json') {
      const backup = { exportedAt: new Date().toISOString(), catalog: await repos.products.getSnapshot(), quotes: await quotes.list() };
      return json(200, backup, { 'Content-Disposition': `attachment; filename="price-list-backup-${today()}.json"`, 'Cache-Control': 'no-store' });
    }

    if (p === '/api/quotes') {
      if (m === 'GET') return json(200, { items: await quotes.list() }, { 'Cache-Control': 'no-store' });
      if (m === 'POST') return json(201, await quotes.create(readJson(req)));
    }

    mm = p.match(/^\/api\/quotes\/([a-f0-9]{16})$/);
    if (mm) {
      if (m === 'GET') { const q = await quotes.get(mm[1]); return q ? json(200, q) : json(404, { error: 'Not found' }); }
      if (m === 'PUT') { const q = await quotes.update(mm[1], readJson(req)); return q ? json(200, q) : json(404, { error: 'Not found' }); }
      if (m === 'DELETE') return (await quotes.delete(mm[1])) ? json(204) : json(404, { error: 'Not found' });
    }

    return json(404, { error: 'Not found' });
  }

  async function handle(req) {
    try {
      return await route(req);
    } catch (err) {
      if (err instanceof ValidationError) return json(400, { error: err.message });
      if (err instanceof HttpError) return json(err.status, { error: err.message });
      console.error(err);
      return json(500, { error: 'Internal error' });
    }
  }

  return { handle, auth };
}

function clampInt(v, min, max, dflt) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}

const today = () => new Date().toISOString().slice(0, 10);

export { createApp, SECURITY_HEADERS };
