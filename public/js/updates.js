// Works out "price sheets" from each product's price history: one sheet per
// (brand, effective date) with the prices that changed and the products added.

import { state, brandOf } from './store.js';
import { pct } from './format.js';

let memo = { catalog: null, sheets: [], newIds: new Set() };

function compute() {
  if (memo.catalog === state.catalog) return memo;
  const products = state.catalog ? state.catalog.products : [];

  // Explicitly tagged additions also count on a brand's first sheet.
  const brandFirst = new Map();
  for (const p of products) {
    const first = p.history[p.history.length - 1];
    if (!first) continue;
    const { brand } = brandOf(p);
    const b = brand ? brand.id : '';
    if (!brandFirst.has(b) || first.effectiveFrom < brandFirst.get(b)) brandFirst.set(b, first.effectiveFrom);
  }

  const sheets = new Map();
  const sheet = (brand, d) => {
    const key = `${d}|${brand.id}`;
    if (!sheets.has(key)) sheets.set(key, { key, date: d, brandId: brand.id, brandName: brand.name, changes: [], added: [] });
    return sheets.get(key);
  };

  for (const p of products) {
    const { brand } = brandOf(p);
    if (!brand) continue;
    const h = p.history.filter(x => !x.upcoming).slice().reverse(); // oldest first
    for (let i = 1; i < h.length; i++) {
      if (h[i].amount === h[i - 1].amount) continue;
      sheet(brand, h[i].effectiveFrom).changes.push({ p, from: h[i - 1].amount, to: h[i].amount, pct: pct(h[i - 1].amount, h[i].amount) });
    }
    if (h[0] && (h[0].effectiveFrom > brandFirst.get(brand.id) || p.tags?.includes('UPDATED'))) {
      sheet(brand, h[0].effectiveFrom).added.push({ p, to: h[0].amount });
    }
  }

  // Newest first; on the same date, the sheet with the most changes first.
  const size = s => s.changes.length + s.added.length;
  const list = [...sheets.values()].sort((a, b) => b.date.localeCompare(a.date) || size(b) - size(a) || a.brandName.localeCompare(b.brandName));
  for (const s of list) {
    s.up = s.changes.filter(c => c.to > c.from).length;
    s.down = s.changes.length - s.up;
    s.check = s.changes.filter(c => Math.abs(c.pct) >= 40).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  }

  // "New" tag: added in the brand's latest sheet only (older additions are just part of the list now).
  const latestByBrand = new Map();
  for (const s of list) if (!latestByBrand.has(s.brandId)) latestByBrand.set(s.brandId, s.date);
  const newIds = new Set();
  for (const s of list) if (latestByBrand.get(s.brandId) === s.date) for (const a of s.added) newIds.add(a.p.id);

  memo = { catalog: state.catalog, sheets: list, newIds };
  return memo;
}

export const sheets = () => compute().sheets;
export const newProductIds = () => compute().newIds;
