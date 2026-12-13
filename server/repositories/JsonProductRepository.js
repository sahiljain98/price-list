import fs from 'node:fs';
import { ProductRepository } from './ProductRepository.js';
import { writeAtomic, createQueue } from '../lib/files.js';

/**
 * The catalog as one JSON document. This class holds all the logic; where the
 * document is kept is decided by three storage hooks:
 *   version()      a string that changes whenever the document changes
 *   readRaw()      the parsed document
 *   writeRaw(doc)  save the document
 * Here they use a file (data/catalog.json). BlobProductRepository overrides them
 * to use Netlify Blobs instead.
 */
class JsonProductRepository extends ProductRepository {
  constructor(filePath) {
    super();
    this.filePath = filePath;
    this.cache = null;
    this.cacheVersion = null;
    this.queue = createQueue();
  }

  // ---- storage hooks (file) ----
  async version() { return String((await fs.promises.stat(this.filePath)).mtimeMs); }
  async readRaw() { return JSON.parse(await fs.promises.readFile(this.filePath, 'utf8')); }
  async writeRaw(raw) { await writeAtomic(this.filePath, JSON.stringify(raw, null, 2) + '\n'); }

  async load() {
    const version = await this.version();
    if (this.cache && version === this.cacheVersion) return this.cache;

    const raw = await this.readRaw();
    validateCatalog(raw);

    const brands = raw.brands.filter(b => b.active !== false).sort(bySort);
    const brandIds = new Set(brands.map(b => b.id));
    const subBrands = raw.subBrands.filter(s => s.active !== false && brandIds.has(s.brandId)).sort(bySort);
    const subBrandById = new Map(subBrands.map(s => [s.id, s]));
    const products = raw.products.filter(p => p.active !== false && subBrandById.has(p.subBrandId));

    this.cache = {
      meta: { currency: raw.currency, updatedAt: raw.updatedAt, dataRevision: raw.dataRevision || 1, tierDiscounts: raw.tierDiscounts || {}, version },
      brands, subBrands, subBrandById, products,
      productById: new Map(products.map(p => [p.id, p])),
      allProducts: raw.products,
      allSubBrands: raw.subBrands,
    };
    this.cacheVersion = version;
    return this.cache;
  }

  async getMeta() { return (await this.load()).meta; }
  async listBrands() { return (await this.load()).brands; }

  async listSubBrands(brandId) {
    const { subBrands } = await this.load();
    return brandId ? subBrands.filter(s => s.brandId === brandId) : subBrands;
  }

  async listProducts({ brandId, subBrandId, q, limit, offset = 0 } = {}) {
    const { products, subBrandById } = await this.load();
    const terms = (q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const items = products.filter(p => {
      const sb = subBrandById.get(p.subBrandId);
      if (subBrandId && p.subBrandId !== subBrandId) return false;
      if (brandId && sb.brandId !== brandId) return false;
      if (terms.length) {
        const hay = [p.name, p.sku, p.category, p.spec, p.unit, ...(p.tags || []), ...Object.values(p.attributes || {})]
          .filter(Boolean).join(' ').toLowerCase();
        const compact = hay.replace(/\s+/g, '');
        return terms.every(t => hay.includes(t) || compact.includes(t));
      }
      return true;
    });
    const end = limit ? offset + limit : undefined;
    return { items: items.slice(offset, end), total: items.length };
  }

  async getProductById(id) { return (await this.load()).productById.get(id) || null; }

  async listAllProducts() { return (await this.load()).allProducts; }
  async listAllSubBrands() { return (await this.load()).allSubBrands; }

  /**
   * Set rate discounts. subBrandId null = the defaults; otherwise that product line's
   * own values (a null value removes the line's own value, so the default applies).
   */
  setTierDiscounts(subBrandId, values) {
    return this.queue(async () => {
      const raw = await this.readRaw();
      let target;
      if (subBrandId) {
        const sb = raw.subBrands.find(s => s.id === subBrandId);
        if (!sb) return null;
        target = sb.tierDiscounts = { ...(sb.tierDiscounts || {}) };
      } else {
        target = raw.tierDiscounts = { ...(raw.tierDiscounts || {}) };
      }
      for (const [k, v] of Object.entries(values)) { if (v == null) delete target[k]; else target[k] = v; }
      raw.updatedAt = new Date().toISOString().slice(0, 10);
      validateCatalog(raw);
      await this.writeRaw(raw);
      this.cache = null;
      return { ...target };
    });
  }

  async updateProduct(id, mutate) {
    const changed = await this.updateProducts(p => p.id === id, mutate);
    return changed[0] || null;
  }

  async getSnapshot() {
    const raw = await this.readRaw();
    return { currency: raw.currency, dataRevision: raw.dataRevision, tierDiscounts: raw.tierDiscounts, brands: raw.brands, subBrands: raw.subBrands, products: raw.products };
  }

  upsert({ brands = [], subBrands = [], products = [] }) {
    return this.queue(async () => {
      const raw = await this.readRaw();
      const put = (list, items) => {
        const index = new Map(list.map((x, i) => [x.id, i]));
        for (const it of items) { if (index.has(it.id)) list[index.get(it.id)] = it; else { index.set(it.id, list.length); list.push(it); } }
      };
      put(raw.brands, brands);
      put(raw.subBrands, subBrands);
      put(raw.products, products);
      raw.updatedAt = new Date().toISOString().slice(0, 10);
      validateCatalog(raw);
      await this.writeRaw(raw);
      this.cache = null;
      return { brands: brands.length, subBrands: subBrands.length, products: products.length };
    });
  }

  updateProducts(predicate, mutate) {
    return this.queue(async () => {
      const raw = await this.readRaw();
      const changed = raw.products.filter(predicate);
      if (!changed.length) return [];
      changed.forEach(mutate);
      raw.updatedAt = new Date().toISOString().slice(0, 10);
      validateCatalog(raw);
      await this.writeRaw(raw);
      this.cache = null;
      return changed;
    });
  }
}

function bySort(a, b) {
  return (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name);
}

function validateCatalog(c) {
  const fail = msg => { throw new Error(`catalog.json invalid: ${msg}`); };
  if (!c || typeof c !== 'object') fail('not an object');
  for (const key of ['brands', 'subBrands', 'products']) {
    if (!Array.isArray(c[key])) fail(`"${key}" must be an array`);
  }
  const ids = new Set();
  for (const p of c.products) {
    if (!p.id || !p.sku || !p.name || !p.subBrandId) fail(`product missing id/sku/name/subBrandId: ${JSON.stringify(p).slice(0, 120)}`);
    if (ids.has(p.id)) fail(`duplicate product id "${p.id}"`);
    ids.add(p.id);
    if (!Array.isArray(p.prices)) fail(`product "${p.id}" has no prices array`);
  }
}

export { JsonProductRepository };
