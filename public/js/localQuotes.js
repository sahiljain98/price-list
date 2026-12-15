// Saved quotes, kept on this device (localStorage). No PIN, no server.
// Line prices are snapshotted at save time, so the Saved list can show which prices changed since.

import { state } from './store.js';

const KEY = 'pl.savedQuotes.v1';
const MAX_LINES = 300;

function read() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); }
  catch { throw new Error('Could not save: this browser’s storage is full or blocked'); }
}
function newId() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

function build(body, existing) {
  const tier = body.tier || 'customer';
  const lines = [];
  for (const it of (body.items || []).slice(0, MAX_LINES)) {
    const p = state.productById.get(it.productId);
    const qty = Math.floor(Number(it.qty));
    if (!p || !(qty >= 1)) continue;
    lines.push({ productId: p.id, sku: p.sku, name: p.name, spec: p.spec, unit: p.unit, qty, unitPrice: p.price[tier] });
  }
  if (!lines.length) throw new Error('A quote needs at least one item');
  const now = new Date().toISOString();
  return {
    id: existing ? existing.id : newId(),
    name: String(body.name || '').trim().slice(0, 80),
    tier,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
    total: Math.round(lines.reduce((s, l) => s + (l.unitPrice || 0) * l.qty, 0) * 100) / 100,
    lines,
  };
}

export const localQuotes = {
  list: () => read().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  create(body) { const q = build(body); write([q, ...read()]); return q; },
  /** Returns null if the quote was deleted meanwhile. */
  update(id, body) {
    const list = read();
    const i = list.findIndex(q => q.id === id);
    if (i < 0) return null;
    list[i] = build(body, list[i]);
    write(list);
    return list[i];
  },
  delete(id) { write(read().filter(q => q.id !== id)); },
};
