import assert from 'node:assert/strict';
import { raster, receiptText } from '../public/js/thermal.js';

// Two rows, one black pixel at each edge and a white row.
const data = new Uint8Array(8 * 2 * 4).fill(255);
data.set([0, 0, 0, 255], 0);
data.set([195, 0, 10, 255], 7 * 4);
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

test('receipt wraps names and emphasizes quantity and unit price within paper width', () => {
  for (const width of [384, 576]) {
    const cols = width / 12 - 1;
    const item = { name: 'A'.repeat(cols + 4), qty: 3, price: '₹377.18' };
    const summary = { contact: [], issued: '22 Dec 2026', customer: 'Test', total: '₹1,131.54', note: 'Unpriced items excluded' };
    const text = receiptText([item, { name: 'Panel', qty: 100000, price: 'On request' }], width, summary);
    const printed = text.replace(/\x1b[EaM][\x00\x01]|\x1d![\x00\x01]/g, '').trimEnd().split('\n');
    assert.equal(printed[1], 'Quotation for');
    assert.ok(text.includes('\x1ba\x01\x1bM\x01Quotation for\x1bM\x00\n\x1ba\x00'));
    assert.match(text, /\nItems +Unit price\n/);
    const lines = printed.filter(Boolean);
    assert.doesNotMatch(text, /RSE|22 Dec 2026/);
    assert.equal(lines[1], ' '.repeat(Math.floor((cols - 4) / 2)) + 'Test');
    assert.equal(lines[2], 'Items' + 'Unit price'.padStart(cols - 5));
    assert.equal(receiptText([item], width, { ...summary, customer: 'ग्राहक' }), null);
    assert.ok(receiptText([item], width, { ...summary, customer: '' }).includes('Quotation\x1bM'));
    assert.doesNotMatch(text, /Items \d|Total qty/);
    assert.equal(lines.at(-4), 'Total' + 'Rs.1,131.54'.padStart(cols - 5));
    assert.equal(lines.at(-3), '='.repeat(cols));
    assert.equal(lines.at(-2), summary.note);
    assert.equal(lines.at(-1).trim(), 'Thank you for your visit!');
    const rule = '-'.repeat(cols);
    assert.equal(lines[3], rule);
    assert.equal(lines[4] + lines[5].trimStart(), '1. ' + item.name);
    assert.equal(lines[6], 'Qty 3' + 'Rs.377.18'.padStart(cols - 5));
    assert.equal(lines[7], 'New qty ............');
    assert.equal(lines[8], rule);
    assert.equal(lines[9], '2. Panel');
    assert.equal(lines.at(-5), rule);
    assert.equal(lines.filter(line => line === rule).length, 3);
    const detail = receiptText([{ ...item, amount: '₹950.00', savings: { mrp: '₹400', discount: '₹68.46' } }],
      width, { ...summary, contact: ['Test shop'], mobile: '12345', terms: 'Sample terms', handwrite: true, reference: 'Quote #123', time: '12:05:00' });
    assert.doesNotMatch(detail, /Quote #|Order ID|12:05:00|Delivery date|Payment|UPI|Amount|950\.00/i);
    assert.ok(detail.includes('Test shop') && detail.includes('Tel 12345'));
    assert.ok(detail.includes('Save Rs.68.46') && detail.includes('Sample terms'));
    assert.equal(receiptText([item], width, { ...summary, terms: 'test\x1b@' }), null);
    assert.ok(!text.includes('New price'));
    assert.equal(lines.filter(line => line.startsWith('New qty ')).length, 2);
    assert.ok(lines.every(line => line.length <= cols));
    assert.ok(text.includes('Qty \x1bE\x01\x1d!\x013'));
    assert.ok(text.includes('\x1bE\x01\x1d!\x01Rs.377.18'));
    assert.ok(text.includes('\x1bE\x01\x1d!\x01Rs.1,131.54'));
    const name = 'Nishad 16 amp 5 pin skt full back pvc shutter hard bakalite';
    const wrapped = receiptText([{ ...item, name }], width, summary).split('\n');
    assert.equal(wrapped.slice(6, wrapped.findIndex(row => row.startsWith('Qty '))).map(row => row.trim()).join(' '), '1. ' + name);
    assert.ok(text.includes('On request'));
    assert.equal(receiptText([{ ...item, name: 'ग्राहक' }], width, summary), null);
    assert.equal(receiptText([{ ...item, name: 'name\x1b@' }], width, summary), null);
  }
});
