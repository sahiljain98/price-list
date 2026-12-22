import { connectPrinter, disconnectPrinter, printerName, printReceipt, receiptText } from './thermal.js';
import { money } from './format.js';
import { receiptPdf } from './receiptPdf.js';

// Keep an item together across page breaks and use the full width for names.
function receiptPages(items, width) {
  const pages = [];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 4096;
  const ctx = canvas.getContext('2d');
  const space = width - 24;
  let y = 0;
  function start() {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, canvas.height);
    ctx.fillStyle = '#000';
    y = 16;
  }
  function finish() {
    const page = document.createElement('canvas');
    page.width = width;
    page.height = y + 16;
    page.getContext('2d').drawImage(canvas, 0, 0);
    pages.push(page);
  }
  start();
  for (const { name, qty, price } of items) {
    ctx.font = '500 23px sans-serif';
    const lines = [];
    let line = '';
    for (const word of name.trim().split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width > space) {
        lines.push(line);
        line = '';
      }
      if (line) line += ' ';
      for (const char of word) {
        if (ctx.measureText(line + char).width > space) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    const left = 'Qty ' + qty;
    ctx.font = 'bold 30px sans-serif';
    const stack = ctx.measureText(left + '   ' + price).width > space;
    const height = lines.length * 30 + (stack ? 84 : 46);
    if (y + height + 40 > canvas.height) { finish(); start(); }
    if (y > 16) {
      ctx.fillRect(12, y + 9, space, 2);
      y += 22;
    }
    ctx.textAlign = 'left';
    ctx.font = '500 23px sans-serif';
    for (const part of lines) {
      if (y + 130 > canvas.height) { finish(); start(); }
      ctx.fillText(part, 12, y + 23);
      y += 30;
    }
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(left, 12, y + 34);
    ctx.textAlign = 'right';
    ctx.fillText(price, width - 12, y + (stack ? 72 : 34), space);
    y += stack ? 84 : 46;
  }
  finish();
  canvas.height = 0;
  return pages;
}

const canPrint = () => !!navigator.bluetooth?.requestDevice && window.isSecureContext;
export const receiptLabel = () => canPrint() ? 'Print receipt' : 'Preview receipt';

export function showReceipt(body, lines) {
  const content = lines.map(({ p, qty, unit }) => ({
    name: p.name, qty, price: unit == null ? 'On request' : money(unit),
  }));
  let text;
  const dialog = document.createElement('dialog');
  dialog.className = 'receipt';
  dialog.setAttribute('aria-labelledby', 'receipt-title');
  dialog.innerHTML = `
    <div class="sheet-top"><h2 id="receipt-title">${receiptLabel()}</h2><button aria-label="Close">×</button></div>
    <label class="field">Paper width<select><option value="384">58 mm</option><option value="576">80 mm</option></select></label>
    <div class="receipt-preview" aria-label="Product, quantity and unit price"></div>
    <button type="button" class="link-btn" data-pdf>Download PDF</button>
    <p class="muted" role="status"></p>
    <button class="btn primary" data-print>Connect printer</button>
    <button class="link-btn" data-change>Change printer</button>`;
  body.append(dialog);

  const width = dialog.querySelector('select');
  const preview = dialog.querySelector('.receipt-preview');
  const status = dialog.querySelector('p');
  const print = dialog.querySelector('[data-print]');
  const change = dialog.querySelector('[data-change]');
  const close = dialog.querySelector('button');
  close.onclick = () => dialog.close();
  dialog.onclose = () => { if (!working && !dialog.open) dialog.remove(); };
  const supported = canPrint();
  print.hidden = !supported;
  let working = false;
  dialog.oncancel = event => { if (working) event.preventDefault(); };

  function update(message) {
    const printer = printerName();
    change.hidden = !printer;
    print.textContent = printer ? 'Print via Bluetooth' : 'Connect printer';
    status.textContent = message || (printer ? 'Connected to ' + printer :
      !window.isSecureContext ? 'Open the HTTPS site to connect a Bluetooth printer.' :
      !supported ? 'This browser can’t print over Bluetooth. Chrome on iPhone uses AirPrint, which the Everycom EC58B doesn’t support.' :
      'Turn on your Everycom EC-58 and select it in the Bluetooth list. Requires Bluetooth Low Energy.');
  }
  change.onclick = () => { disconnectPrinter(); update(); };
  print.onclick = async () => {
    const printing = !!printerName();
    if (!printing && !change.hidden) return update('Printer disconnected. Connect again to print.');
    working = print.disabled = width.disabled = change.disabled = close.disabled = true;
    status.textContent = printing ? 'Sending receipt…' : 'Waiting for Bluetooth selection…';
    const notice = document.createElement('p');
    try {
      if (printing) {
        await printReceipt({ text, pages }, percent => {
          status.textContent = 'Sending receipt… ' + percent + '%';
        });
        update('Receipt sent to ' + printerName() + '. Check the paper before printing again.');
      } else {
        // A modal dialog makes in-page device pickers outside it inert.
        // Leave the top layer before requesting a device, within this tap.
        dialog.close();
        notice.className = 'muted';
        notice.setAttribute('role', 'status');
        notice.textContent = 'Select your printer in the Bluetooth list. If no list appears, check Bluetooth access for your browser.';
        const trigger = body.querySelector('#receipt');
        trigger.disabled = true;
        trigger.textContent = 'Waiting for Bluetooth…';
        trigger.after(notice);
        await connectPrinter(message => { notice.textContent = message; });
        update();
      }
    } catch (err) {
      if (printing) {
        disconnectPrinter();
        update('Printing interrupted. Check the paper and restart the printer before retrying.');
      } else if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
        update('Bluetooth blocked. Allow your browser in Settings → Privacy & Security → Bluetooth, then reload.');
      } else if (err?.name === 'NotFoundError' || err?.name === 'AbortError') {
        update('No printer selected. Disconnect the EC58B from Thermer and try again.');
      } else update(err?.message || String(err || 'Bluetooth request failed. Check permissions and retry.'));
    } finally {
      if (!printing) {
        notice.remove();
        const trigger = body.querySelector('#receipt');
        if (trigger) {
          trigger.disabled = false;
          trigger.textContent = receiptLabel();
        }
        if (dialog.isConnected && !dialog.open) dialog.showModal();
      }
      working = print.disabled = width.disabled = change.disabled = close.disabled = false;
    }
  };
  update();
  try { if (localStorage.getItem('receipt.width') === '576') width.value = '576'; } catch {}

  let pages;
  dialog.querySelector('[data-pdf]').onclick = () => {
    const link = document.createElement('a');
    link.download = width.value === '384' ? 'prices-58mm.pdf' : 'prices-80mm.pdf';
    const url = URL.createObjectURL(receiptPdf(pages));
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  function draw() {
    const dots = Number(width.value);
    text = supported ? receiptText(content, dots) : null;
    pages = receiptPages(content, dots);
    preview.replaceChildren(...pages);
    preview.scrollTop = 0;
  }
  width.onchange = () => {
    try { localStorage.setItem('receipt.width', width.value); } catch {}
    draw();
  };
  draw();
  dialog.showModal();
}
