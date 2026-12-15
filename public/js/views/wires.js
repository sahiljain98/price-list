import { state } from '../store.js';
import { esc, money } from '../format.js';
import { settingsButton, correctionTag, brandMark } from '../ui.js';
import { wireRows } from '../wires.js';
import { bindAdd, bindRateSheet, rateButton } from './common.js';

const unique = values => [...new Set(values)];
const sizesOf = rows => unique(rows.map(r => r.size)).sort((a, b) => a - b);
const brand = r => state.brandById.get(r.brandId).name;
const series = r => [r.series, r.variant].filter(Boolean).join(' · ');
const price = r => r.p.price[state.prefs.tier];
const href = r => '#/p/' + encodeURIComponent(r.p.id);
const mark = r => brandMark(state.brandById.get(r.brandId));

function priceRow(r) {
  const { p, metres } = r;
  const qty = state.quote.items[p.id];
  const value = price(r);
  const unit = metres && value != null ? money(value / metres, { forceDecimals: true }) + '/m' : p.unit;
  return `<li class="row">
    <a class="row-link" href="${href(r)}">
      ${mark(r)}<div class="row-main"><div class="row-name">${esc(brand(r))}</div>
        <div class="row-sub">${esc(series(r))}</div>${correctionTag(p)}</div>
      <div class="row-price"><div class="c">${money(value)}</div><div class="pt">${esc(unit || '')}</div></div>
    </a>
    <button class="add${qty ? ' in' : ''}" data-add="${esc(p.id)}" aria-label="Add ${esc(brand(r))} ${esc(series(r))} ${r.size} mm² to quote">${qty ? '×' + qty : '+'}</button>
  </li>`;
}

// Keep brand and series visible while swiping across sizes.
function matrix(rows, sizes, pack) {
  const lines = new Map();
  for (const r of rows) {
    const key = r.p.subBrandId + ':' + series(r);
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(r);
  }
  return `<div class="wire-scroll" tabindex="0" role="region" aria-label="${esc(pack)} prices by size">
    <table class="wire-matrix"><thead><tr><th scope="col">Brand / mm²</th>${sizes.map(size =>
      `<th scope="col"><button data-size="${size}" aria-label="Compare ${size} mm²">${size}</button></th>`).join('')}</tr></thead>
    <tbody>${[...lines.values()].map(group => {
      const r = group[0];
      return `<tr><th scope="row">${mark(r)}${esc(brand(r))}<small>${esc(series(r))}</small></th>${sizes.map(size => {
        const matches = group.filter(x => x.size === size);
        return `<td>${matches.map(x => `<a href="${href(x)}" aria-label="${esc(x.p.name)} ${money(price(x))}">${money(price(x))}</a>`).join('') || '—'}</td>`;
      }).join('')}</tr>`;
    }).join('')}</tbody></table></div>`;
}

export function render(el, params) {
  const catalog = wireRows(state.catalog);
  let family = params.family === 'cable' ? 'cable' : 'wire';
  let size = params.size === 'all' ? 'all' : Number(params.size);
  let selected = new Set((params.brands || '').split(',').filter(Boolean));
  el.innerHTML = `<header class="hdr catalog-head">
    <div class="hdr-row">${settingsButton}
      <div class="catalog-title"><h1>Compare</h1><span class="sub" id="wireCount"></span></div>${rateButton()}</div>
    <div class="wire-tabs"><button data-family="wire">Wires</button><button data-family="cable">Cables</button></div>
    </header><div class="page wire-page">
      <section><div class="wire-heading"><h2>Size <span>mm²</span></h2>
        <button type="button" class="wire-all" data-size="all" aria-controls="comparison">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M10 9v12"/></svg>
          All sizes
        </button></div>
        <div class="wire-sizes"></div></section>
      <div class="wire-filters">
        <button id="brands" aria-haspopup="dialog">Brands</button>
      </div>
      <div id="comparison" aria-live="polite"></div>
    </div>
    <dialog class="brand-sheet" aria-labelledby="brandTitle"></dialog>`;
  const get = selector => el.querySelector(selector);
  const output = get('#comparison');
  const picker = get('.brand-sheet');
  bindAdd(output);
  bindRateSheet(el, draw);
  let rows, brands, sizes;
  let scrollLeft = 0;
  output.addEventListener('scroll', e => {
    if (!e.target.matches('.wire-scroll') || e.target.scrollLeft === scrollLeft) return;
    scrollLeft = e.target.scrollLeft;
    output.querySelectorAll('.wire-scroll').forEach(table => {
      if (table !== e.target) table.scrollLeft = scrollLeft;
    });
  }, true);

  function setup() {
    scrollLeft = 0;
    rows = catalog.filter(r => r.family === family);
    brands = state.catalog.brands.filter(b => rows.some(r => r.brandId === b.id));
    selected = new Set(brands.map(b => b.id).filter(id => selected.has(id)));
    sizes = sizesOf(rows);
    const preferred = family === 'cable' ? 2.5 : 1.5;
    if (size !== 'all' && !sizes.includes(size)) size = sizes.includes(preferred) ? preferred : sizes[0] || 'all';
    get('#wireCount').textContent = `${brands.length} brands · ${rows.length} products`;
    get('.wire-sizes').innerHTML = sizes.map(s => `<button data-size="${s}">${s}</button>`).join('');
    el.querySelectorAll('[data-family]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.family === family)));
    draw();
  }

  function draw() {
    const qs = new URLSearchParams({ family, size });
    if (selected.size) qs.set('brands', [...selected].join(','));
    const hash = '#/wires?' + qs;
    history.replaceState(location.hash === hash ? history.state : null, '', hash);
    get('#brands').textContent = selected.size ? `Brands (${selected.size})` : 'All brands';
    el.querySelectorAll('.wire-page section [data-size]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.size === String(size))));
    const matches = rows.filter(r => (size === 'all' || size === r.size)
      && (!selected.size || selected.has(r.brandId)));
    const packs = unique(matches.map(r => r.pack)).sort((a, b) => (parseFloat(a) || Infinity) - (parseFloat(b) || Infinity));
    output.innerHTML = packs.map(pack => {
      const group = matches.filter(r => r.pack === pack);
      const known = group[0].metres != null;
      if (known && size !== 'all') group.sort((a,b) => (price(a) ?? Infinity) - (price(b) ?? Infinity));
      return `<section class="wire-group">
        <div class="wire-heading"><h2>${esc(pack)}${known ? ' coils' : ''}</h2>
          <span>${size === 'all' ? 'Swipe for sizes' : known ? 'Price per coil' : 'As listed'}</span></div>
        ${known ? '' : '<p class="muted">Coil lengths may differ. Confirm the length before comparing.</p>'}
        ${size === 'all' ? matrix(group, sizes, pack) : `<ul class="list">${group.map(priceRow).join('')}</ul>`}
      </section>`;
    }).join('') || '<div class="empty">No matching products.<br><button class="btn" data-reset>Show all sizes and brands</button></div>';
    if (size === 'all') {
      const anchor = history.state?.product;
      const link = anchor && [...output.querySelectorAll('a')].find(a => a.hash === anchor);
      if (link) scrollLeft = Math.max(0, link.offsetLeft - 130);
      output.querySelectorAll('.wire-scroll').forEach(table => { table.scrollLeft = scrollLeft; });
    }
  }

  get('.wire-tabs').onclick = e => {
    if (!e.target.dataset.family || family === e.target.dataset.family) return;
    family = e.target.dataset.family;
    if (size !== 'all') size = null;
    selected.clear(); setup();
    window.scrollTo(0, 0);
  };
  get('.wire-page').addEventListener('click', e => {
    const chosen = e.target.closest('button[data-size]')?.dataset.size;
    if (e.target.hasAttribute('data-reset')) {
      selected.clear(); size = 'all'; setup();
    } else if (chosen) {
      size = chosen === 'all' ? 'all' : Number(chosen);
      draw();
      window.scrollTo(0, 0);
    }
  });
  get('#brands').onclick = () => {
    picker.innerHTML = `<form method="dialog">
      <div class="sheet-top"><h2 id="brandTitle">Compare brands</h2><button value="cancel" aria-label="Close">×</button></div>
      <div class="brand-options">${brands.map(b => `<label><input type="checkbox" value="${esc(b.id)}" ${selected.has(b.id) ? 'checked' : ''}>${brandMark(b)}${esc(b.name)}</label>`).join('')}</div>
      <div class="btn-row"><button class="btn" value="all">All brands</button><button class="btn primary" value="apply">Apply</button></div></form>`;
    picker.querySelector('form').onsubmit = e => {
      if (e.submitter?.value === 'cancel') return;
      selected = new Set([...picker.querySelectorAll('input:checked')].map(i => i.value));
      if (e.submitter?.value === 'all' || selected.size === brands.length) selected.clear();
      draw();
    };
    picker.showModal();
  };
  setup();
}
