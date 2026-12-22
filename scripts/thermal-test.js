import assert from 'node:assert/strict';
import { raster } from '../public/js/thermal.js';

// Two rows, one black pixel at each edge and a white row.
const data = new Uint8Array(8 * 2 * 4).fill(255);
data[0] = data[7 * 4] = 0;
assert.deepEqual([...raster({ width: 8, height: 2, data })],
  [29, 118, 48, 0, 1, 0, 2, 0, 129, 0]);
for (const width of [384, 576]) {
  const strip = raster({ width, height: 32, data: new Uint8Array(width * 32 * 4) });
  assert.equal(strip[4], width / 8);
  assert.equal(strip.length, 8 + width / 8 * 32);
  assert.ok(strip.subarray(8).every(byte => byte === 255));
}
