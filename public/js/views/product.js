// Product page: the price at the chosen rate, all four rates, history, details,
// add to quote, share.

import { state, rememberProduct, brandOf, setTier, setQty, tiers, tierName } from '../store.js';
import { esc, money, date, shortDate } from '../format.js';
import { icon, thumb, correctionTag, subLine, toast, shareWhatsApp, pctOff } from '../ui.js';
import { wireInfo } from '../wires.js';
import { newProductIds } from '../updates.js';

export const hideNav = true;

export function render(el, params) {
  const p = state.productById.get(params.id);
  if (!p) { el.innerHTML = '<div class="empty">This product is not in the price list. <a href="#/">Go home</a></div>'; return; }
  rememberProduct(p.id);
  const { sub, brand } = brandOf(p);
  const wire = wireInfo(p, sub);
  const hist = p.history.filter(h => !h.upcoming);
  const upcoming = p.history.filter(h => h.upcoming);
  const prev = hist[1];
  const tier = state.prefs.tier;
  const diff = p.previousPrice[tier] != null && prev ? p.price[tier] - p.previousPrice[tier] : 0;

  const details = [
    ['MRP', p.mrp != null ? money(p.mrp) : null],
    ...Object.entries(p.attributes || {}),
    [p.attributes?.Item ? 'Product' : 'Category', p.category],
    ['SKU', p.attributes?.Code ? null : p.sku],
  ].filter(([, v]) => v != null && v !== '');

  const qty = state.quote.items[p.id] || 1;
  el.innerHTML = `
    <header class="hdr">
      <div class="hdr-row">
        <a class="icon-btn back" href="#/brand/${encodeURIComponent(brand ? brand.id : 'all')}?sub=${encodeURIComponent(p.subBrandId)}" data-back aria-label="Back">${icon.back}</a>
        <span class="crumb">${esc([brand && brand.name, sub && sub.name].filter(Boolean).join(' · '))}</span>
        <a class="icon-btn" href="#/edit/${encodeURIComponent(p.id)}" aria-label="Edit price">${icon.edit}</a>
      </div>
    </header>
    <div class="page">
      <div class="p-head">${thumb(p)}
        <div style="min-width:0">
          <h1 class="p-title">${esc(p.name)}</h1>
          ${correctionTag(p)}
          <div class="muted" style="margin-top:4px">${esc(subLine(p) || p.unit || '')}${newProductIds().has(p.id) ? ' · <span class="tag-new">New</span>' : ''}</div>
        </div>
      </div>

      <div class="pcard main"><div class="lbl">${esc(tierName(tier))} price</div><div class="val">${money(p.price[tier])}</div>
        <div class="note" style="color:${diff > 0 ? 'var(--up)' : diff < 0 ? 'var(--down)' : 'var(--muted)'};font-weight:${diff ? 600 : 400}">
          ${diff ? `${diff > 0 ? '▲' : '▼'} ${money(Math.abs(diff))} since ${esc(shortDate(prev.effectiveFrom))}` : `Since ${esc(shortDate(p.priceUpdatedOn))}`}${p.fixedRates?.[tier] != null ? ' · Sheet rate' : tier !== 'customer' ? ` · ${esc(pctOff(p.discounts[tier]))} off customer` : ''}</div></div>

      ${wire ? `<a class="wire-link" href="#/wires?family=${wire.family}&size=${wire.size}">Compare ${wire.size} mm² prices across brands ${icon.chevron}</a>` : ''}
      <section class="card rates" aria-label="All rates">
        ${tiers().map(t => `<button type="button" class="rate-row${t.id === tier ? ' on' : ''}" data-rate="${esc(t.id)}" aria-pressed="${t.id === tier}">
          <span>${esc(t.name)}${t.id === 'customer' || p.fixedRates?.[t.id] != null ? '' : ` <span class="muted">· ${esc(pctOff(p.discounts[t.id]))} off</span>`}</span>
          <strong>${t.id === tier ? '<span aria-hidden="true">✓</span> ' : ''}${money(p.price[t.id])}</strong></button>`).join('')}
      </section>

      ${hist.length > 1 || upcoming.length ? `<section class="card history"><h2 class="h2" style="font-size:16px;color:var(--muted)">Customer price history</h2>
        ${upcoming.map(h => `<div class="h-row"><span>${esc(date(h.effectiveFrom))} · <b style="color:var(--partner)">upcoming</b></span><strong>${money(h.amount)}</strong></div>`).join('')}
        ${hist.map((h, i) => `<div class="h-row${i ? ' old' : ''}"><span>${esc(date(h.effectiveFrom))}${i ? '' : ' <span class="muted">· current</span>'}</span>${i ? `<span>${money(h.amount)}</span>` : `<strong>${money(h.amount)}</strong>`}</div>`).join('')}
      </section>` : ''}

      ${details.length ? `<dl class="details" style="margin:0">${details.map(([k, v]) => `<div class="detail"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      ${p.note ? `<p class="card note-box">${esc(p.note)}</p>` : ''}
    </div>

    <div class="footer-bar">
      <div class="btn-row" style="align-items:stretch">
        <div class="stepper" style="flex:none">
          <button type="button" data-step="-1" aria-label="Decrease">−</button>
          <input id="qty" type="number" inputmode="numeric" min="1" value="${qty}" aria-label="Quantity">
          <button type="button" data-step="1" aria-label="Increase">+</button>
        </div>
        <button type="button" class="btn primary" id="add">${state.quote.items[p.id] ? 'Update quote' : 'Add to quote'}</button>
      </div>
      <button type="button" class="btn wa-outline" data-share>Send ${esc(tierName(tier).toLowerCase())} price on WhatsApp</button>
    </div>`;

  const qtyInput = el.querySelector('#qty');
  el.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
    qtyInput.value = Math.max(1, (parseInt(qtyInput.value, 10) || 1) + Number(b.dataset.step));
  }));
  el.querySelector('#add').addEventListener('click', () => {
    const n = Math.max(1, parseInt(qtyInput.value, 10) || 1);
    setQty(p.id, n);
    el.querySelector('#add').textContent = 'Update quote';
    toast(`${n} × ${p.name} in quote`);
  });
  el.querySelector('.rates').addEventListener('click', e => {
    const b = e.target.closest('[data-rate]');
    if (!b) return;
    setTier(b.dataset.rate);
    render(el, params);
    el.querySelector('#qty').value = qtyInput.value;
    el.querySelector('.rate-row.on').focus({ preventScroll: true });
  });
  el.querySelectorAll('[data-share]').forEach(b => b.addEventListener('click', () => {
    const lines = [`*${p.name}*`, subLine(p), `Price: *${money(p.price[tier])}*`, p.mrp != null ? `MRP: ${money(p.mrp)}` : ''].filter(Boolean);
    shareWhatsApp(lines.join('\n'));
  }));
  // Go back to wherever the user came from (search results, updates…); opened directly: go to its brand.
  el.querySelector('[data-back]').addEventListener('click', e => {
    if (window.__plNavDepth > 0) { e.preventDefault(); history.back(); }
  });
}
