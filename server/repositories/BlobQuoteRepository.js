import { JsonQuoteRepository } from './JsonQuoteRepository.js';

/** Saved quotes kept in Netlify Blobs (one JSON document under the key "quotes"). */
class BlobQuoteRepository extends JsonQuoteRepository {
  constructor(store, { key = 'quotes' } = {}) {
    super(null);
    this.store = store;
    this.key = key;
  }

  async readAll() {
    const raw = await this.store.get(this.key, { type: 'json', consistency: 'strong' });
    return raw && Array.isArray(raw.quotes) ? raw.quotes : [];
  }

  async writeAll(quotes) {
    await this.store.setJSON(this.key, { quotes });
  }
}

export { BlobQuoteRepository };
