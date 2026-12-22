import { connectPrinter, disconnectPrinter, printerName, printReceipt, receiptText } from './thermal.js';
import { date, money } from './format.js';
import { quoteTotal } from './store.js';
import { subLine } from './ui.js';

function receiptRows(name, lines) {
  const rows = [];
  const add = (text, size = 22, align = 'left') => rows.push({ text, size, align });
  add('RSE', 30, 'center');
  add('Quotation', 24, 'center');
  add(date(new Date().toISOString()), 20, 'center');
  if (name) add('For ' + name);
  for (const { p, qty, unit, amount } of lines) {
    add(null);
    add(p.name);
    const detail = subLine(p);
    if (detail) add(detail, 19);
    add(unit == null ? `${qty} × price on request` : `${qty} × ${money(unit)} = ${money(amount)}`, 22, 'right');
  }
  add(null);
  add('Total ' + money(quoteTotal(lines)), 27, 'right');
  if (lines.some(l => l.unit == null)) add('Items without prices are excluded.', 19);

  return rows;
}

// Render at common thermal head widths. Rasterizing preserves ₹ and local scripts.
function receiptImages(content, width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  const ctx = canvas.getContext('2d');
  const images = [];
  const space = width - 24;
  const rows = [];
  const font = size => `bold ${size}px sans-serif`;

  function add(text, size = 22, align = 'left') {
    ctx.font = font(size);
    let line = '';
    for (const word of text.trim().split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width > space) {
        rows.push({ line, size, align });
        line = '';
      }
      if (line) line += ' ';
      for (const char of word) {
        if (ctx.measureText(line + char).width > space) {
          rows.push({ line, size, align });
          line = '';
        }
        line += char;
      }
    }
    if (line) rows.push({ line, size, align });
  }

  for (const row of content) {
    if (row.text == null) rows.push(null);
    else add(row.text, row.size, row.align);
  }

  // Keep each image small enough for mobile canvas and printer apps.
  const height = row => row ? row.size + 8 : 16;
  for (let start = 0; start < rows.length;) {
    let end = start, h = 40;
    while (end < rows.length && h + height(rows[end]) <= 4096) h += height(rows[end++]);
    if (end < rows.length) {
      const boundary = rows.lastIndexOf(null, end);
      if (boundary > start) end = boundary;
    }
    const page = rows.slice(start, end);
    canvas.height = page.reduce((sum, row) => sum + height(row), 40);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, canvas.height);
    ctx.fillStyle = '#000';
    let y = 16;
    for (const row of page) {
      if (row) {
        ctx.font = font(row.size);
        ctx.textAlign = row.align;
        const x = row.align === 'left' ? 12 : row.align === 'right' ? width - 12 : width / 2;
        ctx.fillText(row.line, x, y + row.size);
      } else ctx.fillRect(12, y + 7, space, 2);
      y += height(row);
    }
    images.push(canvas.toDataURL('image/png'));
    start = end;
  }
  canvas.height = 0;
  return images;
}

const canPrint = () => !!navigator.bluetooth?.requestDevice && window.isSecureContext;
export const receiptLabel = () => canPrint() ? 'Print receipt' : 'Preview receipt';

export function showReceipt(body, name, lines) {
  const content = receiptRows(name, lines);
  let text;
  const dialog = document.createElement('dialog');
  dialog.className = 'receipt';
  dialog.setAttribute('aria-labelledby', 'receipt-title');
  dialog.innerHTML = `
    <div class="sheet-top"><h2 id="receipt-title">${receiptLabel()}</h2><button aria-label="Close">×</button></div>
    <label class="field">Paper width<select><option value="384">58 mm</option><option value="576">80 mm</option></select></label>
    <div class="receipt-preview"></div>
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
        await printReceipt({ text, images: [...preview.querySelectorAll('img')] }, percent => {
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

  function draw() {
    preview.replaceChildren();
    const dots = Number(width.value);
    text = supported ? receiptText(content, dots) : null;
    if (text) {
      const paper = document.createElement('pre');
      if (dots === 576) paper.className = 'wide';
      paper.textContent = text;
      preview.append(paper);
      return;
    }
    receiptImages(content, dots).forEach((url, i) => {
      const img = new Image();
      img.alt = 'Quotation page ' + (i + 1);
      img.src = url;
      preview.append(img);
    });
  }
  width.onchange = () => {
    try { localStorage.setItem('receipt.width', width.value); } catch {}
    draw();
  };
  draw();
  dialog.showModal();
}
