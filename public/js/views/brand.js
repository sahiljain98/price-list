// Brand page: product-line chips, search inside the brand, list grouped by category.
// "#/brand/all" shows every product.

import { categories } from '../categories.js';
import { sectionNavigator } from './sections.js';
import { state, search } from '../store.js';
import { esc } from '../format.js';
import { icon, brandMark } from '../ui.js';
import { rateButton, bindRateSheet, bindAdd } from './common.js';

export function render(el, params, signal) {
  const all = params.id === 'all';
  const category = all && categories.has(params.category) ? params.category : undefined;
  const brand = all ? { id: 'all', name: categories.get(category) || 'All products' } : state.brandById.get(params.id);
  if (!brand) { el.innerHTML = '<div class="empty">Brand not found. <a href="#/">Go home</a></div>'; return; }

  let q = params.q || '';
  el.innerHTML = `
    <header class="hdr catalog-head">
      <div class="hdr-row">
        <a class="icon-btn back" href="#/" aria-label="Back">${icon.back}</a>
        ${all ? '' : brandMark(brand)}
        <div class="catalog-title"><h1>${esc(brand.name)}</h1><span class="sub" id="count"></span></div>${rateButton()}
      </div>
      <label class="search">${icon.search}
        <input id="q" type="search" placeholder="Search in ${esc(brand.name)}" aria-label="Search in ${esc(brand.name)}" autocomplete="off" value="${esc(q)}">
      </label>
      <div class="chips section-pills" role="group" aria-label="${all ? 'Brands' : 'Product lines'}" hidden></div>
    </header>
    <div class="page section-list" id="list"></div>`;

  const list = el.querySelector('#list');
  const show = sectionNavigator(el, params, signal);
  const input = el.querySelector('#q');
  bindAdd(list);
  bindRateSheet(el, draw);

  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!list.isConnected) return;
      q = input.value;
      const route = '#/brand/' + encodeURIComponent(brand.id);
      const query = new URLSearchParams();
      if (category) query.set('category', category);
      if (q) query.set('q', q);
      history.replaceState(null, '', query.size ? route + '?' + query : route);
      draw();
      window.scrollTo(0, 0);
    }, 90);
  });

  function draw() {
    const products = search(q, { category, brandId: all ? undefined : brand.id });
    el.querySelector('#count').textContent = `${products.length} product${products.length === 1 ? '' : 's'}`;
    show(list, products, all, q);
  }

  draw();
}
