// Router and app shell: picks the screen from the URL hash, keeps the bottom
// nav and the quote bar in sync, refreshes when the catalog changes.

import { state, onChange, loadCatalog, refreshSession, quoteLines, quoteTotal } from './store.js';
import { money } from './format.js';
import * as home from './views/home.js';
import * as wires from './views/wires.js';
import * as brand from './views/brand.js';
import * as product from './views/product.js';
import * as quotes from './views/quotes.js';
import * as updates from './views/updates.js';
import * as manage from './views/manage.js';
import * as edit from './views/edit.js';

const ROUTES = [
  [/^\/wires$/, wires, () => ({}), 'compare'],
  [/^\/$/, home, () => ({}), 'home'],
  [/^\/brand\/([^/]+)$/, brand, m => ({ id: decodeURIComponent(m[1]) }), 'home'],
  [/^\/p\/([^/]+)$/, product, m => ({ id: decodeURIComponent(m[1]) }), 'home'],
  [/^\/quotes(?:\/(saved))?$/, quotes, m => ({ tab: m[1] }), 'quotes'],
  [/^\/updates$/, updates, () => ({}), 'updates'],
  [/^\/manage$/, manage, () => ({}), 'manage'],
  [/^\/edit\/([^/]+)$/, edit, m => ({ id: decodeURIComponent(m[1]) }), 'manage'],
];

const viewEl = document.getElementById('view');
let current = null;
let viewEvents;
const sheet = document.getElementById('rateSheet');
const settings = document.getElementById('settings');
viewEl.addEventListener('click', e => {
  if (e.target.closest('[data-settings]')) settings.showModal();
});
settings.addEventListener('click', e => {
  const bounds = settings.getBoundingClientRect();
  if (e.target.closest('button, a') || e.clientX < bounds.left || e.clientX > bounds.right) settings.close();
});
history.scrollRestoration = 'manual';
viewEl.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#/p/"]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
  history.replaceState({ product: link.hash, offset: link.getBoundingClientRect().top }, '');
});
window.__plNavDepth = -1;

function parse() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  for (const [re, view, fn, tab] of ROUTES) {
    const m = path.match(re);
    if (m) return { view, params: { ...query, ...fn(m) }, tab };
  }
  return { view: home, params: {}, tab: 'home' };
}

async function route({ scroll = true } = {}) {
  if (!state.catalog) return;
  const r = parse();
  current = r;
  document.body.dataset.screen = r.tab;
  if (sheet.open) sheet.close();
  if (settings.open) settings.close();
  document.body.classList.toggle('no-nav', !!r.view.hideNav);
  document.querySelectorAll('#nav a, #settings a').forEach(a => {
    if (a.dataset.tab === r.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  viewEvents?.abort();
  viewEvents = new AbortController();
  await r.view.render(viewEl, r.params, viewEvents.signal);
  updateQuoteBar();
  if (scroll) {
    const saved = history.state;
    const previous = saved?.product && viewEl.querySelector('a[href="' + CSS.escape(saved.product) + '"]');
    if (previous) window.scrollBy(0, previous.getBoundingClientRect().top - saved.offset);
    else window.scrollTo(0, 0);
  }
}

function updateQuoteBar() {
  const bar = document.getElementById('quoteBar');
  const lines = quoteLines();
  const tab = current && current.tab;
  bar.hidden = !lines.length || tab === 'quotes' || tab === 'manage';
  if (bar.hidden) return;
  const pcs = lines.reduce((s, l) => s + l.qty, 0);
  bar.innerHTML = `<span class="n">${lines.length}</span><span class="t">Quote · ${pcs} ${pcs === 1 ? 'pc' : 'pcs'}</span><span>${money(quoteTotal(lines))}</span>`;
}

onChange(what => {
  if (what === 'quote') updateQuoteBar();
  if (what === 'catalog' && (!current || !current.view.keepOnData)) route({ scroll: !current });
  if (what === 'session' && current && current.tab === 'manage' && current.view === manage) route({ scroll: false });
});

window.addEventListener('hashchange', () => { window.__plNavDepth++; route(); });

(async function boot() {
  viewEl.innerHTML = '<div class="page"><p class="muted">Loading prices…</p></div>';
  refreshSession().then(() => { if (current && (current.tab === 'manage' || current.tab === 'quotes')) route({ scroll: false }); });
  try {
    await loadCatalog();
  } catch {
    viewEl.innerHTML = '<div class="page"><div class="card"><p class="error">Could not load the price list.</p><p class="muted">Check your connection and refresh.</p></div></div>';
    return;
  }
  window.__plNavDepth = 0;
  if (!current) route();
})();
