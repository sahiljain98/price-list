import { date, money } from './format.js';
import { quoteTotal } from './store.js';
import { subLine } from './ui.js';

// Render at common thermal head widths. Rasterizing preserves ₹ and local scripts.
function receiptImages(name, lines, width) {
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

  add('RSE', 30, 'center');
  add('Quotation', 24, 'center');
  add(date(new Date().toISOString()), 20, 'center');
  if (name) add('For ' + name);
  for (const { p, qty, unit, amount } of lines) {
    rows.push(null);
    add(p.name);
    if (subLine(p)) add(subLine(p), 19);
    add(unit == null ? `${qty} × price on request` : `${qty} × ${money(unit)} = ${money(amount)}`, 22, 'right');
  }
  rows.push(null);
  add('Total ' + money(quoteTotal(lines)), 27, 'right');
  if (lines.some(l => l.unit == null)) add('Items without prices are excluded.', 19);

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

export function showReceipt(body, name, lines) {
  const dialog = document.createElement('dialog');
  dialog.className = 'receipt';
  dialog.setAttribute('aria-labelledby', 'receipt-title');
  dialog.innerHTML = `
    <div class="sheet-top"><h2 id="receipt-title">Print receipt</h2><button aria-label="Close">×</button></div>
    <label class="field">Paper width<select><option value="384">58 mm</option><option value="576">80 mm</option></select></label>
    <div class="receipt-preview"></div>
    <p class="muted" role="status"></p>
    <button class="btn primary" data-share>Share receipt</button>`;
  body.append(dialog);
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  const width = dialog.querySelector('select');
  const preview = dialog.querySelector('.receipt-preview');
  const status = dialog.querySelector('p');
  const share = dialog.querySelector('[data-share]');
  try { if (localStorage.getItem('receipt.width') === '576') width.value = '576'; } catch {}

  function draw() {
    preview.replaceChildren();
    const files = receiptImages(name, lines, Number(width.value)).map((url, i) => {
      const img = new Image();
      img.alt = 'Quotation page ' + (i + 1);
      img.src = url;
      const link = document.createElement('a');
      link.href = url;
      link.download = `quotation-${i + 1}.png`;
      link.textContent = 'Download ' + img.alt.toLowerCase();
      preview.append(img, link);
      const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
      return new File([bytes], link.download, { type: 'image/png' });
    });
    share.hidden = !navigator.canShare?.({ files });
    status.textContent = share.hidden
      ? 'Save each image, then open it in your Bluetooth printer app.'
      : 'Choose your printer app in Share. If it’s missing, tap Save Image and import the photo in your printer app.';
    share.onclick = async () => {
      try { await navigator.share({ files }); }
      catch (err) {
        if (err.name !== 'AbortError') status.textContent = 'Sharing failed. Touch and hold the receipt to save it, then import it in your printer app.';
      }
    };
  }
  width.onchange = () => {
    try { localStorage.setItem('receipt.width', width.value); } catch {}
    draw();
  };
  draw();
  dialog.showModal();
}
