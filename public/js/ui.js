// Shared UI pieces: icons, product rows, thumbnails, toast, PIN prompt, sharing.

import { state, brandOf, login, unlockCosts } from './store.js';
import { esc, money, pct, pctLabel } from './format.js';
import { newProductIds } from './updates.js';

export const settingsButton = `<button class="icon-btn menu-trigger" type="button" data-settings
  aria-label="Open settings" aria-haspopup="dialog" aria-controls="settings">
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
</button>`;

export const icon = {
  back: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  search: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" style="width:18px;height:18px"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  edit: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  trend: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  chevron: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" style="width:18px;height:18px"><path d="M9 6l6 6-6 6"/></svg>',
  lock: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" style="width:16px;height:16px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};

// The deployed catalog may predate the artwork or have empty logo fields after an import.
const bundledLogos = new Map([
  ['nishad', '/images/nishad-logo.jpg'],
  ['hi-tech', '/images/hi-tech-logo.png'],
  ['indrason', '/images/indrason-logo.png'],
  ['halonix', '/images/halonix-logo.png'],
  ['arkaylite', '/images/arkaylite-logo.png'],
  ['trailite', '/images/trailite-logo.png'],
  ['havells', '/images/havells-logo.webp'],
  ['relaxo', '/images/relaxo-logo.png'],
  ['tony', '/images/tony-logo.png'],
  ['imdo', '/images/imdo-logo.png'],
  ['glow-right', '/images/glow-right-logo.png'],
  ['almond', '/images/almond-logo.png'],
  ['usha', '/images/usha-logo.jpg'],
  ['orient', '/images/orient-logo.jpg'],
]);

export function brandMark(brand, { labelled = false } = {}) {
  const initials = brand.name.slice(0, 1);
  const logo = bundledLogos.get(brand.id) || brand.logoUrl;
  const content = logo
    ? `<img class="brand-logo" src="${esc(logo)}" alt="">`
    : `<b>${esc(initials)}</b>`;
  return `<span class="brand-mark" data-logo="${esc(brand.id)}" ${labelled ? `role="img" aria-label="${esc(brand.name)}"` : 'aria-hidden="true"'}>${content}</span>`;
}

export function correctionTag(p, date = p.priceUpdatedOn) {
  if (p.tags?.includes('UPDATED') && date === p.history?.at(-1)?.effectiveFrom) {
    return '<span class="tag-corrected">UPDATED</span>';
  }
  return p.priceCorrectedOn && p.priceCorrectedOn === date
    ? '<span class="tag-corrected">Price corrected</span>' : '';
}

export function changeBadge(p, tier = 'customer') {
  const c = pct(p.previousPrice[tier], p.price[tier]);
  if (c == null || Math.abs(c) < 0.05) return '';
  return `<span class="chg ${c > 0 ? 'up' : 'down'}">${c > 0 ? '▲' : '▼'}${esc(pctLabel(c).replace(/^[+−]/, ''))}</span>`;
}

/**
 * The line under a price. Products with an RDP sell at it, so nothing is shown unless a price
 * differs from the RDP. Other products: "x% off ₹customer". Never "0% off".
 */
export function priceTag(p, tier) {
  const price = p.price[tier];
  if (price == null) return '';
  if (typeof p.rdp === 'number') {
    return Math.abs(price - p.rdp) < 0.005 ? '' : `<div class="pt tag-rdp">RDP ${money(p.rdp)}</div>`;
  }
  const off = p.discounts && p.discounts[tier];
  if (tier !== 'customer' && p.fixedRates?.[tier] == null && off) return `<div class="pt">${esc(pctOff(off))} off ${money(p.price.customer)}</div>`;
  return '';
}

export const pctOff = d => `${Number(d || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;

export function subLine(p) {
  return [p.attributes?.Code ? `Code ${p.attributes.Code}` : '', p.spec, p.unit && p.unit !== '1 pc' ? p.unit : ''].filter(Boolean).join(' · ');
}

export function quoteControls(p) {
  const id = esc(p.id);
  const name = esc(p.name);
  const qty = state.quote.items[p.id];
  if (!qty) return `<button type="button" class="add" data-add="${id}" aria-label="Add ${name} to quote">+</button>`;
  const decrease = qty === 1
    ? `<button type="button" data-remove="${id}" aria-label="Remove ${name} from quote">
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>
      </button>`
    : `<button type="button" data-minus="${id}" aria-label="Decrease quantity">−</button>`;
  return `<div class="quote-controls" role="group" aria-label="Quote quantity for ${name}">
    <button type="button" data-add="${id}" aria-label="Increase quantity">+</button>
    <output>${qty}</output>
    ${decrease}
  </div>`;
}

function dlpPrice(p, tier) {
  const dlp = state.costs[p.id];
  if (!(dlp > 0)) return '';
  const price = p.price[tier];
  const markup = price > 0 ? ` · markup ${pctOff(Math.round((price / dlp - 1) * 1000) / 10)}` : '';
  return `<div class="dlp-price">DLP ${money(dlp)}${markup}</div>`;
}

export function productRow(p, { context = false, thumbnail = null, href = null, showAdd = true } = {}) {
  const tier = state.prefs.tier;
  const { sub, brand } = brandOf(p);
  const image = thumbnail === 'brand' && brand ? brandMark(brand, { labelled: true })
    : thumbnail === 'product' && p.imageUrl ? `<div class="thumb"><img src="${esc(p.imageUrl)}" alt="" loading="lazy" decoding="async"></div>` : '';
  const isNew = !p.tags?.includes('UPDATED') && newProductIds().has(p.id);
  const subText = [p.attributes?.Code ? 'Code ' + p.attributes.Code : subLine(p), context ? [brand && brand.name, sub && sub.name].filter(Boolean).join(' · ') : '']
    .filter(Boolean).join(' · ');
  return `<li class="row">
    ${href ? `<a class="row-link" href="${esc(href)}">` : '<div class="row-link">'}
      ${image}
      <div class="row-main">
        <div class="row-name">${esc(p.name)}</div>
        <div class="row-sub">${esc(subText)}${isNew ? ' · <span class="tag-new">New</span>' : ''}${p.active === false ? ' · <span class="tag-hidden">Hidden</span>' : ''}</div>
        ${dlpPrice(p, tier)}
      </div>
      <div class="row-price">
        <div class="c">${money(p.price[tier])}${changeBadge(p, tier)}</div>
        ${correctionTag(p) || priceTag(p, tier)}
      </div>
    ${href ? '</a>' : '</div>'}
    ${showAdd ? quoteControls(p) : ''}
  </li>`;
}

/** Render a long list in chunks with a "Show more" button. */
export function renderList(el, products, opts = {}) {
  const PAGE = 120;
  let shown = 0;
  const { grouped = false } = opts;
  const draw = () => {
    let last = el.dataset.lastGroup || null;
    const html = [];
    for (const p of products.slice(shown, shown + PAGE)) {
      if (grouped) {
        const key = `${p.subBrandId}|${p.category || ''}`;
        if (key !== last) {
          last = key;
          const { sub } = brandOf(p);
          const title = opts.groupTitle ? opts.groupTitle(p) : (p.category || (sub && sub.name) || '');
          if (title) html.push(`<li><h2 class="group-title">${esc(title)}</h2></li>`);
        }
      }
      html.push(productRow(p, opts));
    }
    el.dataset.lastGroup = last || '';
    el.querySelector('.more-li')?.remove();
    el.insertAdjacentHTML('beforeend', html.join(''));
    shown += PAGE;
    if (shown < products.length) {
      el.insertAdjacentHTML('beforeend', `<li class="more-li" style="display:flex;justify-content:center"><button class="btn more">Show ${Math.min(PAGE, products.length - shown)} more</button></li>`);
      el.querySelector('.more').addEventListener('click', draw);
    }
  };
  el.innerHTML = '';
  el.dataset.lastGroup = '';
  if (!products.length) { el.innerHTML = `<li class="empty">${esc(opts.emptyText || 'No products found.')}</li>`; return; }
  draw();
}

// ---------- toast ----------
let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = !msg;
  clearTimeout(toastTimer);
  if (!msg) return;
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

// ---------- PIN prompt ----------
/** Resolves true once unlocked, false if cancelled. */
export function requirePin(why) {
  if (state.session.authenticated) return Promise.resolve(true);
  if (!state.session.editingEnabled) {
    toast(state.session.editingNote || 'Editing is off. Set ADMIN_PIN on the server to turn it on.');
    return Promise.resolve(false);
  }
  return promptPin(why || 'Needed to edit prices.', login);
}

export function requireDlpPin() {
  return promptPin('Enter the 10-digit PIN to see landing prices for 15 minutes.', unlockCosts);
}

function promptPin(why, check) {
  const modal = document.getElementById('modal');
  const form = document.getElementById('pinForm');
  const input = document.getElementById('pinInput');
  const err = document.getElementById('pinError');
  const dlp = check === unlockCosts;
  form.querySelector('h2').textContent = dlp ? 'Unlock DLP prices' : 'Unlock with PIN';
  document.getElementById('pinWhy').textContent = why;
  input.minLength = dlp ? 10 : 4;
  input.maxLength = dlp ? 10 : 32;
  input.autocomplete = dlp ? 'off' : 'current-password';
  const submit = form.querySelector('[type=submit]');
  const cancel = document.getElementById('pinCancel');
  err.hidden = true;
  input.value = '';
  modal.hidden = false;
  setTimeout(() => input.focus(), 30);
  return new Promise(resolve => {
    const done = ok => {
      input.value = '';
      modal.hidden = true;
      form.removeEventListener('submit', onSubmit);
      document.getElementById('pinCancel').removeEventListener('click', onCancel);
      resolve(ok);
    };
    const onCancel = () => done(false);
    const onSubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = cancel.disabled = true;
      try { await check(input.value); toast(dlp ? 'DLP prices unlocked' : 'Unlocked'); done(true); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; input.select(); }
      finally { submit.disabled = cancel.disabled = false; }
    };
    form.addEventListener('submit', onSubmit);
    document.getElementById('pinCancel').addEventListener('click', onCancel);
  });
}

// ---------- sharing ----------
export function shareWhatsApp(text) {
  const msg = encodeURIComponent(text);
  // Phones: open the WhatsApp app straight away. A new tab for wa.me would show a blank page first.
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))) {
    location.href = `whatsapp://send?text=${msg}`;
    return;
  }
  window.open(`https://wa.me/?text=${msg}`, '_blank', 'noopener');
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch { toast('Copy is not available here'); }
}
