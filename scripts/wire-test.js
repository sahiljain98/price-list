import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wireRows } from '../public/js/wires.js';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url)));
const rows = wireRows(catalog);
const byId = id => rows.find(row => row.p.id === id);
assert.equal(byId('nsh-ni-012126').size, 16);
assert.equal(byId('nsh-msw-0015').metres, 90);
assert.equal(byId('mrz-frpvc-0015').metres, 90);
assert.equal(byId('ind-frlsh-0015').metres, 90);
assert.equal(byId('nsh-al2c-0060').metres, 91.44);
assert.deepEqual(rows.filter(r => r.brandId === 'indrason' && r.family === 'cable' && r.size === 6)
  .map(r => r.variant).sort(), ['variant A', 'variant B']);
assert(!rows.some(r => r.p.subBrandId.includes('nail-clips')));

// Exercise additional brands in memory only.
const ids = Array.from({ length: 9 }, (_, i) => 'sample-' + i);
const samples = wireRows({
  subBrands: ids.map(id => ({ id, brandId: id, name: 'FR PVC Wire' })),
  products: ids.map(id => ({ subBrandId: id, name: '1.5 mm² wire', unit: '90 m coil' })),
});
assert.equal(new Set(samples.map(r => r.brandId)).size, 9);
assert(samples.every(r => r.size === 1.5 && r.metres === 90));
console.log('Wire size, length, variant and nine-brand checks passed');
