// Home: search everything, latest price sheet, brand tiles, quick-find shortcuts.

import { state, search } from '../store.js';
import { esc, shortDate } from '../format.js';
import { icon, renderList, brandColor } from '../ui.js';
import { sheets } from '../updates.js';
import { tierSelect, bindTier, bindAdd } from './common.js';

const QUICK = [['Wires', 'wire'], ['MCB', 'mcb'], ['Switches', 'switch'], ['Modular sheets', 'sheet'], ['LED lamps', 'led lamp'], ['Boxes', 'box'], ['Fans', 'fan'], ['Cable', 'cable']];

export function render(el, params) {
  const cat = state.catalog;
  el.innerHTML = `
    <header class="hdr">
      <div class="hdr-row"><h1>Price List</h1><span class="sub">${cat.products.length} products</span></div>
      <label class="search">${icon.search}
        <input id="q" type="search" placeholder="Search name, size, code…" aria-label="Search products" autocomplete="off" enterkeyhint="search" value="${esc(params.q || '')}">
        <button type="button" class="clear" aria-label="Clear search" ${params.q ? '' : 'hidden'}>×</button>
      </label>
    </header>
    <div id="body"></div>`;

  const input = el.querySelector('#q');
  const clear = el.querySelector('.clear');
  const body = el.querySelector('#body');
  bindAdd(body);
  bindTier(body, () => draw(input.value));

  let timer;
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(timer);
    timer = setTimeout(() => {
      history.replaceState(null, '', input.value ? `#/?q=${encodeURIComponent(input.value)}` : '#/');
      draw(input.value);
    }, 90);
  });
  clear.addEventListener('click', () => { input.value = ''; clear.hidden = true; history.replaceState(null, '', '#/'); draw(''); input.focus(); });
  body.addEventListener('click', e => {
    const quick = e.target.closest('[data-q]');
    if (!quick) return;
    input.value = quick.dataset.q; clear.hidden = false;
    history.replaceState(null, '', `#/?q=${encodeURIComponent(input.value)}`);
    draw(input.value);
    window.scrollTo(0, 0);
  });

  function draw(q) {
    if (q.trim()) {
      const results = search(q);
      body.innerHTML = `<div class="toolbar"><span>${results.length} result${results.length === 1 ? '' : 's'}</span>${tierSelect()}</div>
        <div class="page"><ul class="list" id="results"></ul></div>`;
      renderList(body.querySelector('#results'), results, { context: true, emptyText: `Nothing matches “${q}”. Try fewer words.` });
      return;
    }
    body.innerHTML = `<div class="page">${updateCard()}${brandTiles()}
      <section class="section"><h2 class="h2">Quick find</h2>
        <div class="pills">${QUICK.map(([label, q]) => `<button type="button" class="pill" data-q="${esc(q)}">${esc(label)}</button>`).join('')}</div>
      </section>
      ${state.offline ? '<p class="muted">Offline: showing the last prices this phone saw.</p>' : ''}
      <p class="muted">Prices updated ${esc(shortDate(cat.meta.updatedAt))}</p>
    </div>`;
  }
  draw(params.q || '');
  if (!params.q) return;
  input.focus();
}

function updateCard() {
  const s = sheets().find(x => x.changes.length || x.added.length);
  if (!s) return '';
  const parts = [];
  if (s.changes.length) parts.push(`<span style="color:var(--up);font-weight:600">▲ ${s.up} up</span> · <span style="color:var(--down);font-weight:600">▼ ${s.down} down</span>`);
  if (s.added.length) parts.push(`<span style="font-weight:600">${s.added.length} new</span>`);
  const headline = s.changes.length ? `${s.changes.length} price${s.changes.length === 1 ? '' : 's'} changed` : `${s.added.length} new products`;
  return `<a class="card update-card" href="#/updates?sheet=${encodeURIComponent(s.key)}">
    <div class="badge">${icon.trend}</div>
    <div style="flex:1;min-width:0">
      <div class="muted" style="font-size:12px">Latest sheet · ${esc(shortDate(s.date))} · ${esc(s.brandName)}</div>
      <strong>${headline}</strong>
      <div style="font-size:13px;margin-top:2px">${parts.join(' · ')}</div>
    </div>${icon.chevron}</a>`;
}

function brandTiles() {
  const { brands, subBrands, products } = state.catalog;
  const count = new Map();
  for (const p of products) { const sb = state.subById.get(p.subBrandId); count.set(sb.brandId, (count.get(sb.brandId) || 0) + 1); }
  const tiles = brands.map(b => {
    const lines = subBrands.filter(s => s.brandId === b.id).length;
    return `<a class="tile" href="#/brand/${encodeURIComponent(b.id)}" style="--tile:${brandColor(b.id)}">
      <b>${esc(b.name)}</b><span>${count.get(b.id) || 0} products · ${lines} line${lines === 1 ? '' : 's'}</span></a>`;
  });
  return `<section class="section"><h2 class="h2">Brands</h2><div class="tiles">${tiles.join('')}
    <a class="tile all" href="#/brand/all">All products</a></div></section>`;
}
