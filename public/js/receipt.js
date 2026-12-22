import { connectPrinter, disconnectPrinter, printerName, printReceipt, receiptHeading, receiptText } from './thermal.js';
import { quoteTotal } from './store.js';
import { date, money } from './format.js';
import { receiptPdf } from './receiptPdf.js';

// Keep the entire wordmark and date inside one compact Bluetooth graphic.
const headerTop = 32;
const headerHeight = 24;
const logo = new Image();
logo.src = '/images/rse-logo.png?v=2';

// Keep an item together across page breaks and use the full width for names.
function receiptPages(items, width, summary) {
  const { issued, customer, total, note, contact, mobile, terms } = summary;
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
  function wrap(name, available = space) {
    const lines = [];
    let line = '';
    // Keep complete words together, splitting only tokens wider than the roll.
    for (const word of name.trim().split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width > available) {
        lines.push(line);
        line = '';
      }
      if (line) line += ' ';
      if (ctx.measureText(word).width <= available) {
        line += word;
        continue;
      }
      for (const char of word) {
        if (ctx.measureText(line + char).width > available) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines;
  }
  start();
  y = headerTop;
  if (logo.naturalWidth) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logo, 362, 124, 1256, 476, 12, y + 2, 53, 20);
  }
  ctx.textAlign = 'right';
  ctx.font = '22px sans-serif';
  ctx.fillText(issued, width - 12, y + 20, space - 72);
  function centered(value, font, height) {
    ctx.font = font;
    ctx.textAlign = 'center';
    for (const part of wrap(value)) {
      ctx.fillText(part, width / 2, y + height - 6);
      y += height;
    }
  }
  function pair(left, right, font, height) {
    ctx.font = font;
    const leftWidth = ctx.measureText(left).width;
    const rightWidth = ctx.measureText(right).width;
    const scale = Math.min(1, (space - 12) / (leftWidth + rightWidth));
    ctx.textAlign = 'left';
    ctx.fillText(left, 12, y + height - 6, leftWidth * scale);
    ctx.textAlign = 'right';
    ctx.fillText(right, width - 12, y + height - 6, rightWidth * scale);
    y += height;
  }
  y += headerHeight + 8;
  if (contact.length) y += 10;
  for (const value of contact) centered(value, '20px sans-serif', 30);
  y += 10;
  centered(receiptHeading(customer), '18px sans-serif', 26);
  centered(customer, 'bold 28px sans-serif', 35);
  if (mobile) centered('Tel ' + mobile, '20px sans-serif', 32);
  y += 20;
  pair('Items', 'Unit price', '20px sans-serif', 42);
  ctx.fillRect(12, y + 4, space, 2);
  y += 18;

  // Reserve 18 mm of writing width at 8 dots/mm.
  const correctionHeight = 34;
  function quantityCorrection(baseline) {
    ctx.font = '19px sans-serif';
    ctx.fillText('New qty', 12, baseline);
    const start = Math.ceil(12 + ctx.measureText('New qty').width) + 7;
    for (let dot = 0; dot < 144; dot += 7) ctx.fillRect(start + dot, baseline, 3, 2);
  }
  function valueRun(value, size, label = '') {
    const labelFont = '600 20px sans-serif';
    const valueFont = 'bold ' + size + 'px sans-serif';
    ctx.font = labelFont;
    const offset = label ? ctx.measureText(label).width + 7 : 0;
    ctx.font = valueFont;
    const span = Math.min(space, offset + ctx.measureText(value).width);
    return {
      span,
      draw(x, baseline) {
        ctx.textAlign = 'left';
        ctx.font = labelFont;
        if (label) ctx.fillText(label, x, baseline);
        ctx.font = valueFont;
        ctx.fillText(value, x + offset, baseline, space - offset);
      },
    };
  }
  const grandTotal = valueRun(total, 34);
  const stackedTotal = ctx.measureText('Total   ').width + grandTotal.span > space;
  ctx.font = '20px sans-serif';
  const termLines = wrap(terms);
  const footer = (stackedTotal ? 96 : 54) + (note ? 30 : 0)
    + (terms ? 36 + termLines.length * 26 : 0) + 59;
  for (const [index, { name, qty, price, savings }] of items.entries()) {
    const reserve = index === items.length - 1 ? footer : 0;
    ctx.font = '500 23px sans-serif';
    const number = (index + 1) + '.';
    const indent = Math.ceil(ctx.measureText(number + ' ').width);
    const lines = wrap(name, space - indent);
    const quantity = valueRun(String(qty), 30, 'Qty');
    const unitPrice = valueRun(price, 30);
    const stack = quantity.span + 24 + unitPrice.span > space;
    const detailHeight = savings ? 27 : 0;
    const valuesHeight = (stack ? 84 : 46) + detailHeight + correctionHeight + 16;
    const height = lines.length * 30 + valuesHeight;
    if (y > 16 && y + height + reserve + 16 > canvas.height) { finish(); start(); }
    ctx.textAlign = 'left';
    ctx.font = '500 23px sans-serif';
    for (const [row, part] of lines.entries()) {
      if (y + 30 + valuesHeight + 16 + reserve > canvas.height) { finish(); start(); }
      if (row === 0) ctx.fillText(number, 12, y + 23);
      ctx.fillText(part, 12 + indent, y + 23);
      y += 30;
    }
    quantity.draw(12, y + 34);
    unitPrice.draw(width - 12 - unitPrice.span, y + (stack ? 72 : 34));
    y += stack ? 84 : 46;
    if (savings) pair('MRP ' + savings.mrp, 'Save ' + savings.discount, '19px sans-serif', 27);
    ctx.textAlign = 'left';
    quantityCorrection(y + correctionHeight - 10);
    y += correctionHeight + 16;
    ctx.fillRect(12, y - 12, space, 2);
  }
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Total', 12, y + 36);
  grandTotal.draw(width - 12 - grandTotal.span, y + (stackedTotal ? 78 : 36));
  y += stackedTotal ? 96 : 54;
  ctx.fillRect(12, y, space, 2);
  ctx.fillRect(12, y + 6, space, 2);
  y += 6;
  if (note) centered(note, '20px sans-serif', 30);
  if (terms) {
    ctx.textAlign = 'left';
    ctx.font = 'bold 21px sans-serif';
    ctx.fillText('Terms & conditions', 12, y + 31);
    y += 36;
    ctx.font = '20px sans-serif';
    for (const line of termLines) {
      ctx.fillText(line, 12, y + 20);
      y += 26;
    }
  }
  centered('Thank you for your visit!', 'bold 22px sans-serif', 42);
  y += 11;
  finish();
  canvas.height = 0;
  return pages;
}

const canPrint = () => !!navigator.bluetooth?.requestDevice && window.isSecureContext;
export const receiptLabel = () => canPrint() ? 'Print receipt' : 'Preview receipt';

export function showReceipt(body, lines, customer = '', { share = false } = {}) {
  const now = new Date();
  const summary = {
    issued: date(now.toISOString()),
    customer: customer.trim(),
    total: money(quoteTotal(lines)),
    note: lines.some(line => line.unit == null) ? 'Unpriced items excluded' : '',
  };
  const content = lines.map(({ p, qty, unit }) => ({
    name: p.name, qty, price: unit == null ? 'On request' : money(unit),
    savings: unit != null && p.mrp > unit
      ? { mrp: money(p.mrp), discount: money((p.mrp - unit) * qty) } : null,
  }));
  let text, header;
  const dialog = document.createElement('dialog');
  dialog.className = 'receipt';
  dialog.setAttribute('aria-labelledby', 'receipt-title');
  dialog.innerHTML = `
    <div class="sheet-top">
      <h2 id="receipt-title">${receiptLabel()}</h2>
      <button type="button" data-options aria-label="Edit receipt details" aria-expanded="false">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <path d="M3 7h4m6 0h8M3 17h8m6 0h4"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/>
        </svg>
        <span>Cancel</span>
      </button>
      <button type="button" data-close aria-label="Close">×</button>
    </div>
    <form class="receipt-options" hidden>
      <label class="field">Customer phone · this print only<input type="tel" name="mobile" maxlength="24" autocomplete="off"></label>
      <b>Shop details</b>
      <p class="muted">Saved in this browser. Blank fields are omitted.</p>
      <label class="field">Full shop name<input name="shop" maxlength="70" placeholder="Optional"></label>
      <label class="field">Address<input name="address" maxlength="120"></label>
      <label class="field">Shop phone<input type="tel" name="phone" maxlength="24"></label>
      <label class="field">Terms &amp; conditions<textarea name="terms" rows="3" maxlength="240"></textarea></label>
      <button class="btn primary" type="submit">Apply details</button>
    </form>
    <div class="receipt-preview" aria-label="Receipt with quantities, unit prices and total"></div>
    <p class="muted" role="status"></p>
    <div class="btn-row">
      <button type="button" class="btn primary" data-print>Connect printer</button>
      <button type="button" class="btn wa" data-share>WhatsApp PDF</button>
    </div>
    <div class="receipt-printer">
      <label class="link-btn">Paper size · <span data-size>58 mm</span>
        <select aria-label="Change paper size"><option value="384" selected>58 mm</option><option value="576">80 mm</option></select>
      </label>
      <button type="button" class="link-btn" data-change>Change printer</button>
    </div>`;
  body.append(dialog);

  const form = dialog.querySelector('form');
  const options = dialog.querySelector('[data-options]');
  const width = dialog.querySelector('select');
  const preview = dialog.querySelector('.receipt-preview');
  const status = dialog.querySelector('[role=status]');
  const print = dialog.querySelector('[data-print]');
  const change = dialog.querySelector('[data-change]');
  const shareButton = dialog.querySelector('[data-share]');
  const close = dialog.querySelector('[data-close]');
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
    working = shareButton.disabled = options.disabled = print.disabled = width.disabled = change.disabled = close.disabled = true;
    status.textContent = printing ? 'Sending receipt…' : 'Waiting for Bluetooth selection…';
    const notice = document.createElement('p');
    try {
      if (printing) {
        await printReceipt({ text, pages, header }, percent => {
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
      working = shareButton.disabled = options.disabled = print.disabled = width.disabled = change.disabled = close.disabled = false;
    }
  };
  update();


  const settingsKey = 'receipt.shop.v1';
  let settings = {};
  try { settings = JSON.parse(localStorage.getItem(settingsKey)) || {}; } catch {}
  for (const key of ['shop', 'address', 'phone', 'terms']) {
    form.elements[key].value = String(settings[key] || '').slice(0, form.elements[key].maxLength);
  }
  function editDetails(editing) {
    form.hidden = !editing;
    dialog.classList.toggle('editing', editing);
    options.setAttribute('aria-expanded', String(editing));
    options.setAttribute('aria-label', editing ? 'Cancel' : 'Edit receipt details');
    width.disabled = editing;
  }
  options.onclick = () => {
    if (form.hidden) {
      for (const field of form.querySelectorAll('[name]')) {
        field.defaultValue = field.value;
      }
      editDetails(true);
    } else {
      form.reset();
      editDetails(false);
    }
  };
  form.onsubmit = event => {
    event.preventDefault();
    editDetails(false);
    const { mobile, ...shop } = Object.fromEntries(new FormData(form));
    try { localStorage.setItem(settingsKey, JSON.stringify(shop)); }
    catch { update('Shop details applied for this print only. Browser storage unavailable.'); }
    draw();
  };
  let pages;
  const pdfName = () => width.value === '384' ? 'quotation-58mm.pdf' : 'quotation-80mm.pdf';
  // Web Share needs a user gesture. Pass only the file, with no text or URL.
  shareButton.onclick = async () => {
    const fallback = 'File sharing is unavailable here. Try WhatsApp PDF in a browser that supports sharing files.';
    try {
      if (!navigator.share || !navigator.canShare) return update(fallback);
      const file = new File([receiptPdf(pages)], pdfName(), { type: 'application/pdf' });
      const payload = { files: [file] };
      if (!navigator.canShare(payload)) return update(fallback);
      shareButton.disabled = true;
      status.textContent = 'Choose WhatsApp to share the PDF.';
      await navigator.share(payload);
      update();
    } catch (err) {
      update(err?.name === 'AbortError' ? '' : fallback);
    } finally {
      shareButton.disabled = false;
    }
  };
  function draw() {
    const fields = form.elements;
    summary.contact = [fields.shop.value.trim(), fields.address.value.trim(), fields.phone.value.trim()]
      .filter(value => value && value !== 'RSE');
    summary.mobile = fields.mobile.value.trim();
    summary.terms = fields.terms.value.trim();
    dialog.querySelector('[data-size]').textContent = width.selectedOptions[0].textContent;
    const dots = Number(width.value);
    header = null;
    text = supported && logo.naturalWidth ? receiptText(content, dots, summary) : null;
    pages = receiptPages(content, dots, summary);
    if (text && logo.naturalWidth) {
      header = pages[0].getContext('2d').getImageData(0, headerTop, dots, headerHeight);
    }
    preview.replaceChildren(...pages);
    preview.scrollTop = 0;
  }
  width.onchange = draw;
  dialog.showModal();
  if (logo.complete && logo.naturalWidth) {
    draw();
    if (share) shareButton.click();
  } else {
    options.disabled = width.disabled = print.disabled = shareButton.disabled = true;
    status.textContent = 'Loading logo…';
    logo.decode().catch(() => {}).then(() => {
      if (!dialog.isConnected) return;
      options.disabled = width.disabled = print.disabled = shareButton.disabled = false;
      draw();
      if (!logo.naturalWidth) update('Logo unavailable. The receipt will print without it.');
      else update(share ? 'Tap WhatsApp PDF to share the file.' : '');
    });
  }
}
