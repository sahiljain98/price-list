#!/usr/bin/env node
'use strict';

// Quick check that the repository + service layer work against data/catalog.json.
//   npm test
import path from 'node:path';
import assert from 'node:assert';
import { JsonProductRepository } from '../server/repositories/JsonProductRepository.js';
import { createCatalogService } from '../server/services/catalogService.js';
import { createSheetService } from '../server/services/sheetService.js';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

(async () => {
  const repo = new JsonProductRepository(path.join(__dirname, '..', 'data', 'catalog.json'));
  const service = createCatalogService(repo);

  const catalog = await service.getCatalog();
  assert(catalog.brands.length > 0, 'has brands');
  assert(catalog.products.length > 0, 'has products');

  for (const p of catalog.products) {
    assert(typeof p.price.customer === 'number', `${p.sku}: customer price`);
    assert(p.price.partner === null || typeof p.price.partner === 'number', `${p.sku}: partner price`);
    assert(catalog.subBrands.some(s => s.id === p.subBrandId), `${p.sku}: sub-brand exists`);
    if (p.partnerSource === 'discount') {
      const expected = Math.round(p.price.customer * (1 - p.partnerDiscountPct / 100) * 100) / 100;
      assert.strictEqual(p.price.partner, expected, `${p.sku}: discount maths`);
    }
  }

  // Discount maths on a stub repository: 600 at 12.5% off -> 525
  const stub = createCatalogService({
    getMeta: async () => ({}), listBrands: async () => [], listSubBrands: async () => [],
    listProducts: async () => ({ items: [], total: 0 }),
    getProductById: async () => ({ id: 'x', partnerDiscountPct: 12.5, prices: [{ tier: 'customer', amount: 600, effectiveFrom: '2026-01-01' }] }),
  });
  assert.strictEqual((await stub.getProduct('x')).price.partner, 525, 'discount applied');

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

  const priced = catalog.products.filter(p => p.price.partner != null).length;
  console.log(`OK: ${catalog.brands.length} brands, ${catalog.subBrands.length} sub-brands, ${catalog.products.length} products, ${priced} with partner price`);
})().catch(err => { console.error('FAIL:', err.message); process.exit(1); });
