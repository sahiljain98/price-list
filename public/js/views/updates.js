// Price updates: pick a sheet (brand + date), see what went up, down or was added.

import { brandOf } from '../store.js';
import { esc, money, pctLabel, shortDate } from '../format.js';
import { settingsButton, correctionTag } from '../ui.js';
import { sheets } from '../updates.js';

export function render(el, params) {
  const list = sheets();
  el.innerHTML = `<header class="hdr"><div class="hdr-row">${settingsButton}<h1>Price updates</h1></div>
    ${list.length ? `<div class="chips" role="group" aria-label="Price sheets">${list.map(s =>
      `<button type="button" class="chip" data-sheet="${esc(s.key)}">${esc(shortDate(s.date))} · ${esc(s.brandName)}</button>`).join('')}</div>` : ''}
    </header><div class="page" id="body"></div>`;
  const body = el.querySelector('#body');
  if (!list.length) {
    body.innerHTML = '<div class="card empty">No price changes yet. When you import a new sheet, the changes show up here.</div>';
    return;
  }

  let current = list.find(s => s.key === params.sheet) || list[0];
  let filter = ['up', 'down', 'new'].includes(params.f) ? params.f : 'all';

  const setUrl = () => history.replaceState(null, '', `#/updates?sheet=${encodeURIComponent(current.key)}${filter !== 'all' ? `&f=${filter}` : ''}`);

  el.querySelector('.chips').addEventListener('click', e => {
    const c = e.target.closest('[data-sheet]');
    if (!c) return;
    current = list.find(s => s.key === c.dataset.sheet);
    filter = 'all';
    setUrl(); draw();
  });
  body.addEventListener('click', e => {
    const f = e.target.closest('[data-f]');
    if (!f) return;
    filter = f.dataset.f;
    setUrl(); draw();
  });

  function row(c) {
    const { sub } = brandOf(c.p);
    const where = [c.p.attributes?.Code ? `Code ${c.p.attributes.Code}` : '', sub && sub.name, c.p.category && c.p.category !== (sub && sub.name) ? c.p.category : ''].filter(Boolean).join(' · ');
    const right = c.from == null
      ? `<div class="chg-old"><span class="tag-new">New</span></div><div class="c">${money(c.to)}</div>`
      : `<div class="chg-old">${money(c.from)} →</div><div class="c">${money(c.to)} <span class="chg ${c.to > c.from ? 'up' : 'down'}">${esc(pctLabel(c.pct))}</span></div>`;
    return `<li class="row"><a class="row-link" href="#/p/${encodeURIComponent(c.p.id)}">
      <div class="row-main"><div class="row-name">${esc(c.p.name)}</div>${correctionTag(c.p, current.date)}<div class="row-sub">${esc(where)}</div></div>
      <div class="row-price">${right}</div></a></li>`;
  }

  function draw() {
    el.querySelectorAll('[data-sheet]').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.sheet === current.key)));
    el.querySelector(`[data-sheet="${CSS.escape(current.key)}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' });
    const s = current;
    const stat = (f, label, value, color = '') => `<button type="button" class="stat" data-f="${f}" aria-pressed="${filter === f}">
      <div>${label}</div><div style="${color}">${value}</div></button>`;
    const items = filter === 'new' ? s.added
      : filter === 'up' ? s.changes.filter(c => c.to > c.from)
      : filter === 'down' ? s.changes.filter(c => c.to < c.from)
      : s.changes.concat(s.added);
    items.sort((a, b) => (a.from == null) - (b.from == null) || Math.abs(b.pct || 0) - Math.abs(a.pct || 0));

    body.innerHTML = `
      <div class="stats">
        ${stat('all', 'All', s.changes.length + s.added.length)}
        ${stat('up', 'Went up', `▲ ${s.up}`, filter === 'up' ? '' : 'color:var(--up)')}
        ${stat('down', 'Went down', `▼ ${s.down}`, filter === 'down' ? '' : 'color:var(--down)')}
        ${stat('new', 'New', s.added.length)}
      </div>
      ${filter === 'all' && s.check.length ? `<div class="card check-card">
        <div class="title">Check these: changes of 40% or more</div>
        ${s.check.slice(0, 8).map(c => `<a href="#/p/${encodeURIComponent(c.p.id)}"><span>${esc(c.p.name)}</span>
          <span style="white-space:nowrap"><span class="muted">${money(c.from)} → </span><strong>${money(c.to)}</strong>
          <span class="chg ${c.to > c.from ? 'up' : 'down'}">${esc(pctLabel(c.pct))}</span></span></a>`).join('')}
        ${s.check.length > 8 ? `<p class="muted">and ${s.check.length - 8} more below</p>` : ''}
      </div>` : ''}
      <h2 class="group-title">${filter === 'new' ? 'New products' : filter === 'up' ? 'Went up' : filter === 'down' ? 'Went down' : 'All changes'} · ${esc(shortDate(s.date))} · ${esc(s.brandName)}</h2>
      <ul class="list">${items.length ? items.map(row).join('') : '<li class="empty">Nothing here.</li>'}</ul>`;
  }
  draw();
}
