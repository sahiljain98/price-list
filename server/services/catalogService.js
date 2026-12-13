/**
 * Business logic on top of the repository: works out the *current* price for
 * each tier from the price history, and the partner price from the discount %.
 * Routes call this; this calls the repository. Never the other way round.
 */
const TIERS = ['customer', 'partner'];
const today = () => new Date().toISOString().slice(0, 10);

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function resolvePrices(product, asOf = today()) {
  const price = {};
  const previous = {};
  for (const tier of TIERS) {
    const history = product.prices
      .filter(p => p.tier === tier && p.effectiveFrom <= asOf)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    price[tier] = history[0] ? history[0].amount : null;
    previous[tier] = history[1] ? history[1].amount : null;
  }

  // Partner price: a fixed partner price wins; otherwise apply the product's discount %.
  const d = product.partnerDiscountPct;
  let partnerSource = price.partner != null ? 'fixed' : null;
  if (price.partner == null && d != null && price.customer != null) {
    price.partner = round2(price.customer * (1 - d / 100));
    previous.partner = previous.customer != null ? round2(previous.customer * (1 - d / 100)) : null;
    partnerSource = 'discount';
  }

  const customerHistory = product.prices
    .filter(p => p.tier === 'customer')
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
    .map(p => ({ amount: p.amount, effectiveFrom: p.effectiveFrom, upcoming: p.effectiveFrom > asOf }));

  const { prices, ...rest } = product;
  return {
    ...rest,
    price,
    previousPrice: previous,
    partnerSource,
    history: customerHistory,
    priceUpdatedOn: prices.filter(p => p.effectiveFrom <= asOf)
      .reduce((max, p) => (p.effectiveFrom > max ? p.effectiveFrom : max), ''),
  };
}

function createCatalogService(repo) {
  return {
    async getCatalog() {
      const [meta, brands, subBrands, { items }] = await Promise.all([
        repo.getMeta(), repo.listBrands(), repo.listSubBrands(), repo.listProducts(),
      ]);
      return { meta, brands, subBrands, products: items.map(p => resolvePrices(p)) };
    },

    async listProducts(filter) {
      const { items, total } = await repo.listProducts(filter);
      return { items: items.map(p => resolvePrices(p)), total };
    },

    async getProduct(id) {
      const p = await repo.getProductById(id);
      return p ? resolvePrices(p) : null;
    },

    async listAllProducts() {
      return (await repo.listAllProducts()).map(p => resolvePrices(p));
    },

    getMeta: () => repo.getMeta(),
  };
}

export { createCatalogService, resolvePrices, round2 };
