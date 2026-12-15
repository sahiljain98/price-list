import { sectionNavigator } from './sections.js';
// Home: search everything, latest price sheet, brand tiles, quick-find shortcuts.

import { state, search, recentProducts } from '../store.js';
import { esc, shortDate } from '../format.js';
import { settingsButton, icon, renderList, brandMark } from '../ui.js';
import { bindAdd, rateButton, bindRateSheet } from './common.js';

const QUICK = [['MCB', 'mcb'], ['Switches', 'switch'], ['Modular sheets', 'sheet'], ['LED lamps', 'led lamp'], ['Boxes', 'box'], ['Fans', 'fan'], ['Iron press', 'iron'], ['Immersion rod', 'immersion rod']];

const drawings = [
  'M6 2h12v20H6zM6 7h12M6 17h12M9 10h6v4H9zM11 4.5h2M11 19.5h2',
  'M4 3h16v18H4zM8 6h8v12H8zM8 13h8M11 9h2',
  'M2 5h20v14H2zM5 8h6v8H5zM14 8h5v8h-5z',
  'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM9 20h6M11 23h2',
  'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 5l9 5',
  'M10 10C4 0 20-1 14 10M14 11C26 10 20 24 13 14M10 14C3 24-3 10 9 11M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  'M2 18h17a3 3 0 0 0-3-7H8c-3 0-5 3-6 7zM8 11V8a2 2 0 0 1 2-2h6a3 3 0 0 1 3 3v2M6 21h2M11 21h2',
  'M9 2h6v5H9zM12 7v3M8 10h8v3H8zM10 13v7a2 2 0 0 0 4 0v-7M7 15h2M7 18h2',
];
export function render(el, params, signal) {
  const cat = state.catalog;
  el.innerHTML = `
    <header class="hdr catalog-head">
      <div class="hdr-row">
        ${settingsButton}
        <div class="catalog-title"><h1 class="app-name"><strong>RSE</strong> Price List</h1><span class="sub">${cat.products.length} products · ${cat.brands.length} brands</span></div>
        ${rateButton()}
      </div>
      <label class="search">${icon.search}
        <input id="q" type="search" placeholder="Search by product, size or code" aria-label="Search products" autocomplete="off" enterkeyhint="search" value="${esc(params.q || '')}">
        <button type="button" class="clear" aria-label="Clear search" ${params.q ? '' : 'hidden'}>×</button>
      </label>
      <div class="chips section-pills" role="group" hidden></div>
    </header>
    <div id="body"></div>`;

  const input = el.querySelector('#q');
  const clear = el.querySelector('.clear');
  const body = el.querySelector('#body');
  const show = sectionNavigator(el, params, signal);
  bindAdd(body);
  bindRateSheet(el, () => draw(input.value));

  let timer;
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!input.isConnected) return;
      history.replaceState(null, '', input.value ? `#/?q=${encodeURIComponent(input.value)}` : '#/');
      draw(input.value);
      window.scrollTo(0, 0);
    }, 90);
  });
  clear.addEventListener('click', () => { input.value = ''; clear.hidden = true; history.replaceState(null, '', '#/'); draw(''); input.focus(); });
  body.addEventListener('click', e => {
    const quick = e.target.closest('[data-q]');
    if (!quick) return;
    if (quick.dataset.q === 'wire' || quick.dataset.q === 'cable') {
      location.hash = '#/wires?family=' + quick.dataset.q;
      return;
    }
    input.value = quick.dataset.q; clear.hidden = false;
    history.replaceState(null, '', `#/?q=${encodeURIComponent(input.value)}`);
    draw(input.value);
    window.scrollTo(0, 0);
  });

  function draw(q) {
    if (q.trim()) {
      const results = search(q);
      body.innerHTML = `<div class="toolbar"><span>${results.length} result${results.length === 1 ? '' : 's'}</span></div>
        <div class="page section-list" id="results"></div>`;
      show(body.querySelector('#results'), results, true, q);
      return;
    }
    show(null);
    const recent = recentProducts();
    const seen = new Set();
    const picks = recent.length ? recent : cat.products.filter(p => {
      if (!p.imageUrl || !p.subBrandId.startsWith('nishad--') || seen.has(p.subBrandId)) return false;
      seen.add(p.subBrandId);
      return true;
    }).slice(0, 4);
    body.innerHTML = `<div class="page dashboard">${brandTiles()}
      <section class="compare-card">
        <h2 class="h2">Compare prices</h2>
        <div class="compare-links">
          <button type="button" data-q="wire">Wires ${icon.chevron}</button>
          <button type="button" data-q="cable">Cables ${icon.chevron}</button>
        </div>
      </section>
      <section class="section"><h2 class="h2">Quick find</h2>
        <div class="pills">${QUICK.map(([label, q], i) => `<button type="button" class="pill" data-q="${esc(q)}"><svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="${drawings[i]}"/></svg>${esc(label)}</button>`).join('')}</div>
      </section>
      ${picks.length ? `<section class="section"><div class="section-top">
        <h2 class="h2">${recent.length ? 'Recent products' : 'Nishad products'}</h2>
        ${recent.length ? '' : `<a href="#/brand/nishad">View Nishad ${icon.chevron}</a>`}
      </div><ul class="list" id="picks"></ul></section>` : ''}
      ${state.offline ? '<p class="muted">Offline: showing the last prices this phone saw.</p>' : ''}
      <p class="muted">Catalog updated ${esc(shortDate(cat.meta.updatedAt))}</p>
    </div>`;
    if (picks.length) renderList(body.querySelector('#picks'), picks, { thumbnail: recent.length ? 'brand' : 'product' });
  }
  draw(params.q || '');
}

function brandTiles() {
  const tiles = state.catalog.brands.map(b => {
    return `<a class="tile" href="#/brand/${encodeURIComponent(b.id)}" data-brand="${esc(b.id)}">
      ${brandMark(b)}<span>${esc(b.name)}</span></a>`;
  });
  return `<section class="section"><div class="section-top"><h2 class="h2">Brands</h2>
    <a href="#/brand/all">All products ${icon.chevron}</a></div><div class="tiles">${tiles.join('')}</div></section>`;
}
