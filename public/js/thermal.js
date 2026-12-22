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

export async function connectPrinter() {
  if (busy) throw new Error('A print job is in progress.');
  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [...new Set(ports.map(([service]) => service))],
  });
  const server = await device.gatt.connect();
  for (const [service, id] of ports) {
    try {
      const profile = await server.getPrimaryService(service);
      const port = await profile.getCharacteristic(id);
      if (!port.properties.write && !port.properties.writeWithoutResponse) continue;
      connection = { device, port };
      return device;
    } catch (err) {
      if (!server.connected) throw err;
    }
  }
  server.disconnect();
  throw new Error('No supported BLE printing port found. Check that you selected the EC-58.');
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

export async function printReceipt(images, progress) {
  if (busy || !printerName()) throw new Error('Check the printer connection.');
  busy = true;
  const { port } = connection;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const send = async bytes => {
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
    }
  };
  try {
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
    canvas.height = 0;
    busy = false;
  }
}
