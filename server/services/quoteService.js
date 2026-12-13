/**
 * Saved quotes. Line prices are taken from the catalog at save time (never trusted
 * from the browser) and stored as a snapshot, so the app can tell you later which
 * prices have changed since the quote was sent.
 */
import crypto from 'node:crypto';
import { ValidationError } from './adminService.js';
import { TIERS } from './catalogService.js';

const TIER_IDS = TIERS.map(t => t.id);

const MAX_LINES = 300;

function createQuoteService(quoteRepo, catalogService) {
  async function build(body, existing) {
    if (!body || typeof body !== 'object') throw new ValidationError('Expected a JSON object');
    const name = String(body.name || '').trim().slice(0, 80);
    const tier = TIER_IDS.includes(body.tier) ? body.tier : 'customer';
    const input = Array.isArray(body.items) ? body.items : [];
    if (!input.length) throw new ValidationError('A quote needs at least one item');
    if (input.length > MAX_LINES) throw new ValidationError(`At most ${MAX_LINES} items`);

    const byId = new Map((await catalogService.listAllProducts()).filter(p => p.active !== false).map(p => [p.id, p]));
    const lines = [];
    for (const it of input) {
      const qty = Math.floor(Number(it && it.qty));
      if (!it || typeof it.productId !== 'string' || !(qty >= 1 && qty <= 100000)) {
        throw new ValidationError('Each item needs a productId and a qty of 1 or more');
      }
      const p = byId.get(it.productId);
      if (!p) continue; // product removed since: drop the line
      lines.push({ productId: p.id, sku: p.sku, name: p.name, spec: p.spec, unit: p.unit, qty, unitPrice: p.price[tier] });
    }
    if (!lines.length) throw new ValidationError('None of these products exist any more');

    const now = new Date().toISOString();
    return {
      id: existing ? existing.id : crypto.randomBytes(8).toString('hex'),
      name,
      tier,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      total: Math.round(lines.reduce((s, l) => s + (l.unitPrice || 0) * l.qty, 0) * 100) / 100,
      lines,
    };
  }

  return {
    list: () => quoteRepo.list(),
    get: id => quoteRepo.get(id),
    async create(body) { return quoteRepo.save(await build(body)); },
    async update(id, body) {
      const existing = await quoteRepo.get(id);
      if (!existing) return null;
      return quoteRepo.save(await build(body, existing));
    },
    delete: id => quoteRepo.delete(id),
  };
}

export { createQuoteService };
