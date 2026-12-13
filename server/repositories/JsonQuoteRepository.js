import fs from 'node:fs';
import { QuoteRepository } from './QuoteRepository.js';
import { writeAtomic, createQueue } from '../lib/files.js';

/** Stores saved quotes in data/quotes.json ({ "quotes": [...] }). */
class JsonQuoteRepository extends QuoteRepository {
  constructor(filePath) {
    super();
    this.filePath = filePath;
    this.queue = createQueue();
  }

  async readAll() {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.filePath, 'utf8'));
      return Array.isArray(raw.quotes) ? raw.quotes : [];
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async writeAll(quotes) {
    await writeAtomic(this.filePath, JSON.stringify({ quotes }, null, 2) + '\n');
  }

  async list() {
    return (await this.readAll()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id) {
    return (await this.readAll()).find(q => q.id === id) || null;
  }

  save(quote) {
    return this.queue(async () => {
      const all = await this.readAll();
      const i = all.findIndex(q => q.id === quote.id);
      if (i >= 0) all[i] = quote; else all.push(quote);
      await this.writeAll(all);
      return quote;
    });
  }

  delete(id) {
    return this.queue(async () => {
      const all = await this.readAll();
      const next = all.filter(q => q.id !== id);
      if (next.length === all.length) return false;
      await this.writeAll(next);
      return true;
    });
  }
}

export { JsonQuoteRepository };
