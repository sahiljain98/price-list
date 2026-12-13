import { JsonProductRepository } from './JsonProductRepository.js';

/**
 * The catalog kept in Netlify Blobs (one JSON document under the key "catalog").
 * Same logic as JsonProductRepository; only the three storage hooks differ.
 *
 * On the very first request, when the store is still empty, it is seeded with the
 * catalog.json bundled into the deploy. After that the store is the single source of
 * truth, and later deploys leave it alone. Change data through the app (edits,
 * rate discounts, Upload sheet).
 *
 * The one exception is "dataRevision" in catalog.json. When a deploy's catalog.json has a
 * higher dataRevision than the stored catalog, the stored catalog is REPLACED by the file
 * (saved quotes are separate and stay). Use it to push a change made in the file itself.
 * Anything edited in the app since the last replace is lost, so download a backup first.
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
    this.revisionChecked = null; // promise: the revision check runs once per instance
  }

  /** Replace the stored catalog when the bundled one has a higher dataRevision. */
  checkRevision() {
    if (!this.revisionChecked) {
      this.revisionChecked = (async () => {
        if (!this.seed) return;
        const stored = await this.store.get(this.key, { type: 'json', consistency: 'strong' });
        if (!stored) return; // empty store: the normal seeding below handles it
        const want = Number(this.seed.dataRevision) || 1;
        const have = Number(stored.dataRevision) || 1;
        if (want > have) {
          await this.store.setJSON(this.key, this.seed);
          console.log(`catalog replaced from the deploy: dataRevision ${have} -> ${want}`);
        }
      })().catch(err => { this.revisionChecked = null; throw err; });
    }
    return this.revisionChecked;
  }

  async ensureSeeded() {
    if (!this.seed) throw new Error('The catalog store is empty and there is no seed catalog to start from');
    // onlyIfNew: if two cold starts race, only the first write wins and nothing is overwritten.
    await this.store.setJSON(this.key, this.seed, { onlyIfNew: true });
  }

  async version() {
    await this.checkRevision();
    let meta = await this.store.getMetadata(this.key, { consistency: 'strong' });
    if (!meta) { await this.ensureSeeded(); meta = await this.store.getMetadata(this.key, { consistency: 'strong' }); }
    return String(meta && meta.etag).replace(/"/g, ''); // Blobs ETags come quoted; the API adds its own quotes
  }

  async readRaw() {
    await this.checkRevision();
    let raw = await this.store.get(this.key, { type: 'json', consistency: 'strong' });
    if (!raw) { await this.ensureSeeded(); raw = await this.store.get(this.key, { type: 'json', consistency: 'strong' }); }
    return raw;
  }

  async writeRaw(raw) {
    await this.store.setJSON(this.key, raw);
  }
}

export { BlobProductRepository };
