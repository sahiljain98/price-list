// Brand page: product-line chips, search inside the brand, list grouped by category.
// "#/brand/all" shows every product.

import { state, search } from '../store.js';
import { esc } from '../format.js';
import { icon, renderList } from '../ui.js';
import { tierSelect, bindTier, bindAdd } from './common.js';

export function render(el, params) {
  const all = params.id === 'all';
  const brand = all ? { id: 'all', name: 'All products' } : state.brandById.get(params.id);
  if (!brand) { el.innerHTML = '<div class="empty">Brand not found. <a href="#/">Go home</a></div>'; return; }

  const subs = all ? [] : state.catalog.subBrands.filter(s => s.brandId === brand.id);
  let subId = subs.some(s => s.id === params.sub) ? params.sub : null;
  let q = params.q || '';

  el.innerHTML = `
    <header class="hdr">
      <div class="hdr-row">
        <a class="icon-btn back" href="#/" aria-label="Back">${icon.back}</a>
        <h1>${esc(brand.name)}</h1><span class="sub" id="count"></span>
      </div>
      <label class="search">${icon.search}
        <input id="q" type="search" placeholder="Search in ${esc(brand.name)}" aria-label="Search in ${esc(brand.name)}" autocomplete="off" value="${esc(q)}">
      </label>
      ${subs.length > 1 ? `<div class="chips" role="group" aria-label="Product lines">
        <button type="button" class="chip" data-sub="" aria-pressed="${!subId}">All</button>
        ${subs.map(s => `<button type="button" class="chip" data-sub="${esc(s.id)}" aria-pressed="${s.id === subId}">${esc(s.name)}</button>`).join('')}
      </div>` : ''}
    </header>
    <div class="toolbar"><span id="shown"></span>${tierSelect()}</div>
    <div class="page"><ul class="list" id="list"></ul></div>`;

  const list = el.querySelector('#list');
  bindAdd(list);
  bindTier(el.querySelector('.toolbar'), draw);

  el.querySelector('.chips')?.addEventListener('click', e => {
    const chip = e.target.closest('[data-sub]');
    if (!chip) return;
    subId = chip.dataset.sub || null;
    el.querySelectorAll('[data-sub]').forEach(c => c.setAttribute('aria-pressed', String((c.dataset.sub || null) === subId)));
    chip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    syncUrl(); draw();
  });

  let timer;
  el.querySelector('#q').addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => { q = e.target.value; syncUrl(); draw(); }, 90);
  });

  function syncUrl() {
    const sp = new URLSearchParams();
    if (subId) sp.set('sub', subId);
    if (q) sp.set('q', q);
    history.replaceState(null, '', `#/brand/${encodeURIComponent(brand.id)}${sp.toString() ? `?${sp}` : ''}`);
  }

  function draw() {
    const products = search(q, { brandId: all ? undefined : brand.id, subBrandId: subId || undefined });
    el.querySelector('#count').textContent = `${products.length} products`;
    el.querySelector('#shown').textContent = q ? `${products.length} match${products.length === 1 ? '' : 'es'}` : '';
    renderList(list, products, {
      grouped: !q,
      context: all || !!q,
      groupTitle: p => {
        const sb = state.subById.get(p.subBrandId);
        const b = sb && state.brandById.get(sb.brandId);
        const lead = all ? `${b ? b.name : ''} · ${sb ? sb.name : ''}` : (subId ? '' : sb ? sb.name : '');
        return [lead, p.category && p.category !== (sb && sb.name) ? p.category : ''].filter(Boolean).join(' · ');
      },
    });
  }
  draw();
}
