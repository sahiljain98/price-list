/**
 * Contract for saved quotes. Same idea as ProductRepository: swap the JSON file
 * for a `quotes` + `quote_lines` table later (see data/schema.sql) without
 * touching routes or the frontend.
 *
 *   Quote { id, name, tier: 'customer'|'retailer'|'distributor'|'premium', createdAt, updatedAt, total,
 *           lines: [{ productId, sku, name, spec, unit, qty, unitPrice }] }
 */
class QuoteRepository {
  /** @returns {Promise<Quote[]>} newest first */
  async list() { throw new Error('not implemented'); }
  /** @returns {Promise<Quote|null>} */
  async get(id) { throw new Error('not implemented'); }
  /** Insert or replace by id. @returns {Promise<Quote>} */
  async save(quote) { throw new Error('not implemented'); }
  /** @returns {Promise<boolean>} true if it existed */
  async delete(id) { throw new Error('not implemented'); }
}

export { QuoteRepository };
