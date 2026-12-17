// App state: the catalog (cached for instant/offline start), the quote being built,
// display preferences and the login session.

import { api, token, request } from './api.js';
import { categoryOf } from './categories.js';
import { subgroups } from './catalogGroups.js';
import { setCurrency, norm } from './format.js';

const CACHE_KEY = 'pl.catalog.v3';
const QUOTE_KEY = 'pl.quote.v2';
const PREF_KEY = 'pl.prefs.v2';

// The rates, in order. The server sends the same list with the catalog.
export const DEFAULT_TIERS = [
  { id: 'customer', name: 'Customer' },
  { id: 'retailer', name: 'Retailer' },
  { id: 'distributor', name: 'Distributor' },
  { id: 'premium', name: 'Premium Distributor' },
];
const TIER_IDS = DEFAULT_TIERS.map(t => t.id);
const validTier = t => (TIER_IDS.includes(t) ? t : 'customer');

const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = what => listeners.forEach(fn => fn(what));

const storage = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota / private mode */ } },
};

export const state = {
  catalog: null,
  brandById: new Map(),
  subById: new Map(),
  productById: new Map(),
  index: [],
  offline: false,
  session: { editingEnabled: false, authenticated: false },
  costs: {}, // DLP by product id: loaded only after unlocking with the PIN, never cached
  prefs: { tier: 'customer', ...(storage.get(PREF_KEY) || {}) },
  quote: { name: '', tier: 'customer', items: {}, savedId: null, ...(storage.get(QUOTE_KEY) || {}) },
};
state.prefs.tier = validTier(state.prefs.tier);
state.quote.tier = validTier(state.quote.tier); // older quotes may say "partner"

export const tiers = () => (state.catalog && state.catalog.tiers) || DEFAULT_TIERS;
export const tierName = id => (tiers().find(t => t.id === id) || { name: id }).name;

// ---------- catalog ----------

function apply(data) {
  state.catalog = data;
  setCurrency(data.meta.currency);
  state.brandById = new Map(data.brands.map(b => [b.id, b]));
  state.subById = new Map(data.subBrands.map(s => [s.id, s]));
  state.productById = new Map(data.products.map(p => [p.id, p]));
  state.index = data.products.map(p => {
    const sb = state.subById.get(p.subBrandId);
    const b = sb && state.brandById.get(sb.brandId);
    const labels = subgroups(p, sb).map(group => group?.name || group);
    const hay = norm([...labels, p.name, p.sku, p.category, p.spec, p.unit, ...(p.tags || []), ...Object.values(p.attributes || {}),
      b && b.name, sb && sb.name].filter(Boolean).join(' '));
    return { product: p, category: categoryOf(p, sb), brandId: sb && sb.brandId, hay, compact: hay.replace(/\s+/g, '') };
  });
  for (const id of Object.keys(state.quote.items)) if (!state.productById.has(id)) delete state.quote.items[id];
}

export async function loadCatalog({ force = false } = {}) {
  const cached = storage.get(CACHE_KEY);
  if (!state.catalog && cached && cached.data) { apply(cached.data); emit('catalog'); }
  try {
    const headers = !force && cached && cached.etag ? { 'If-None-Match': cached.etag } : {};
    const res = await request('/api/catalog', { headers, raw: true });
    if (res.status === 304) { state.offline = false; return; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    storage.set(CACHE_KEY, { etag: res.headers.get('ETag'), data });
    state.offline = false;
    apply(data);
    emit('catalog');
  } catch (err) {
    state.offline = true;
    if (!state.catalog) throw err;
    emit('offline');
  }
}

export function brandOf(p) {
  const sb = state.subById.get(p.subBrandId);
  return { sub: sb, brand: sb && state.brandById.get(sb.brandId) };
}

// ---------- search ----------

export function search(q, { brandId, subBrandId, category } = {}) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  const results = state.index
    .filter(r => (!brandId || r.brandId === brandId) && (!subBrandId || r.product.subBrandId === subBrandId)
      && (!category || r.category === category)
      && terms.every(t => r.hay.includes(t) || r.compact.includes(t)))
    .map(r => r.product);
  if (terms.length) {
    // Whole-word matches first ("9w" before "2.9w"), then matches in the name.
    const score = p => {
      const words = norm(`${p.name} ${p.spec || ''}`).split(/[\s/(),*+-]+/);
      const name = norm(p.name);
      return terms.reduce((s, t) => s + (words.includes(t) ? 2 : words.some(w => w.startsWith(t)) ? 1 : 0) + (name.includes(t) ? 1 : 0), 0);
    };
    const scored = new Map(results.map(p => [p, score(p)]));
    results.sort((a, b) => scored.get(b) - scored.get(a));
  }
  return results;
}

// Keep recent products on this device and ignore retired product IDs.
export function recentProducts() {
  const ids = storage.get('pl.recent');
  return Array.isArray(ids) ? ids.map(id => state.productById.get(id)).filter(Boolean) : [];
}
export function rememberProduct(id) {
  const previous = recentProducts().map(p => p.id).filter(other => other !== id);
  storage.set('pl.recent', [id, ...previous].slice(0, 5));
}

// ---------- prefs ----------

/** The rate the price list shows (Customer, Retailer, Distributor, Premium Distributor). */
export function setTier(tier) {
  state.prefs.tier = validTier(tier);
  storage.set(PREF_KEY, state.prefs);
  emit('prefs');
}

// ---------- quote draft ----------

function saveQuote() { storage.set(QUOTE_KEY, state.quote); emit('quote'); }

export function setQty(id, qty) {
  // A new quote starts at the rate the price list is showing.
  if (qty > 0 && !Object.keys(state.quote.items).length && !state.quote.savedId) state.quote.tier = state.prefs.tier;
  if (qty > 0) state.quote.items[id] = Math.min(100000, Math.floor(qty)); else delete state.quote.items[id];
  saveQuote();
}
export const addQty = (id, n = 1) => setQty(id, (state.quote.items[id] || 0) + n);
export function setQuoteField(k, v) { state.quote[k] = v; saveQuote(); }
export function clearQuote() { state.quote = { name: '', tier: state.quote.tier, items: {}, savedId: null }; saveQuote(); }
export function loadQuote(q) {
  state.quote = { name: q.name || '', tier: validTier(q.tier), items: {}, savedId: q.id };
  for (const l of q.lines) if (state.productById.has(l.productId)) state.quote.items[l.productId] = l.qty;
  saveQuote();
}

export function quoteLines(tier = state.quote.tier) {
  return Object.entries(state.quote.items)
    .map(([id, qty]) => ({ p: state.productById.get(id), qty }))
    .filter(l => l.p)
    .map(l => ({ ...l, unit: l.p.price[tier], amount: l.p.price[tier] == null ? null : l.p.price[tier] * l.qty }));
}
export const quoteTotal = lines => lines.reduce((s, l) => s + (l.amount || 0), 0);

// ---------- session ----------

export async function refreshSession() {
  try { state.session = await api.session(); }
  catch { state.session = { editingEnabled: false, authenticated: false, unknown: true }; }
  if (!state.session.authenticated) token.clear();
  return state.session;
}

// Cost prices stay in this tab only, independently of the editing session.
let lockTimer;
export async function unlockCosts(pin) {
  const { costs } = await api.costs(pin);
  if (!costs || !Object.keys(costs).length) throw new Error('No DLP prices available.');
  state.costs = costs;
  clearTimeout(lockTimer);
  lockTimer = setTimeout(lockCosts, 15 * 60 * 1000);
  emit('costs');
}

export function lockCosts() {
  clearTimeout(lockTimer);
  state.costs = {};
  emit('costs');
}

export async function login(pin) {
  const t = await api.login(pin);
  token.set(t);
  state.session = { ...state.session, authenticated: true };
  emit('session');
}

export function logout() {
  token.clear();
  state.session = { ...state.session, authenticated: false };
  emit('session');
  lockCosts();
}
