/**
 * The contract every product data source must implement.
 *
 * The rest of the app (services, routes) only talks to this interface, so
 * moving from data/catalog.json to a database means writing one new class
 * (see SqlProductRepository.example.js) and changing DATA_SOURCE — nothing else.
 *
 * All methods are async so a DB-backed implementation fits without changes.
 *
 * Shapes (same as data/catalog.json; its top level also has tierDiscounts, the defaults):
 *   Brand     { id, name, logoUrl, sortOrder, active }
 *   SubBrand  { id, brandId, name, sortOrder, active, tierDiscounts: { retailer?, distributor?, premium? } }
 *   Product   { id, sku, subBrandId, category, name, spec, unit, mrp, imageUrl, note,
 *               tags, attributes: { [label]: value }, active,
 *               prices: [{ tier, amount, effectiveFrom }] }
 */
class ProductRepository {
  // ---- reads (active items only) ----
  /** @returns {Promise<{ currency, updatedAt, dataRevision, tierDiscounts, version }>} */
  async getMeta() { throw new Error('not implemented'); }
  /** @returns {Promise<Brand[]>} */
  async listBrands() { throw new Error('not implemented'); }
  /** @param {string} [brandId] @returns {Promise<SubBrand[]>} */
  async listSubBrands(brandId) { throw new Error('not implemented'); }
  /** @returns {Promise<{ items: Product[], total: number }>} */
  async listProducts(filter) { throw new Error('not implemented'); }
  /** @returns {Promise<Product|null>} */
  async getProductById(id) { throw new Error('not implemented'); }

  // ---- admin (includes hidden products) ----
  /** @returns {Promise<Product[]>} every product, active or not */
  async listAllProducts() { throw new Error('not implemented'); }
  /** @returns {Promise<SubBrand[]>} every product line, active or not */
  async listAllSubBrands() { throw new Error('not implemented'); }
  /**
   * Rate discounts (% off the customer price). subBrandId null sets the defaults
   * ({ retailer, distributor, premium }); a sub-brand id sets that line's own values.
   * A null value removes the line's own value, so the default applies again.
   * @returns {Promise<object|null>} the stored values, or null if the line doesn't exist
   */
  async setTierDiscounts(subBrandId, values) { throw new Error('not implemented'); }
  /**
   * Load one product, let `mutate(product)` change it, save it.
   * @returns {Promise<Product|null>} the saved product, or null if not found
   */
  async updateProduct(id, mutate) { throw new Error('not implemented'); }
  /**
   * Apply `mutate` to every product matching `predicate`, in one save.
   * @returns {Promise<Product[]>} the changed products
   */
  async updateProducts(predicate, mutate) { throw new Error('not implemented'); }

  // ---- bulk (spreadsheet import / export) ----
  /** @returns {Promise<{ currency, brands, subBrands, products }>} everything, hidden items too */
  async getSnapshot() { throw new Error('not implemented'); }
  /**
   * Insert-or-replace brands, sub-brands and products by id, in one save.
   * Anything not passed in is left untouched.
   */
  async upsert({ brands = [], subBrands = [], products = [] }) { throw new Error('not implemented'); }
}

export { ProductRepository };
