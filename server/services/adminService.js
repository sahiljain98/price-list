/**
 * Edits made in the app: price, MRP and visibility of a product, and the rate
 * discounts (defaults and per product line). Saved to the catalog, the single
 * source of truth.
 */
import { DISCOUNT_TIERS } from './catalogService.js';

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
  if ('active' in body) patch.active = Boolean(body.active);
  if (!Object.keys(patch).length) throw new ValidationError('Nothing to change');
  return patch;
}

function applyPatch(p, patch) {
  if (patch.customerPrice != null) {
    const sameDay = p.prices.find(x => x.tier === 'customer' && x.effectiveFrom === patch.effectiveFrom);
    if (sameDay) {
      if (sameDay.amount !== patch.customerPrice) delete sameDay.fixedRates;
      sameDay.amount = patch.customerPrice;
    }
    else p.prices.push({ tier: 'customer', amount: patch.customerPrice, effectiveFrom: patch.effectiveFrom });
    p.prices.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.tier.localeCompare(b.tier));
  }
  if ('mrp' in patch) p.mrp = patch.mrp;
  if ('active' in patch) p.active = patch.active;
}

function createAdminService(productRepo, catalogService) {
  return {
    async updateProduct(id, body) {
      const patch = cleanPatch(body);
      const saved = await productRepo.updateProduct(id, p => applyPatch(p, patch));
      return saved ? (await catalogService.resolver())(saved) : null;
    },

    /**
     * Rate discounts. { subBrandId?, discounts: { retailer, distributor, premium } }.
     * Without subBrandId: the defaults (each must be a number). With it: that line's own
     * values, where null means "use the default".
     */
    async setTierDiscounts(body) {
      if (!body || typeof body !== 'object') throw new ValidationError('Expected a JSON object');
      const subBrandId = typeof body.subBrandId === 'string' && body.subBrandId ? body.subBrandId : null;
      const input = body.discounts && typeof body.discounts === 'object' ? body.discounts : null;
      if (!input) throw new ValidationError('discounts is required');
      const values = {};
      for (const t of DISCOUNT_TIERS) {
        if (!(t in input)) continue;
        values[t] = num(input[t], `${t} discount`, { max: 100, nullable: !!subBrandId });
      }
      if (!Object.keys(values).length) throw new ValidationError(`Nothing to change. Use ${DISCOUNT_TIERS.join(', ')}`);
      const saved = await productRepo.setTierDiscounts(subBrandId, values);
      if (saved === null) throw new ValidationError('That product line does not exist');
      return { subBrandId, discounts: saved };
    },
  };
}

export { createAdminService, ValidationError };
