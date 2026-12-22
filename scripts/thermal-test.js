import assert from 'node:assert/strict';
import { raster, receiptText } from '../public/js/thermal.js';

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

// Simulate a browser that returns a picker result after the timeout.
import { connectPrinter, disconnectPrinter, printerName } from '../public/js/thermal.js';
import { test } from 'node:test';

test('a stalled picker cannot connect late or block the next attempt', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let finish, attempts = 0;
  const gatt = {
    connected: false,
    async connect() { attempts++; this.connected = true; return this; },
    disconnect() { this.connected = false; },
    async getPrimaryService(service) {
      assert.equal(service, '000018f0-0000-1000-8000-00805f9b34fb');
      return { async getCharacteristic() { return { properties: { write: true } }; } };
    },
  };
  const device = { name: 'EC58B', gatt };
  const bluetooth = {
    requestDevice(options) {
      assert.ok(options.optionalServices.every(id => id.length === 36));
      return new Promise(resolve => { finish = resolve; });
    },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth } });
  t.after(() => {
    disconnectPrinter();
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const stalled = connectPrinter();
  t.mock.timers.tick(30000);
  await assert.rejects(stalled, /No printer selected/);
  finish(device);
  bluetooth.requestDevice = async () => { throw new DOMException('blocked', 'NotAllowedError'); };
  await assert.rejects(connectPrinter(), { name: 'NotAllowedError' });
  assert.equal(attempts, 0);
  bluetooth.requestDevice = async () => device;
  await connectPrinter();
  assert.equal(attempts, 1);
  assert.equal(printerName(), 'EC58B');
});

test('native receipt keeps prices, wraps long codes and rejects unsupported text', () => {
  for (const width of [384, 576]) {
    const cols = width / 12 - 1;
    const code = 'A'.repeat(cols + 4);
    const text = receiptText([
      { text: code },
      { text: null },
      { text: '3 × ₹377.18 = ₹1,131.54', align: 'right' },
    ], width);
    const lines = text.trimEnd().split('\n');
    assert.equal(lines[0] + lines[1], code);
    assert.equal(lines[2], '-'.repeat(cols));
    assert.equal(lines[3], '3 x Rs.377.18 = Rs.1,131.54'.padStart(cols));
    assert.equal(receiptText([{ text: 'ग्राहक' }], width), null);
    assert.equal(receiptText([{ text: 'name\x1b@' }], width), null);
  }
});
