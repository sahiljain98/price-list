#!/usr/bin/env node
'use strict';

// Quick check that the repository + service layer work against data/catalog.json.
//   npm test
import path from 'node:path';
import assert from 'node:assert';
import { JsonProductRepository } from '../server/repositories/JsonProductRepository.js';
import { createCatalogService, resolvePrices } from '../server/services/catalogService.js';
import { createSheetService } from '../server/services/sheetService.js';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

(async () => {
  const repo = new JsonProductRepository(path.join(__dirname, '..', 'data', 'catalog.json'));
  const service = createCatalogService(repo);

  const catalog = await service.getCatalog();
  assert(catalog.brands.length > 0, 'has brands');
  assert(catalog.products.length > 0, 'has products');

  const r2 = n => Math.round(n * 100) / 100;
  const subById = new Map(catalog.subBrands.map(s => [s.id, s]));
  const SENSITIVE = /landing|dlp|margin/i;
  for (const p of catalog.products) {
    assert(typeof p.price.customer === 'number', `${p.sku}: customer price`);
    assert(subById.has(p.subBrandId), `${p.sku}: sub-brand exists`);
    for (const t of ['retailer', 'distributor', 'premium']) {
      assert.strictEqual(p.price[t], p.fixedRates[t] ?? r2(p.price.customer * (1 - p.discounts[t] / 100)), `${p.sku}: ${t} maths`);
    }
    assert(!('partner' in p.price), `${p.sku}: no partner price any more`);
    for (const k of Object.keys(p.attributes || {})) assert(!SENSITIVE.test(k), `${p.sku}: "${k}" should not be in the catalog`);
    for (const k of Object.keys(p)) assert(!SENSITIVE.test(k), `${p.sku}: cost field "${k}" must not be in the public catalog`);
  }
  assert.deepStrictEqual(catalog.meta.tierDiscounts, { retailer: 5, distributor: 10, premium: 12 }, 'default discounts');
  assert.deepStrictEqual(catalog.tiers.map(t => t.id), ['customer', 'retailer', 'distributor', 'premium'], 'tiers');

  // Discount maths on a stub repository: a line's own value wins, the default fills the rest.
  // 600 -> retailer 12.5% off = 525, distributor default 10% = 540, premium default 12% = 528
  const stub = createCatalogService({
    getMeta: async () => ({ tierDiscounts: { retailer: 5, distributor: 10, premium: 12 } }),
    listAllSubBrands: async () => [{ id: 'line', tierDiscounts: { retailer: 12.5, distributor: null } }],
    getProductById: async () => ({ id: 'x', subBrandId: 'line', prices: [{ tier: 'customer', amount: 600, effectiveFrom: '2026-01-01' }] }),
  });
  const x = await stub.getProduct('x');
  assert.deepStrictEqual(x.price, { customer: 600, retailer: 525, distributor: 540, premium: 528 }, 'line discounts applied');

  // Supplier prices can differ from the line discounts, including through rounding.
  const fixed = { retailer: 847, distributor: 770, premium: 770 };
  const dated = { prices: [
    { tier: 'customer', amount: 924, effectiveFrom: '2026-12-15', fixedRates: fixed },
    { tier: 'customer', amount: 1000, effectiveFrom: '2027-01-01' },
  ] };
  const sheet = resolvePrices(dated, undefined, '2026-12-15');
  assert.deepStrictEqual(sheet.price, { customer: 924, ...fixed });
  const later = resolvePrices(dated, undefined, '2027-01-01');
  assert.deepStrictEqual(later.previousPrice, sheet.price);
  assert.strictEqual(later.price.retailer, 950);

  const first = catalog.products[0];
  const found = await service.listProducts({ q: first.sku });
  assert(found.items.some(p => p.id === first.id), 'search by SKU');

  const byBrand = await service.listProducts({ brandId: catalog.brands[0].id });
  assert(byBrand.total > 0, 'brand filter');

  // Spreadsheet round trip: exporting and re-importing must change nothing.
  const sheets = createSheetService(repo);
  const rt = await sheets.importCsv(await sheets.exportCsv(), { dryRun: true });
  assert(rt.ok, `round trip import failed: ${(rt.errors || []).join('; ')}`);
  assert.strictEqual(rt.summary.added + rt.summary.updated, 0, 'export -> import round trip changed products');

  const own = catalog.subBrands.filter(s => Object.keys(s.tierDiscounts || {}).length).length;
  const d = catalog.meta.tierDiscounts;
  console.log(`OK: ${catalog.brands.length} brands, ${catalog.subBrands.length} sub-brands, ${catalog.products.length} products; `
    + `discounts retailer ${d.retailer}%, distributor ${d.distributor}%, premium ${d.premium}% (${own} line${own === 1 ? '' : 's'} with their own)`);
})().catch(err => { console.error('FAIL:', err.message); process.exit(1); });
