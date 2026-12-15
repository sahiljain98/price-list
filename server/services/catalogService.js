/**
 * Business logic on top of the repository: works out the *current* customer price
 * from the price history, and the price for each rate (Retailer, Distributor,
 * Premium Distributor) from dated sheet prices or the product line discount.
 * Routes call this; this calls the repository. Never the other way round.
 *
 * Discounts: catalog.tierDiscounts holds the defaults ({ retailer: 5, distributor: 10,
 * premium: 12 }). A product line (sub-brand) can override any of them in its own
 * tierDiscounts; a missing or null value there means "use the default".
 */
const TIERS = [
  { id: 'customer', name: 'Customer' },
  { id: 'retailer', name: 'Retailer' },
  { id: 'distributor', name: 'Distributor' },
  { id: 'premium', name: 'Premium Distributor' },
];
const DISCOUNT_TIERS = TIERS.slice(1).map(t => t.id);
const DEFAULT_DISCOUNTS = { retailer: 5, distributor: 10, premium: 12 };
const today = () => new Date().toISOString().slice(0, 10);

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** The discount % for each rate in a product line: the line's own value, else the default. */
function lineDiscounts(subBrand, defaults = DEFAULT_DISCOUNTS) {
  const own = (subBrand && subBrand.tierDiscounts) || {};
  const out = {};
  for (const t of DISCOUNT_TIERS) {
    const v = own[t] ?? defaults[t] ?? DEFAULT_DISCOUNTS[t];
    out[t] = Number(v) || 0;
  }
  return out;
}

function resolvePrices(product, discounts = DEFAULT_DISCOUNTS, asOf = today()) {
  const history = product.prices
    .filter(p => p.tier === 'customer' && p.effectiveFrom <= asOf)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const customer = history[0] ? history[0].amount : null;
  const prevCustomer = history[1] ? history[1].amount : null;

  const price = { customer };
  const previous = { customer: prevCustomer };
  for (const t of DISCOUNT_TIERS) {
    const off = 1 - (discounts[t] || 0) / 100;
    price[t] = history[0]?.fixedRates?.[t] ?? (customer == null ? null : round2(customer * off));
    previous[t] = history[1]?.fixedRates?.[t] ?? (prevCustomer == null ? null : round2(prevCustomer * off));
  }

  const customerHistory = product.prices
    .filter(p => p.tier === 'customer')
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
    .map(p => ({ amount: p.amount, effectiveFrom: p.effectiveFrom, upcoming: p.effectiveFrom > asOf }));

  // partnerDiscountPct: old field, ignored. dlp: your cost price, never sent to the public pages.
  const { prices, partnerDiscountPct, dlp, ...rest } = product;
  return {
    ...rest,
    price,
    fixedRates: history[0]?.fixedRates || {},
    previousPrice: previous,
    discounts: { ...discounts },
    history: customerHistory,
    priceUpdatedOn: prices.filter(p => p.effectiveFrom <= asOf)
      .reduce((max, p) => (p.effectiveFrom > max ? p.effectiveFrom : max), ''),
  };
}

function createCatalogService(repo) {
  /** A function that resolves one product with its line's discounts. Hidden lines count too. */
  async function resolver() {
    const [meta, allSubs] = await Promise.all([repo.getMeta(), repo.listAllSubBrands()]);
    const subById = new Map(allSubs.map(s => [s.id, s]));
    const defaults = { ...DEFAULT_DISCOUNTS, ...(meta.tierDiscounts || {}) };
    return p => resolvePrices(p, lineDiscounts(subById.get(p.subBrandId), defaults));
  }

  return {
    async getCatalog() {
      const [meta, brands, subBrands, { items }] = await Promise.all([
        repo.getMeta(), repo.listBrands(), repo.listSubBrands(), repo.listProducts(),
      ]);
      const defaults = { ...DEFAULT_DISCOUNTS, ...(meta.tierDiscounts || {}) };
      const subById = new Map(subBrands.map(s => [s.id, s]));
      return {
        meta: { ...meta, tierDiscounts: defaults },
        tiers: TIERS,
        brands,
        subBrands,
        products: items.map(p => resolvePrices(p, lineDiscounts(subById.get(p.subBrandId), defaults))),
      };
    },

    async listProducts(filter) {
      const [resolve, { items, total }] = await Promise.all([resolver(), repo.listProducts(filter)]);
      return { items: items.map(resolve), total };
    },

    async getProduct(id) {
      const p = await repo.getProductById(id);
      return p ? (await resolver())(p) : null;
    },

    async listAllProducts() {
      const [resolve, all] = await Promise.all([resolver(), repo.listAllProducts()]);
      return all.map(resolve);
    },

    /** Cost prices (DLP) by product id, for the PIN-protected admin API only. */
    async listCosts() {
      const all = await repo.listAllProducts();
      return Object.fromEntries(all.filter(p => typeof p.dlp === 'number').map(p => [p.id, p.dlp]));
    },

    resolver,
    getMeta: () => repo.getMeta(),
  };
}

export { createCatalogService, resolvePrices, lineDiscounts, round2, TIERS, DISCOUNT_TIERS, DEFAULT_DISCOUNTS };
