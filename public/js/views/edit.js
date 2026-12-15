// Edit one product: customer price (+ date), MRP, visibility. The other rates follow
// from the product line's discounts, which are set on the Manage screen.

import { state, loadCatalog, tiers } from '../store.js';
import { api } from '../api.js';
import { esc, money, todayIso } from '../format.js';
import { icon, toast, requirePin, pctOff } from '../ui.js';
import { adminProducts, forgetAdminCache } from './manage.js';

export const hideNav = true;
export const keepOnData = true; // don't wipe the form when the catalog refreshes

export async function render(el, params) {
  if (!state.session.editingEnabled) { location.replace('#/manage'); return; }
  if (!state.session.authenticated && !(await requirePin('Unlock to edit prices.'))) { history.back(); return; }

  el.innerHTML = '<div class="page"><p class="muted">Loading…</p></div>';
  let p;
  try { p = (await adminProducts({ fresh: true })).find(x => x.id === params.id); }
  catch (err) { el.innerHTML = `<div class="page"><p class="error">${esc(err.message)}</p><a href="#/manage">Back</a></div>`; return; }
  if (!p) { el.innerHTML = '<div class="empty">Product not found. <a href="#/manage">Back</a></div>'; return; }

  const sub = state.subById.get(p.subBrandId);
  const brand = sub && state.brandById.get(sub.brandId);
  const backHref = p.active === false ? '#/manage' : `#/p/${encodeURIComponent(p.id)}`;

  el.innerHTML = `
    <header class="hdr"><div class="hdr-row">
      <a class="icon-btn back" href="${backHref}" aria-label="Back">${icon.back}</a>
      <h1>Edit price</h1><span class="sub" style="display:flex;gap:4px;align-items:center">${icon.lock} Unlocked</span>
    </div></header>
    <form class="page" id="form" novalidate>
      <div>
        <div class="muted" style="font-size:12px">${esc([brand && brand.name, sub && sub.name, p.attributes?.Code || p.sku].filter(Boolean).join(' · '))}</div>
        <div style="font-weight:700;font-size:18px;margin-top:2px">${esc(p.name)}</div>
      </div>
      <section class="card" style="display:flex;flex-direction:column;gap:12px">
        <div class="grid2">
          <label class="field">Customer price (₹)<input class="strong" id="price" type="number" inputmode="decimal" min="0.01" step="0.01" value="${p.price.customer ?? ''}" required></label>
          <label class="field">MRP (₹)<input id="mrp" type="number" inputmode="decimal" min="0" step="0.01" value="${p.mrp ?? ''}" placeholder="Optional"></label>
        </div>
        ${Object.keys(p.fixedRates || {}).length ? '<p class="muted">Changing the customer price replaces sheet rates with the line discounts from the new effective date.</p>' : ''}
        <div class="rates-preview" id="ratesPreview"></div>
        <a class="muted" style="font-size:13px" href="#/manage?line=${encodeURIComponent(p.subBrandId)}">Change the rate discounts for ${esc(sub ? sub.name : 'this line')} →</a>
        <label class="field">New price effective from<input id="from" type="date" value="${todayIso()}"></label>
        <label class="check">Show in price list<input id="active" type="checkbox" ${p.active === false ? '' : 'checked'}></label>
        <p class="muted" id="histNote">Changing the price keeps ${money(p.price.customer)} in the history, so it still shows as “was”.</p>
        <p class="error" id="err" hidden></p>
      </section>

      <div class="footer-bar" style="flex-direction:row">
        <a class="btn" href="${backHref}" style="flex:1">Cancel</a>
        <button type="submit" class="btn primary" id="saveBtn" style="flex:2">Save changes</button>
      </div>
    </form>`;

  const $ = id => el.querySelector(`#${id}`);
  const preview = () => {
    const price = Number($('price').value);
    $('ratesPreview').innerHTML = tiers().filter(t => t.id !== 'customer').map(t => {
      if (price === p.price.customer && p.fixedRates?.[t.id] != null) {
        return `<div class="preview"><span>${esc(t.name)} · Sheet rate</span><strong>${money(p.price[t.id])}</strong></div>`;
      }
      const d = (p.discounts && p.discounts[t.id]) || 0;
      return `<div class="preview"><span>${esc(t.name)} · ${esc(pctOff(d))} off</span><strong>${price > 0 ? money(Math.round(price * (1 - d / 100) * 100) / 100) : '—'}</strong></div>`;
    }).join('');
  };
  $('price').addEventListener('input', preview);
  preview();

  $('form').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('err'); err.hidden = true;
    const patch = {};
    const price = $('price').value.trim(), mrp = $('mrp').value.trim();
    if (!(Number(price) > 0)) { err.textContent = 'Customer price must be more than 0.'; err.hidden = false; return; }
    if (Number(price) !== p.price.customer) { patch.customerPrice = Number(price); patch.effectiveFrom = $('from').value || todayIso(); }
    if ((mrp === '' ? null : Number(mrp)) !== (p.mrp ?? null)) patch.mrp = mrp === '' ? null : Number(mrp);
    if ($('active').checked !== (p.active !== false)) patch.active = $('active').checked;
    if (!Object.keys(patch).length) { toast('Nothing changed'); return; }

    $('saveBtn').disabled = true;
    try {
      const saved = await api.updateProduct(p.id, patch);
      forgetAdminCache();
      await loadCatalog({ force: true });
      toast('Saved');
      location.hash = saved.active === false ? '#/manage' : `#/p/${encodeURIComponent(p.id)}`;
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false; $('saveBtn').disabled = false;
    }
  });
}
