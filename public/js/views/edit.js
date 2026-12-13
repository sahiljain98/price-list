// Edit one product: customer price (+ date), MRP, partner discount %, visibility,
// and a shortcut to set the same discount for the whole product line.

import { state, loadCatalog } from '../store.js';
import { api } from '../api.js';
import { esc, money, todayIso } from '../format.js';
import { icon, toast, requirePin } from '../ui.js';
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
  const lineCount = state.catalog.products.filter(x => x.subBrandId === p.subBrandId).length;
  const backHref = p.active === false ? '#/manage' : `#/p/${encodeURIComponent(p.id)}`;

  el.innerHTML = `
    <header class="hdr"><div class="hdr-row">
      <a class="icon-btn back" href="${backHref}" aria-label="Back">${icon.back}</a>
      <h1>Edit price</h1><span class="sub" style="display:flex;gap:4px;align-items:center">${icon.lock} Unlocked</span>
    </div></header>
    <form class="page" id="form" novalidate>
      <div>
        <div class="muted" style="font-size:12px">${esc([brand && brand.name, sub && sub.name, p.sku].filter(Boolean).join(' · '))}</div>
        <div style="font-weight:700;font-size:18px;margin-top:2px">${esc(p.name)}</div>
      </div>
      <section class="card" style="display:flex;flex-direction:column;gap:12px">
        <div class="grid2">
          <label class="field">Customer price (₹)<input class="strong" id="price" type="number" inputmode="decimal" min="0.01" step="0.01" value="${p.price.customer ?? ''}" required></label>
          <label class="field">MRP (₹)<input id="mrp" type="number" inputmode="decimal" min="0" step="0.01" value="${p.mrp ?? ''}" placeholder="Optional"></label>
        </div>
        <div class="grid2">
          <label class="field">Partner discount (%)<input class="strong blue" id="pct" type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${p.partnerDiscountPct ?? ''}" placeholder="Not set"></label>
          <div class="preview"><span>Partner price</span><strong id="partnerPreview"></strong></div>
        </div>
        <label class="field">New price effective from<input id="from" type="date" value="${todayIso()}"></label>
        <label class="check">Show in price list<input id="active" type="checkbox" ${p.active === false ? '' : 'checked'}></label>
        <p class="muted" id="histNote">Changing the price keeps ${money(p.price.customer)} in the history, so it still shows as “was”.</p>
        <p class="error" id="err" hidden></p>
      </section>

      <section class="card" style="display:flex;flex-direction:column;gap:10px">
        <strong style="font-size:14px">Set discount for the whole line</strong>
        <div class="muted" style="font-size:12px">${esc(sub ? sub.name : '')} · ${lineCount} products</div>
        <div class="grid2">
          <label class="field">Discount (%)<input id="linePct" type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${p.partnerDiscountPct ?? ''}"></label>
          <button type="button" class="btn blue" id="applyLine">Apply to ${lineCount}</button>
        </div>
      </section>

      <div class="footer-bar" style="flex-direction:row">
        <a class="btn" href="${backHref}" style="flex:1">Cancel</a>
        <button type="submit" class="btn primary" id="saveBtn" style="flex:2">Save changes</button>
      </div>
    </form>`;

  const $ = id => el.querySelector(`#${id}`);
  const preview = () => {
    const price = Number($('price').value), d = $('pct').value.trim();
    $('partnerPreview').textContent = d === '' || !(price > 0) ? 'Not set' : money(Math.round(price * (1 - Number(d) / 100) * 100) / 100);
  };
  ['price', 'pct'].forEach(id => $(id).addEventListener('input', preview));
  preview();

  $('form').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('err'); err.hidden = true;
    const patch = {};
    const price = $('price').value.trim(), mrp = $('mrp').value.trim(), pct = $('pct').value.trim();
    if (!(Number(price) > 0)) { err.textContent = 'Customer price must be more than 0.'; err.hidden = false; return; }
    if (pct !== '' && !(Number(pct) >= 0 && Number(pct) <= 100)) { err.textContent = 'Discount must be between 0 and 100.'; err.hidden = false; return; }
    if (Number(price) !== p.price.customer) { patch.customerPrice = Number(price); patch.effectiveFrom = $('from').value || todayIso(); }
    if ((mrp === '' ? null : Number(mrp)) !== (p.mrp ?? null)) patch.mrp = mrp === '' ? null : Number(mrp);
    if ((pct === '' ? null : Number(pct)) !== (p.partnerDiscountPct ?? null)) patch.partnerDiscountPct = pct === '' ? null : Number(pct);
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

  $('applyLine').addEventListener('click', async e => {
    const v = $('linePct').value.trim();
    if (v === '' || !(Number(v) >= 0 && Number(v) <= 100)) { toast('Enter a discount between 0 and 100'); return; }
    e.target.disabled = true;
    try {
      const r = await api.lineDiscount({ subBrandId: p.subBrandId, partnerDiscountPct: Number(v) });
      forgetAdminCache();
      await loadCatalog({ force: true });
      $('pct').value = v; p.partnerDiscountPct = Number(v); preview();
      toast(`${r.updated} products now ${Number(v)}% off for partners`);
    } catch (ex) { toast(ex.message); }
    e.target.disabled = false;
  });
}
