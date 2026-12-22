// Common BLE serial profiles used by ESC/POS printers. Only write to known ports.
const ports = [
  [0x18f0, 0x2af1],
  [0xff00, 0xff02],
  [0xff00, 0xff01],
  [0xffe0, 0xffe1],
  ['e7810a71-73ae-499d-8c15-faa9aef0c3f2', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'],
  ['49535343-fe7d-4ae5-8fa9-9fafd205e455', '49535343-8841-43f4-a8d4-ecbe34729bb3'],
];
let connection;
let busy = false;

export function printerName() {
  return connection?.device.gatt.connected ? connection.device.name || 'Bluetooth printer' : '';
}

export function disconnectPrinter() {
  if (busy) return;
  connection?.device.gatt.disconnect();
  connection = null;
}

// Use one UUID format across the native browser bridge and GATT discovery.
const uuid = id => typeof id === 'number'
  ? '0000' + id.toString(16).padStart(4, '0') + '-0000-1000-8000-00805f9b34fb'
  : id;

async function withTimeout(promise, ms, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function findPort(server) {
  for (const [service, id] of ports) {
    try {
      const profile = await server.getPrimaryService(uuid(service));
      const port = await profile.getCharacteristic(uuid(id));
      if (port.properties.write || port.properties.writeWithoutResponse) return port;
    } catch (err) {
      if (!server.connected || err?.name === 'SecurityError') throw err;
    }
  }
  throw new Error('No supported BLE printing port found. Check that you selected the EC58B.');
}

export async function connectPrinter(progress = () => {}) {
  if (busy) throw new Error('A print job is in progress.');
  // Keep requestDevice synchronous with the tap. A late picker result must
  // never start a connection after the user has already been offered a retry.
  const device = await withTimeout(navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [...new Set(ports.map(([service]) => uuid(service)))],
  }), 30000, 'No printer selected in 30 seconds. Check Bluetooth access for your browser in iPhone Settings → Privacy & Security → Bluetooth, then retry.');
  if (!device?.gatt) throw new Error('No Bluetooth printer selected. Try again.');
  const name = device.name || 'printer';
  progress('Connecting to ' + name + '…');
  try {
    const server = await withTimeout(device.gatt.connect(), 15000,
      'Connection timed out. Disconnect the printer from Thermer and try again.');
    progress('Checking printing support on ' + name + '…');
    const port = await withTimeout(findPort(server), 12000,
      'Printer did not respond during setup. Restart the printer and retry.');
    connection = { device, port };
    return device;
  } catch (err) {
    device.gatt.disconnect();
    throw err;
  }
}

// ESC/POS GS v 0, with the leftmost pixel in the high bit of each byte.
export function raster({ width, height, data }) {
  const stride = width / 8;
  const bytes = new Uint8Array(8 + stride * height);
  bytes.set([29, 118, 48, 0, stride & 255, stride >> 8, height & 255, height >> 8]);
  for (let i = 0; i < width * height; i++) {
    // Use luminance so red artwork prints as black on a one-color printer.
    const j = i * 4;
    if (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114 < 160000) bytes[8 + (i >> 3)] |= 128 >> (i & 7);
  }
  return bytes;
}

export const receiptHeading = customer => customer ? 'Quotation for' : 'Quotation';

// Font A is 12 dots wide. Leave one column spare to avoid auto-feed
// on printers that wrap immediately after the last character.
export function receiptText(rows, dots, summary) {
  const { customer, total, note, contact, mobile, terms } = summary;
  const columns = dots / 12 - 1;
  const output = [];
  const emphasis = value => '\x1bE\x01\x1d!\x01' + value + '\x1d!\x00\x1bE\x00';
  // Calculate spacing before adding non-printing ESC/POS commands.
  const pair = (left, right, formatLeft = left, formatRight = right) => {
    const gap = columns - left.length - right.length;
    const separator = gap >= 2 ? ' '.repeat(gap) : '\n' + ' '.repeat(columns - right.length);
    return formatLeft + separator + formatRight;
  };
  function wrap(value, center = false, prefix = '') {
    const available = columns - prefix.length;
    let line = value.replace(/×/g, 'x').replace(/·/g, '|').replace(/[–—]/g, '-')
      .replace(/°/g, ' deg ').replace(/\s+/g, ' ').trim();
    if (/[^ -~]/.test(line)) return false;
    while (line) {
      const space = line.length > available ? line.lastIndexOf(' ', available) : -1;
      const end = space > 0 ? space : available;
      const part = line.slice(0, end);
      output.push((center ? ' '.repeat(Math.floor((columns - part.length) / 2)) : prefix) + part);
      prefix = ' '.repeat(prefix.length);
      line = line.slice(end).trimStart();
    }
    return true;
  }
  if (contact.length) output.push('');
  for (const value of contact) if (!wrap(value, true)) return null;
  // Center the small Font B heading, then restore Font A and left alignment.
  output.push('', '\x1ba\x01\x1bM\x01' + receiptHeading(customer) + '\x1bM\x00');
  const customerStart = output.length;
  if (!wrap(customer, true)) return null;
  for (let i = customerStart; i < output.length; i++) output[i] = emphasis(output[i]);
  if (mobile && !wrap('Tel ' + mobile, true)) return null;
  const separator = '-'.repeat(columns);
  output.push('', pair('Items', 'Unit price'), separator);
  output[customerStart] = '\x1ba\x00' + output[customerStart];
  const quantityCorrection = 'New qty ' + '.'.repeat(12);
  const currency = value => value.replace(/₹/g, 'Rs.').replace(/\s+/g, ' ');
  for (const [index, { name, qty, price, savings }] of rows.entries()) {
    const left = 'Qty ' + qty;
    const right = currency(price);
    if (/[^ -~]/.test(left + right) || right.length > columns) return null;
    if (!wrap(name, false, (index + 1) + '. ')) return null;
    output.push(pair(left, right, 'Qty ' + emphasis(qty), emphasis(right)));
    if (savings) {
      const mrp = 'MRP ' + currency(savings.mrp);
      const saving = 'Save ' + currency(savings.discount);
      if (/[^ -~]/.test(mrp + saving) || Math.max(mrp.length, saving.length) > columns) return null;
      output.push(pair(mrp, saving));
    }
    output.push(quantityCorrection, separator);
  }
  const amount = currency(total);
  if (/[^ -~]/.test(amount) || amount.length > columns) return null;
  output.push(pair('Total', amount, emphasis('Total'), emphasis(amount)));
  output.push('='.repeat(columns));
  if (note && !wrap(note)) return null;
  if (terms) {
    output.push('\x1bE\x01Terms & conditions\x1bE\x00');
    if (!wrap(terms)) return null;
  }
  wrap('Thank you for your visit!', true);
  return output.join('\n') + '\n';
}

export async function printReceipt({ text, pages, header }, progress) {
  if (busy || !printerName()) throw new Error('Check the printer connection.');
  busy = true;
  const { port } = connection;
  const send = async (bytes, report) => {
    for (let i = 0; i < bytes.length; i += 20) {
      const chunk = bytes.slice(i, i + 20);
      if (port.properties.write && port.writeValueWithResponse) {
        await port.writeValueWithResponse(chunk);
      } else {
        if (port.properties.writeWithoutResponse && port.writeValueWithoutResponse) {
          await port.writeValueWithoutResponse(chunk);
        } else await port.writeValue(chunk);
        await new Promise(resolve => setTimeout(resolve, 15));
      }
      report?.(Math.floor(100 * (i + chunk.length) / bytes.length));
    }
  };
  try {
    if (text) {
      // Only the logo and date need graphics. Keep the rest in native text.
      const body = new TextEncoder().encode(text + '\n\n\n');
      const graphic = raster(header);
      const bytes = new Uint8Array(3 + graphic.length + body.length);
      bytes.set([27, 64, 10]);
      bytes.set(graphic, 3);
      bytes.set(body, 3 + graphic.length);
      await send(bytes, progress);
      return;
    }
    const total = pages.reduce((sum, page) => sum + page.height, 0);
    let sent = 0;
    await send(Uint8Array.of(27, 64));
    for (const canvas of pages) {
      const ctx = canvas.getContext('2d');
      for (let y = 0; y < canvas.height; y += 32) {
        const height = Math.min(32, canvas.height - y);
        await send(raster(ctx.getImageData(0, y, canvas.width, height)));
        sent += height;
        progress(Math.floor(100 * sent / total));
      }
    }
    await send(Uint8Array.of(10, 10, 10));
  } finally {
    busy = false;
  }
}
