/**
 * Spreadsheet in, spreadsheet out. The catalog (via the repository) is the only
 * source of truth; a CSV is just a way to bulk-edit it in Excel.
 *
 *   exportCsv()            -> CSV text of every product (hidden ones too), current prices
 *   importCsv(text, opts)  -> merges a sheet into the catalog; { dryRun: true } only reports
 *
 * Import rules:
 * - Rows are matched to products by `sku` (or a code generated from brand/sub_brand/name).
 *   Matching products are updated, new ones are added, products NOT in the sheet are left
 *   alone. So a sheet with only one brand's rows is fine. To hide a product, set active = no.
 * - A column that is present sets that field, and an empty cell clears it. A column that is
 *   absent leaves the field as it is. So a supplier sheet without partner_discount_pct keeps
 *   your discounts.
 * - Price history is kept: a new customer price is added with its effective_from date
 *   (blank = today) only when the amount actually changed.
 * - Any problem in any row: nothing is saved, and every problem is listed with its line number.
 *
 * Columns (header names are case-insensitive):
 *   required  brand, sub_brand, name, customer_price
 *   optional  sku, category, spec, unit, mrp, effective_from (YYYY-MM-DD or DD/MM/YYYY),
 *             partner_discount_pct, partner_price (fixed; overrides the discount),
 *             image_url, tags (separated by ;), note, active (no = hidden)
 *   any other column becomes a product detail shown under its header, e.g. "Points".
 */
import { parseCsv, stringifyCsv } from '../lib/csv.js';

const RESERVED = ['brand', 'sub_brand', 'category', 'sku', 'name', 'spec', 'unit', 'customer_price', 'effective_from',
  'partner_discount_pct', 'partner_price', 'mrp', 'image_url', 'tags', 'note', 'active'];
const REQUIRED = ['brand', 'sub_brand', 'name', 'customer_price'];
const MAX_ROWS = 20000;

const todayIso = () => new Date().toISOString().slice(0, 10);
const clone = o => JSON.parse(JSON.stringify(o));

function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '');
}

function toNumber(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[₹$,\s]|\/-$/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

function toIsoDate(v) {
  if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return valid(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  return null;
  function valid(iso) { const d = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null; }
}

/** The price in effect today (else the earliest upcoming one) for a tier. */
function currentRow(prices, tier, asOf = todayIso()) {
  const rows = prices.filter(p => p.tier === tier).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return rows.find(r => r.effectiveFrom <= asOf) || rows[rows.length - 1] || null;
}

/** Add a price row unless it repeats the price already in effect on that date. */
function mergePrice(prices, tier, amount, effectiveFrom) {
  const sameDay = prices.find(p => p.tier === tier && p.effectiveFrom === effectiveFrom);
  if (sameDay) { sameDay.amount = amount; return; }
  const before = prices.filter(p => p.tier === tier && p.effectiveFrom < effectiveFrom)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  if (before && before.amount === amount) return;
  prices.push({ tier, amount, effectiveFrom });
  prices.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.tier.localeCompare(b.tier));
}

function createSheetService(repo) {
  // ---------- export ----------
  async function exportCsv() {
    const snap = await repo.getSnapshot();
    const brandById = new Map(snap.brands.map(b => [b.id, b]));
    const subById = new Map(snap.subBrands.map(s => [s.id, s]));
    const attrKeys = [];
    for (const p of snap.products) for (const k of Object.keys(p.attributes || {})) if (!attrKeys.includes(k)) attrKeys.push(k);

    const order = (a, b) => {
      const sa = subById.get(a.subBrandId), sb = subById.get(b.subBrandId);
      const ba = brandById.get(sa && sa.brandId), bb = brandById.get(sb && sb.brandId);
      return ((ba && ba.sortOrder) || 0) - ((bb && bb.sortOrder) || 0) || ((sa && sa.sortOrder) || 0) - ((sb && sb.sortOrder) || 0);
    };
    const products = snap.products.map((p, i) => ({ p, i })).sort((x, y) => order(x.p, y.p) || x.i - y.i).map(x => x.p);

    const header = [...RESERVED, ...attrKeys];
    const rows = products.map(p => {
      const sub = subById.get(p.subBrandId);
      const brand = sub && brandById.get(sub.brandId);
      const cust = currentRow(p.prices, 'customer');
      const part = currentRow(p.prices, 'partner');
      const val = {
        brand: brand ? brand.name : '', sub_brand: sub ? sub.name : '', category: p.category, sku: p.sku, name: p.name,
        spec: p.spec, unit: p.unit, customer_price: cust ? cust.amount : '', effective_from: cust ? cust.effectiveFrom : '',
        partner_discount_pct: p.partnerDiscountPct, partner_price: part ? part.amount : '', mrp: p.mrp,
        image_url: p.imageUrl, tags: (p.tags || []).join(';'), note: p.note, active: p.active === false ? 'no' : '',
      };
      return header.map(h => (h in val ? val[h] : (p.attributes || {})[h]) ?? '');
    });
    return stringifyCsv([header, ...rows]);
  }

  // ---------- import ----------
  async function importCsv(text, { dryRun = false } = {}) {
    const table = parseCsv(String(text || ''));
    while (table.length && table[table.length - 1].every(c => !c.trim())) table.pop();
    if (table.length < 2) return { ok: false, errors: ['The sheet has no rows under the header.'] };
    if (table.length - 1 > MAX_ROWS) return { ok: false, errors: [`At most ${MAX_ROWS} rows per sheet.`] };

    const rawHeader = table[0].map(h => h.trim());
    const header = rawHeader.map(h => h.toLowerCase().replace(/[\s-]+/g, '_'));
    const missing = REQUIRED.filter(c => !header.includes(c));
    if (missing.length) {
      return { ok: false, errors: [`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Found: ${rawHeader.join(', ')}`] };
    }
    const has = c => header.includes(c);
    const attrCols = header.map((h, i) => (h && !RESERVED.includes(h) ? i : -1)).filter(i => i >= 0);

    const snap = await repo.getSnapshot();
    const brands = new Map(snap.brands.map(b => [b.id, clone(b)]));
    const subs = new Map(snap.subBrands.map(s => [s.id, clone(s)]));
    const existing = new Map(snap.products.map(p => [p.id, p]));
    const touched = new Map(); // id -> new product
    const newBrands = [], newSubs = [];
    const errors = [];
    let priceChanges = 0;
    const today = todayIso();

    table.slice(1).forEach((r, i) => {
      const line = i + 2;
      if (r.every(c => !c.trim())) return;
      const get = c => (header.indexOf(c) >= 0 ? (r[header.indexOf(c)] || '').trim() : '');
      const label = get('sku') || get('name') || `row ${line}`;
      const fail = msg => errors.push(`Line ${line} (${label}): ${msg}`);

      const brandName = get('brand'), subName = get('sub_brand'), name = get('name');
      if (!brandName || !subName || !name) return fail('brand, sub_brand and name are required');

      const customer = toNumber(get('customer_price'));
      if (customer == null || Number.isNaN(customer) || customer <= 0) return fail('customer_price must be a number above 0');
      const effRaw = get('effective_from');
      const effectiveFrom = effRaw ? toIsoDate(effRaw) : today;
      if (!effectiveFrom) return fail('effective_from must be a date like 2026-06-11 or 11/06/2026');

      let discount;
      if (has('partner_discount_pct')) {
        const raw = get('partner_discount_pct').replace(/%$/, '');
        discount = raw === '' ? null : toNumber(raw);
        if (discount !== null && (Number.isNaN(discount) || discount < 0 || discount > 100)) return fail('partner_discount_pct must be between 0 and 100');
      }
      let partnerFixed;
      if (has('partner_price')) {
        partnerFixed = get('partner_price') === '' ? null : toNumber(get('partner_price'));
        if (partnerFixed !== null && (Number.isNaN(partnerFixed) || partnerFixed <= 0)) return fail('partner_price must be a number above 0');
      }
      let mrp;
      if (has('mrp')) {
        mrp = toNumber(get('mrp'));
        if (Number.isNaN(mrp)) return fail('mrp must be a number');
      }

      // brand + product line (created if new)
      const brandId = slug(brandName);
      if (!brandId) return fail('brand name needs letters or digits');
      if (!brands.has(brandId)) {
        const b = { id: brandId, name: brandName, logoUrl: null, sortOrder: brands.size, active: true };
        brands.set(brandId, b); newBrands.push(b);
      }
      const subBrandId = `${brandId}--${slug(subName)}`;
      if (!subs.has(subBrandId)) {
        const s = { id: subBrandId, brandId, name: subName, sortOrder: subs.size, active: true };
        subs.set(subBrandId, s); newSubs.push(s);
      }

      const sku = get('sku') || `${brandId}-${slug(subName)}-${slug(name)}`.toUpperCase();
      const id = slug(sku);
      if (touched.has(id)) return fail(`sku "${sku}" appears more than once in this sheet`);

      const before = existing.get(id);
      const p = before ? clone(before) : {
        id, sku, subBrandId, category: null, name, spec: null, unit: null, mrp: null, imageUrl: null, note: null,
        tags: [], attributes: {}, partnerDiscountPct: null, active: true, prices: [],
      };
      p.sku = sku;
      p.subBrandId = subBrandId;
      p.name = name;
      if (has('category')) p.category = get('category') || null;
      if (has('spec')) p.spec = get('spec') || null;
      if (has('unit')) p.unit = get('unit') || null;
      if (has('image_url')) p.imageUrl = get('image_url') || null;
      if (has('note')) p.note = get('note') || null;
      if (has('tags')) p.tags = get('tags').split(';').map(t => t.trim()).filter(Boolean);
      if (has('active')) p.active = !/^(no|false|0|n|hidden)$/i.test(get('active'));
      if (mrp !== undefined) p.mrp = mrp;
      if (discount !== undefined) p.partnerDiscountPct = discount;
      p.attributes = { ...(p.attributes || {}) };
      for (const c of attrCols) {
        const v = (r[c] || '').trim();
        if (v) p.attributes[rawHeader[c]] = v; else delete p.attributes[rawHeader[c]];
      }

      const oldCustomer = currentRow(p.prices, 'customer', effectiveFrom);
      mergePrice(p.prices, 'customer', customer, effectiveFrom);
      if (partnerFixed !== undefined) {
        if (partnerFixed === null) p.prices = p.prices.filter(x => x.tier !== 'partner');
        else mergePrice(p.prices, 'partner', partnerFixed, effectiveFrom);
      }
      if (before && (!oldCustomer || oldCustomer.amount !== customer)) priceChanges++;

      touched.set(id, {
        p, isNew: !before, changed: !before || JSON.stringify(before) !== JSON.stringify(p),
        from: before && oldCustomer ? oldCustomer.amount : null, to: customer, date: effectiveFrom,
      });
    });

    const changed = [...touched.values()].filter(t => t.changed);
    const rank = t => (!t.isNew && t.from !== t.to ? 0 : t.isNew ? 1 : 2);
    const summary = {
      rows: touched.size,
      added: changed.filter(t => t.isNew).length,
      updated: changed.filter(t => !t.isNew).length,
      unchanged: touched.size - changed.length,
      priceChanges,
      newBrands: newBrands.map(b => b.name),
      newLines: newSubs.map(s => `${brands.get(s.brandId).name} · ${s.name}`),
      // Price changes first, then new products, then other edits.
      examples: changed.slice().sort((x, y) => rank(x) - rank(y)).slice(0, 8)
        .map(t => ({ name: t.p.name, sku: t.p.sku, isNew: t.isNew, from: t.from, to: t.to, effectiveFrom: t.date })),
    };
    if (errors.length) return { ok: false, errors: errors.slice(0, 50), errorCount: errors.length, summary };
    if (dryRun || !changed.length && !newBrands.length && !newSubs.length) return { ok: true, dryRun, saved: false, summary };

    await repo.upsert({ brands: newBrands, subBrands: newSubs, products: changed.map(t => t.p) });
    return { ok: true, saved: true, summary };
  }

  return { exportCsv, importCsv };
}

export { createSheetService };
