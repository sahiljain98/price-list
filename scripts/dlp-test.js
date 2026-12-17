import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server/app.js';
import { createRepositories } from '../server/repositories/index.js';
import config from '../server/config.js';

const repos = createRepositories({ ...config, dataSource: 'json' });
const app = createApp({ repos, config: { adminPin: '' } });
const request = (path, pin, ip = 'test') => app.handle({
  method: pin === undefined ? 'GET' : 'POST', url: new URL(path, 'http://localhost'),
  headers: { 'content-type': 'application/json' }, ip, body: JSON.stringify({ pin }),
});
const catalog = await request('/api/catalog');
assert.equal(catalog.status, 200);
assert(!JSON.parse(catalog.body).products.some(p => 'dlp' in p));
const pinFile = new URL('../.dlp-pin.txt', import.meta.url);
let pin;
try { pin = readFileSync(pinFile, 'utf8').trim(); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const wrongPin = pin ? String((Number(pin[0]) + 1) % 10) + pin.slice(1) : 'invalid';
for (let n = 0; n < 6; n++) {
  const res = await request('/api/dlp', wrongPin);
  assert.equal(res.status, n === 5 ? 429 : 401);
  assert(!('costs' in JSON.parse(res.body)));
}
assert.equal((await request('/api/dlp')).status, 404);
assert.equal((await request('/api/dlp', {}, 'invalid')).status, 401);
if (pin) {
  const result = await request('/api/dlp', pin, 'local');
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  const data = JSON.parse(result.body);
  assert.deepEqual(Object.keys(data), ['costs']);
  const privateRows = await repos.products.listAllProducts();
  assert.deepEqual(data.costs, Object.fromEntries(privateRows.filter(p => typeof p.dlp === 'number').map(p => [p.id, p.dlp])));
  assert.equal((await request('/api/login', pin)).status, 503);
  console.log('Verified read-only access to ' + Object.keys(data.costs).length + ' costs without ADMIN_PIN');
}
console.log('Public catalog, wrong PIN and throttling checks passed');
