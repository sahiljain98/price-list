/**
 * Edits made in the app: price, MRP, partner discount, visibility, and a discount
 * for a whole product line. Saved to the catalog, the single source of truth.
 */
import { resolvePrices } from './catalogService.js';

class ValidationError extends Error {}
const today = () => new Date().toISOString().slice(0, 10);

function num(v, field, { min = 0, max = 1e9, nullable = false } = {}) {
  if (v === null || v === '') {
    if (nullable) return null;
    throw new ValidationError(`${field} is required`);
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new ValidationError(`${field} must be a number between ${min} and ${max}`);
  return Math.round(n * 100) / 100;
}

function date(v) {
  if (v == null || v === '') return today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new ValidationError('effectiveFrom must be YYYY-MM-DD');
  return v;
}

/** Turn a request body into a clean patch; unknown fields are ignored. */
function cleanPatch(body) {
  if (!body || typeof body !== 'object') throw new ValidationError('Expected a JSON object');
  const patch = {};
  if ('customerPrice' in body) {
    patch.customerPrice = num(body.customerPrice, 'customerPrice', { min: 0.01 });
    patch.effectiveFrom = date(body.effectiveFrom);
  }
  if ('mrp' in body) patch.mrp = num(body.mrp, 'mrp', { nullable: true });
  if ('partnerDiscountPct' in body) patch.partnerDiscountPct = num(body.partnerDiscountPct, 'partnerDiscountPct', { max: 100, nullable: true });
  if ('active' in body) patch.active = Boolean(body.active);
  if (!Object.keys(patch).length) throw new ValidationError('Nothing to change');
  return patch;
}

function applyPatch(p, patch) {
  if (patch.customerPrice != null) {
    const sameDay = p.prices.find(x => x.tier === 'customer' && x.effectiveFrom === patch.effectiveFrom);
    if (sameDay) sameDay.amount = patch.customerPrice;
    else p.prices.push({ tier: 'customer', amount: patch.customerPrice, effectiveFrom: patch.effectiveFrom });
    p.prices.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.tier.localeCompare(b.tier));
  }
  if ('mrp' in patch) p.mrp = patch.mrp;
  if ('partnerDiscountPct' in patch) p.partnerDiscountPct = patch.partnerDiscountPct;
  if ('active' in patch) p.active = patch.active;
}

function createAdminService(productRepo) {

  return {
    async updateProduct(id, body) {
      const patch = cleanPatch(body);
      const saved = await productRepo.updateProduct(id, p => applyPatch(p, patch));
      return saved ? resolvePrices(saved) : null;
    },

    /** Set one partner discount % for a product line (sub-brand), optionally one category in it. */
    async applyLineDiscount(body) {
      const subBrandId = typeof body?.subBrandId === 'string' ? body.subBrandId : '';
      if (!subBrandId) throw new ValidationError('subBrandId is required');
      const category = typeof body.category === 'string' && body.category ? body.category : null;
      const pct = num(body.partnerDiscountPct, 'partnerDiscountPct', { max: 100, nullable: true });
      const changed = await productRepo.updateProducts(
        p => p.subBrandId === subBrandId && (!category || p.category === category),
        p => { p.partnerDiscountPct = pct; },
      );
      return { updated: changed.length };
    },
  };
}

export { createAdminService, ValidationError };
