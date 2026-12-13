// Small formatting helpers shared by every screen.

let whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
let dec = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function setCurrency(code = 'INR') {
  whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, maximumFractionDigits: 0 });
  dec = new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** ₹1,234 for whole amounts, ₹37.50 otherwise, — for missing. */
export function money(n, { forceDecimals = false } = {}) {
  if (n == null || Number.isNaN(n)) return '—';
  const r = Math.round(n * 100) / 100;
  return !forceDecimals && Number.isInteger(r) ? whole.format(r) : dec.format(r);
}

export function pct(from, to) {
  if (from == null || to == null || from === 0) return null;
  return (to / from - 1) * 100;
}

export function pctLabel(p) {
  if (p == null) return '';
  const a = Math.abs(p);
  const s = a >= 10 || Number.isInteger(Math.round(a * 10) / 10) ? Math.round(a) : a.toFixed(1);
  return `${p > 0 ? '+' : '−'}${s}%`;
}

export function date(iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', opts);
}

export const shortDate = iso => date(iso, { day: 'numeric', month: 'short' });

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function initials(text) {
  return String(text || '').split(/[\s-]+/).filter(w => /^[a-z]/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '•';
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
