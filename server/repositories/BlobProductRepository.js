import { JsonProductRepository } from './JsonProductRepository.js';

/**
 * The catalog kept in Netlify Blobs (one JSON document under the key "catalog").
 * Same logic as JsonProductRepository; only the three storage hooks differ.
 *
 * On the very first request, when the store is still empty, it is seeded with the
 * catalog.json bundled into the deploy. After that the store is the single source of
 * truth, and later deploys never overwrite it. Change data through the app
 * (edits, Upload sheet) instead.
 *
 * `store` is a Netlify Blobs store (getStore from @netlify/blobs). Anything with the same
 * get / getMetadata / setJSON methods works, which is how the tests run without Netlify.
 */
class BlobProductRepository extends JsonProductRepository {
  constructor(store, { key = 'catalog', seed } = {}) {
    super(null);
    this.store = store;
    this.key = key;
    this.seed = seed;
  }

  async ensureSeeded() {
    if (!this.seed) throw new Error('The catalog store is empty and there is no seed catalog to start from');
    // onlyIfNew: if two cold starts race, only the first write wins and nothing is overwritten.
    await this.store.setJSON(this.key, this.seed, { onlyIfNew: true });
  }

  async version() {
    let meta = await this.store.getMetadata(this.key, { consistency: 'strong' });
    if (!meta) { await this.ensureSeeded(); meta = await this.store.getMetadata(this.key, { consistency: 'strong' }); }
    return String(meta && meta.etag).replace(/"/g, ''); // Blobs ETags come quoted; the API adds its own quotes
  }

  async readRaw() {
    let raw = await this.store.get(this.key, { type: 'json', consistency: 'strong' });
    if (!raw) { await this.ensureSeeded(); raw = await this.store.get(this.key, { type: 'json', consistency: 'strong' }); }
    return raw;
  }

  async writeRaw(raw) {
    await this.store.setJSON(this.key, raw);
  }
}

export { BlobProductRepository };
