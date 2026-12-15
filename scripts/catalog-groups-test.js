import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogTree } from '../public/js/catalogGroups.js';

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url)));
const byId = rows => new Map(rows.map(row => [row.id, row]));
const lines = byId(catalog.subBrands);
const brands = byId(catalog.brands);
const tree = (products, all = false, ranked = false) => catalogTree(products, lines, brands, all, ranked);
const leaves = node => node.children.length ? node.children.flatMap(leaves) : node.items.map(p => p.id);
const products = catalog.products;
for (const all of [true, false]) {
  for (const rows of [products, products.filter(p => /mcb/i.test(p.name)), products.slice(0, 1)]) {
    assert.deepEqual(leaves(tree(rows, all, rows !== products)).sort(), rows.map(p => p.id).sort());
  }
}

const root = tree(products);
function group(...ids) {
  return ids.reduce((parent, id) => {
    const child = parent.children.find(c => c.id === id);
    assert.ok(child, 'Missing group ' + id);
    return child;
  }, root);
}
const accessories = group('nishad--platinum-modular', 'accessories');
assert.deepEqual(accessories.children.map(c => c.name).sort(), ['General', 'Modular', 'PC PM Range']);
assert.ok(group('halonix--switchgear', 'MCB SÛRE', 'SPN').items.every(p => p.name.endsWith('SPN')));
assert.ok(group('nishad--distribution-boards', 'MCB box').items.every(p => /MCB/.test(p.name)));
assert.ok(group('halonix--lighting', 'Panels').children.length > 1);
assert.ok(group('hi-tech--cable-nail-clips', 'Double nail', '40 mm').items.length);
console.log('Catalog grouping checks passed for ' + products.length + ' products');
