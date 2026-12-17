// Thin wrapper over fetch for the JSON API. Adds the login token when we have one.

const TOKEN_KEY = 'pl.token.v1';

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export const token = {
  get() {
    try {
      const t = JSON.parse(localStorage.getItem(TOKEN_KEY));
      return t && t.expiresAt > Date.now() ? t.token : null;
    } catch { return null; }
  },
  set(t) { try { localStorage.setItem(TOKEN_KEY, JSON.stringify(t)); } catch { /* private mode */ } },
  clear() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

export async function request(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const h = { ...headers };
  const t = path === '/api/dlp' ? null : token.get();
  if (t) h.Authorization = `Bearer ${t}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return res;
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* empty or not JSON */ }
  if (!res.ok) {
    if (res.status === 401 && t) token.clear();
    throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export const api = {
  session: () => request('/api/session'),
  login: pin => request('/api/login', { method: 'POST', body: { pin } }),
  adminProducts: () => request('/api/admin/products'),
  costs: pin => request('/api/dlp', { method: 'POST', body: { pin } }),
  updateProduct: (id, patch) => request(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  tierDiscounts: body => request('/api/admin/tier-discounts', { method: 'PUT', body }),
  pricesCsv: () => request('/api/admin/prices.csv', { raw: true }),
  importSheet: (csv, dryRun) => request('/api/admin/import', { method: 'POST', body: { csv, dryRun } }),
  quotes: () => request('/api/quotes'),
  createQuote: q => request('/api/quotes', { method: 'POST', body: q }),
  updateQuote: (id, q) => request(`/api/quotes/${id}`, { method: 'PUT', body: q }),
  deleteQuote: id => request(`/api/quotes/${id}`, { method: 'DELETE' }),
};
