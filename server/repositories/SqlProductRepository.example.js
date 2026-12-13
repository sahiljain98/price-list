/**
 * EXAMPLE ONLY — not loaded by default.
 *
 * Shows how a PostgreSQL implementation of the same interface would look,
 * against data/schema.sql. To use it:
 *   1. npm install pg
 *   2. rename this file to SqlProductRepository.js
 *   3. register it in repositories/index.js and set DATA_SOURCE=sql, DATABASE_URL=...
 * Nothing else in the app changes.
 */
import { Pool } from 'pg';
import { ProductRepository } from './ProductRepository.js';

const PRODUCT_SELECT = `
  SELECT p.id, p.sku, p.sub_brand_id AS "subBrandId", p.category, p.name, p.spec, p.unit,
         p.mrp::float AS mrp, p.image_url AS "imageUrl", p.note, p.tags, p.attributes,
         p.partner_discount_pct::float AS "partnerDiscountPct", p.active,
         COALESCE(json_agg(json_build_object(
           'tier', pp.tier, 'amount', pp.amount::float,
           'effectiveFrom', to_char(pp.effective_from, 'YYYY-MM-DD')
         )) FILTER (WHERE pp.tier IS NOT NULL), '[]') AS prices
  FROM products p
  JOIN sub_brands sb ON sb.id = p.sub_brand_id AND sb.active
  JOIN brands b ON b.id = sb.brand_id AND b.active
  LEFT JOIN product_prices pp ON pp.product_id = p.id
  WHERE p.active`;

class SqlProductRepository extends ProductRepository {
  constructor(connectionString) {
    super();
    this.pool = new Pool({ connectionString });
  }

  async getMeta() {
    const { rows } = await this.pool.query(
      `SELECT to_char(MAX(effective_from), 'YYYY-MM-DD') AS "updatedAt" FROM product_prices`);
    return { currency: process.env.CURRENCY || 'INR', updatedAt: rows[0].updatedAt, version: rows[0].updatedAt };
  }

  async listBrands() {
    const { rows } = await this.pool.query(
      `SELECT id, name, logo_url AS "logoUrl", sort_order AS "sortOrder", active
       FROM brands WHERE active ORDER BY sort_order, name`);
    return rows;
  }

  async listSubBrands(brandId) {
    const { rows } = await this.pool.query(
      `SELECT id, brand_id AS "brandId", name, sort_order AS "sortOrder", active
       FROM sub_brands WHERE active AND ($1::text IS NULL OR brand_id = $1)
       ORDER BY sort_order, name`, [brandId || null]);
    return rows;
  }

  async listProducts({ brandId, subBrandId, q, limit = 10000, offset = 0 } = {}) {
    const params = [brandId || null, subBrandId || null, q ? `%${q}%` : null];
    const where = `
      AND ($1::text IS NULL OR sb.brand_id = $1)
      AND ($2::text IS NULL OR p.sub_brand_id = $2)
      AND ($3::text IS NULL OR p.name ILIKE $3 OR p.sku ILIKE $3 OR p.category ILIKE $3 OR p.spec ILIKE $3)`;
    const { rows } = await this.pool.query(
      `${PRODUCT_SELECT} ${where} GROUP BY p.id ORDER BY p.name LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, params);
    const count = await this.pool.query(
      `SELECT COUNT(*)::int AS n FROM products p
       JOIN sub_brands sb ON sb.id = p.sub_brand_id AND sb.active
       JOIN brands b ON b.id = sb.brand_id AND b.active
       WHERE p.active ${where}`, params);
    return { items: rows, total: count.rows[0].n };
  }

  async listAllProducts() {
    // Same SELECT without the active filters, for the Manage screen.
    const { rows } = await this.pool.query(PRODUCT_SELECT.replace('WHERE p.active', 'WHERE TRUE')
      .replace(/ AND sb.active| AND b.active/g, '') + ' GROUP BY p.id ORDER BY p.name');
    return rows;
  }

  async updateProduct(id, mutate) {
    const [saved] = await this.updateProducts(p => p.id === id, mutate, id);
    return saved || null;
  }

  /** Load, let the service mutate in memory, write back in one transaction. */
  async updateProducts(predicate, mutate, onlyId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const all = onlyId ? [await this.getRaw(client, onlyId)].filter(Boolean) : await this.listAllProducts();
      const changed = all.filter(predicate);
      for (const p of changed) {
        mutate(p);
        await client.query('UPDATE products SET mrp = $2, partner_discount_pct = $3, active = $4 WHERE id = $1',
          [p.id, p.mrp, p.partnerDiscountPct, p.active !== false]);
        for (const pr of p.prices) {
          await client.query(`INSERT INTO product_prices (product_id, tier, amount, effective_from) VALUES ($1,$2,$3,$4)
            ON CONFLICT (product_id, tier, effective_from) DO UPDATE SET amount = EXCLUDED.amount`,
            [p.id, pr.tier, pr.amount, pr.effectiveFrom]);
        }
      }
      await client.query('COMMIT');
      return changed;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getSnapshot() {
    const q = sql => this.pool.query(sql).then(r => r.rows);
    const [brands, subBrands] = await Promise.all([
      q('SELECT id, name, logo_url AS "logoUrl", sort_order AS "sortOrder", active FROM brands ORDER BY sort_order'),
      q('SELECT id, brand_id AS "brandId", name, sort_order AS "sortOrder", active FROM sub_brands ORDER BY sort_order'),
    ]);
    return { currency: process.env.CURRENCY || 'INR', brands, subBrands, products: await this.listAllProducts() };
  }

  async upsert({ brands = [], subBrands = [], products = [] }) {
    // INSERT ... ON CONFLICT (id) DO UPDATE for each list, then product_prices as in updateProducts(), in one transaction.
    throw new Error('Write the upsert for your database here (see updateProducts for the pattern).');
  }

  async getRaw(client, id) {
    const { rows } = await client.query(`${PRODUCT_SELECT.replace('WHERE p.active', 'WHERE TRUE')} AND p.id = $1 GROUP BY p.id`, [id]);
    return rows[0];
  }

  async getProductById(id) {
    const { rows } = await this.pool.query(`${PRODUCT_SELECT} AND p.id = $1 GROUP BY p.id`, [id]);
    return rows[0] || null;
  }
}

export { SqlProductRepository };
