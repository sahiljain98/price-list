// Brand page: product-line chips, search inside the brand, list grouped by category.
// "#/brand/all" shows every product.

import { platinumId, platinumGroup, ranges } from '../platinum.js';
import { state, search } from '../store.js';
import { esc } from '../format.js';
import { icon, renderList, brandMark } from '../ui.js';
import { rateButton, bindRateSheet, bindAdd } from './common.js';

export function render(el, params, signal) {
  const all = params.id === 'all';
  const brand = all ? { id: 'all', name: 'All products' } : state.brandById.get(params.id);
  if (!brand) { el.innerHTML = '<div class="empty">Brand not found. <a href="#/">Go home</a></div>'; return; }

  const sections = all ? state.catalog.brands : state.catalog.subBrands.filter(s => s.brandId === brand.id);
  const lines = new Map(state.catalog.subBrands.map((s, i) => [s.id, i]));
  let q = params.q || '';
  let active = '';
  let targets = [];
  let platinum = null;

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
  const header = el.querySelector('.catalog-head');
  const pills = el.querySelector('.section-pills');
  const input = el.querySelector('#q');
  bindAdd(list);
  bindRateSheet(el, draw);

  function highlight(target) {
    if (!target || target.id === active) return;
    active = target.id;
    for (const t of targets) t.button.setAttribute('aria-pressed', String(t === target));
    const button = target.button;
    pills.scrollLeft += button.getBoundingClientRect().left + button.offsetWidth / 2
      - pills.getBoundingClientRect().left - pills.clientWidth / 2;
  }

  function jump(target) {
    if (!target) return;
    const offset = target.section.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
    window.scrollBy(0, offset - 8);
    highlight(target);
  }

  function track() {
    if (!targets.length) return;
    platinum?.track();
    if (pills.hidden) return;
    const edge = header.getBoundingClientRect().bottom + 10;
    let visible = targets[0];
    for (const target of targets) {
      if (target.section.getBoundingClientRect().top > edge) break;
      visible = target;
    }
    highlight(visible);
  }

  pills.addEventListener('click', e => {
    const button = e.target.closest('[data-sub]');
    if (!button) return;
    const target = targets.find(t => t.button === button);
    jump(target);
    syncUrl(target.id);
  });
  window.addEventListener('scroll', track, { passive: true, signal });
  window.addEventListener('resize', track, { signal });

  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!list.isConnected) return;
      q = input.value;
      syncUrl();
      draw();
      window.scrollTo(0, 0);
    }, 90);
  });

  function syncUrl(id, range) {
    const sp = new URLSearchParams();
    if (id) sp.set('sub', id);
    if (range) sp.set('range', range);
    if (q) sp.set('q', q);
    history.replaceState(null, '', `#/brand/${encodeURIComponent(brand.id)}${sp.size ? '?' + sp : ''}`);
  }

  function draw() {
    const products = search(q, { brandId: all ? undefined : brand.id });
    el.querySelector('#count').textContent = `${products.length} product${products.length === 1 ? '' : 's'}`;
    const groups = new Map(sections.map(s => [s.id, []]));
    const categoryOrder = new Map();
    for (const p of products) {
      const id = all ? state.subById.get(p.subBrandId).brandId : p.subBrandId;
      groups.get(id).push(p);
      if (!categoryOrder.has(p.category)) categoryOrder.set(p.category, categoryOrder.size);
    }
    const visible = sections.filter(s => groups.get(s.id).length);
    pills.hidden = visible.length < 2;
    pills.innerHTML = visible.map(s =>
      `<button type="button" class="chip" data-sub="${esc(s.id)}" aria-pressed="false">${esc(s.name)}</button>`
    ).join('');
    list.innerHTML = visible.length ? '' : '<div class="empty">No products found.</div>';
    active = '';
    platinum = null;
    targets = visible.map((s, index) => {
      const items = groups.get(s.id);
      if (!q) items.sort((a, b) => lines.get(a.subBrandId) - lines.get(b.subBrandId)
        || categoryOrder.get(a.category) - categoryOrder.get(b.category));
      const section = document.createElement('section');
      section.innerHTML = `<h2 class="section-label">${esc(s.name)} <span>${items.length}</span></h2><ul class="list"></ul>`;
      list.append(section);
      if (s.id === platinumId) {
        platinum = renderPlatinum(section, items, header, range => syncUrl(s.id, range));
      } else renderList(section.querySelector('ul'), items, {
        grouped: !q,
        context: !!q,
        groupTitle: p => {
          const line = state.subById.get(p.subBrandId).name;
          return [all ? line : '', p.category !== line ? p.category : ''].filter(Boolean).join(' · ');
        },
      });
      return { id: s.id, section, button: pills.children[index] };
    });
    track();
  }

  draw();
  // The router restores the product offset after rendering on Back.
  requestAnimationFrame(() => {
    if (!list.isConnected) return;
    if (params.sub && !history.state?.product) {
      jump(targets.find(t => t.id === params.sub));
      if (params.sub === platinumId && params.range) platinum?.jump(params.range);
    }
    track();
  });
}

// Keep the range selector inside Platinum so it scrolls away with that section.
function renderPlatinum(section, products, header, onSelect) {
  const groups = new Map();
  for (const p of products) {
    const { range, label } = platinumGroup(p);
    if (!groups.has(range)) groups.set(range, new Map());
    const labels = groups.get(range);
    if (!labels.has(label)) labels.set(label, []);
    labels.get(label).push(p);
  }
  const visible = ranges.filter(([id]) => groups.has(id));
  const bar = document.createElement('div');
  bar.className = 'chips range-pills';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Platinum Modular ranges');
  bar.hidden = visible.length < 2;
  bar.innerHTML = visible.map(([id, name]) =>
    `<button class="chip" data-range="${id}" aria-pressed="false">${name}</button>`
  ).join('');
  section.querySelector('ul').replaceWith(bar);

  const targets = visible.map(([id, name], index) => {
    const labels = groups.get(id);
    const block = document.createElement('div');
    block.className = 'range-block';
    const count = [...labels.values()].reduce((n, items) => n + items.length, 0);
    block.innerHTML = `<h3>${name} <span>${count}</span></h3>`;
    for (const [label, items] of labels) {
      if (label) block.insertAdjacentHTML('beforeend', `<h4 class="group-title">${esc(label)}</h4>`);
      const ul = document.createElement('ul');
      ul.className = 'list';
      block.append(ul);
      renderList(ul, items);
    }
    section.append(block);
    return { id, block, button: bar.children[index] };
  });

  let active = '';
  function track() {
    const top = header.offsetHeight;
    if (bar.style.top !== top + 'px') bar.style.top = top + 'px';
    if (bar.hidden) return;
    let current = targets[0];
    for (const t of targets) {
      if (t.block.getBoundingClientRect().top > top + bar.offsetHeight + 9) break;
      current = t;
    }
    if (active === current.id) return;
    active = current.id;
    for (const t of targets) t.button.setAttribute('aria-pressed', String(t === current));
    bar.scrollLeft += current.button.getBoundingClientRect().left - bar.getBoundingClientRect().left
      + (current.button.offsetWidth - bar.clientWidth) / 2;
  }
  function jump(id) {
    const target = targets.find(t => t.id === id);
    if (!target) return;
    window.scrollBy(0, target.block.getBoundingClientRect().top - header.offsetHeight - bar.offsetHeight - 6);
    track();
  }
  bar.addEventListener('click', e => {
    const id = e.target.closest('[data-range]')?.dataset.range;
    if (!id) return;
    jump(id);
    onSelect(id);
  });
  return { jump, track };
}
