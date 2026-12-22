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
    if (data[i * 4] < 160) bytes[8 + (i >> 3)] |= 128 >> (i & 7);
  }
  return bytes;
}

// Font A is 12 dots wide. Leave one column spare to avoid auto-feed
// on printers that wrap immediately after the last character.
export function receiptText(rows, dots) {
  const columns = dots / 12 - 1;
  const output = [];
  for (const { text, align } of rows) {
    if (text == null) {
      output.push('-'.repeat(columns));
      continue;
    }
    let line = text.replace(/₹/g, 'Rs.').replace(/×/g, 'x').replace(/·/g, '|')
      .replace(/[–—]/g, '-').replace(/°/g, ' deg ').replace(/\s+/g, ' ').trim();
    // Never pass through control bytes or guess a printer's character set.
    if (/[^ -~]/.test(line)) return null;
    while (line) {
      let end = columns;
      if (line.length > columns) {
        const space = line.lastIndexOf(' ', columns);
        if (space > 0) end = space;
      }
      const part = line.slice(0, end);
      const gap = columns - part.length;
      const pad = align === 'right' ? gap : align === 'center' ? Math.floor(gap / 2) : 0;
      output.push(' '.repeat(pad) + part);
      line = line.slice(end).trimStart();
    }
  }
  return output.join('\n') + '\n';
}

export async function printReceipt({ text, images }, progress) {
  if (busy || !printerName()) throw new Error('Check the printer connection.');
  busy = true;
  const { port } = connection;
  let canvas;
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
      // Initialize, print native text and feed the paper in one stream.
      await send(new TextEncoder().encode('\x1b@' + text + '\n\n\n'), progress);
      return;
    }
    canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await Promise.all(images.map(img => img.decode()));
    const total = images.reduce((sum, img) => sum + img.naturalHeight, 0);
    let sent = 0;
    await send(Uint8Array.of(27, 64));
    for (const img of images) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
      for (let y = 0; y < canvas.height; y += 32) {
        const height = Math.min(32, canvas.height - y);
        await send(raster(ctx.getImageData(0, y, canvas.width, height)));
        sent += height;
        progress(Math.floor(100 * sent / total));
      }
    }
    await send(Uint8Array.of(10, 10, 10));
  } finally {
    if (canvas) canvas.height = 0;
    busy = false;
  }
}
