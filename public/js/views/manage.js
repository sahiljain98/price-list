// Manage: unlock with PIN, find any product (hidden ones too) to edit,
// set a discount for a whole product line, download the master sheet.

import { state, logout, loadCatalog } from '../store.js';
import { api } from '../api.js';
import { esc, norm, money, shortDate, todayIso } from '../format.js';
import { icon, toast, requirePin, productRow } from '../ui.js';

export const keepOnData = true; // keep the import result on screen when the catalog refreshes

let adminCache = null;
export async function adminProducts({ fresh = false } = {}) {
  if (!adminCache || fresh) adminCache = (await api.adminProducts()).items;
  return adminCache;
}
export const forgetAdminCache = () => { adminCache = null; };

export function render(el) {
  el.innerHTML = `<header class="hdr"><div class="hdr-row"><h1>Manage</h1>
    ${state.session.authenticated ? `<span class="sub" style="display:flex;gap:4px;align-items:center">${icon.lock} Unlocked</span>` : ''}</div></header>
    <div class="page" id="body"></div>`;
  const body = el.querySelector('#body');

  if (!state.session.editingEnabled) {
    body.innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:8px">
      <strong>Editing is turned off</strong>
      <p class="muted">${esc(state.session.editingNote || 'Set ADMIN_PIN on the server to edit prices and save quotes from here.')}</p>
      <p class="muted">On Netlify: Project configuration → Environment variables, then redeploy. Running it yourself: <code>ADMIN_PIN=482913 npm start</code>.</p></div>`;
    return;
  }
  if (!state.session.authenticated) {
    body.innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:10px">
      <strong>Locked</strong><p class="muted">Unlock with your PIN to edit prices, discounts and saved quotes.</p>
      <button type="button" class="btn primary" id="unlock">Unlock</button></div>`;
    body.querySelector('#unlock').addEventListener('click', async () => { if (await requirePin()) render(el); });
    return;
  }

  const brands = state.catalog.brands;
  body.innerHTML = `
    <section class="section">
      <h2 class="h2">Edit a product</h2>
      <label class="search" style="border:1px solid var(--line-strong)">${icon.search}
        <input id="find" type="search" placeholder="Search, including hidden products" aria-label="Find a product to edit" autocomplete="off">
      </label>
      <label class="check" style="min-height:32px;font-size:13px">Only hidden products <input type="checkbox" id="onlyHidden"></label>
      <ul class="list" id="found"><li class="muted">Type to search.</li></ul>
    </section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px">
      <h2 class="h2" style="font-size:18px">Discount for a product line</h2>
      <p class="muted">Sets the partner discount % on every product in the line. Products can still be changed one by one afterwards.</p>
      <label class="field">Brand<select id="dBrand">${brands.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label>
      <label class="field">Product line<select id="dSub"></select></label>
      <label class="field">Category<select id="dCat"></select></label>
      <div class="grid2">
        <label class="field">Partner discount (%)<input id="dPct" type="number" inputmode="decimal" min="0" max="100" step="0.5" placeholder="e.g. 10"></label>
        <button type="button" class="btn blue" id="dApply">Apply</button>
      </div>
      <p class="muted" id="dHint"></p>
    </section>

    <section class="card" style="display:flex;flex-direction:column;gap:10px">
      <h2 class="h2" style="font-size:18px">Spreadsheet</h2>
      <p class="muted">The price list itself is the master copy. To bulk-edit in Excel, download the sheet, change it,
        save as <b>CSV UTF-8</b> and upload it. You'll see what changes before anything is saved. A supplier sheet with only
        some products is fine: products not in the sheet stay as they are.</p>
      <div class="btn-row">
        <button type="button" class="btn" id="csv">Download sheet</button>
        <label class="btn" style="cursor:pointer">Upload sheet<input type="file" id="upload" accept=".csv,text/csv" hidden></label>
      </div>
      <div id="importBox" hidden></div>
    </section>

    <div class="btn-row"><button type="button" class="btn danger" id="lock">Lock</button></div>
    </section>`;

  // ---- find ----
  const find = body.querySelector('#find');
  const onlyHidden = body.querySelector('#onlyHidden');
  const found = body.querySelector('#found');
  let timer;
  const runFind = async () => {
    const q = norm(find.value).trim();
    if (!q && !onlyHidden.checked) { found.innerHTML = '<li class="muted">Type to search.</li>'; return; }
    let all;
    try { all = await adminProducts(); } catch (err) { found.innerHTML = `<li class="error">${esc(err.message)}</li>`; return; }
    const terms = q.split(/\s+/).filter(Boolean);
    const hits = all.filter(p => (!onlyHidden.checked || p.active === false)
      && terms.every(t => norm(`${p.name} ${p.sku} ${p.spec || ''} ${p.category || ''}`).includes(t))).slice(0, 60);
    found.innerHTML = hits.length
      ? hits.map(p => productRow(p, { href: `#/edit/${encodeURIComponent(p.id)}`, showAdd: false, context: true })).join('')
      : '<li class="empty">No products found.</li>';
  };
  find.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runFind, 120); });
  onlyHidden.addEventListener('change', runFind);

  // ---- line discount ----
  const dBrand = body.querySelector('#dBrand'), dSub = body.querySelector('#dSub'), dCat = body.querySelector('#dCat');
  const dPct = body.querySelector('#dPct'), dHint = body.querySelector('#dHint');
  const fillSubs = () => {
    dSub.innerHTML = state.catalog.subBrands.filter(s => s.brandId === dBrand.value)
      .map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    fillCats();
  };
  const fillCats = () => {
    const cats = [...new Set(state.catalog.products.filter(p => p.subBrandId === dSub.value).map(p => p.category).filter(Boolean))];
    dCat.innerHTML = `<option value="">All categories</option>${cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}`;
    hint();
  };
  const hint = () => {
    const n = state.catalog.products.filter(p => p.subBrandId === dSub.value && (!dCat.value || p.category === dCat.value)).length;
    dHint.textContent = `${n} product${n === 1 ? '' : 's'} will get this discount.`;
  };
  dBrand.addEventListener('change', fillSubs);
  dSub.addEventListener('change', fillCats);
  dCat.addEventListener('change', hint);
  fillSubs();
  body.querySelector('#dApply').addEventListener('click', async e => {
    const v = dPct.value.trim();
    if (v === '' || Number(v) < 0 || Number(v) > 100) { toast('Enter a discount between 0 and 100'); dPct.focus(); return; }
    e.target.disabled = true;
    try {
      const r = await api.lineDiscount({ subBrandId: dSub.value, category: dCat.value || undefined, partnerDiscountPct: Number(v) });
      toast(`${r.updated} products now ${Number(v)}% off for partners`);
      forgetAdminCache();
      await loadCatalog({ force: true });
    } catch (err) { toast(err.message); }
    e.target.disabled = false;
  });

  // ---- spreadsheet download / upload ----
  body.querySelector('#csv').addEventListener('click', async () => {
    try {
      const res = await api.pricesCsv();
      if (!res.ok) throw new Error(res.status === 401 ? 'Please unlock again' : `Download failed (${res.status})`);
      const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'prices.csv';
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) { toast(err.message); }
  });

  const box = body.querySelector('#importBox');
  let pendingCsv = null;
  body.querySelector('#upload').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast('That file is too big (8 MB max)'); return; }
    pendingCsv = await file.text();
    box.hidden = false;
    box.innerHTML = '<p class="muted">Checking the sheet…</p>';
    try { showPreview(file.name, await api.importSheet(pendingCsv, true)); }
    catch (err) { box.innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  });

  function showPreview(fileName, r) {
    const s = r.summary;
    if (!r.ok) {
      box.innerHTML = `<div class="card check-card"><div class="title">Nothing was saved: fix these in the sheet and upload again</div>
        ${r.errors.map(x => `<div style="font-size:13px">${esc(x)}</div>`).join('')}
        ${r.errorCount > r.errors.length ? `<p class="muted">…and ${r.errorCount - r.errors.length} more</p>` : ''}</div>`;
      return;
    }
    const nothing = !s.added && !s.updated && !s.newLines.length;
    box.innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:8px;border-color:var(--partner)">
      <strong style="font-size:14px">${esc(fileName)}</strong>
      <div style="font-size:14px">${s.rows} rows · <b>${s.added}</b> new · <b>${s.updated}</b> updated (${s.priceChanges} price change${s.priceChanges === 1 ? '' : 's'}) · ${s.unchanged} unchanged</div>
      ${s.newBrands.length ? `<div class="muted">New brands: ${esc(s.newBrands.join(', '))}</div>` : ''}
      ${s.newLines.length ? `<div class="muted">New product lines: ${esc(s.newLines.join(', '))}</div>` : ''}
      ${s.examples.length ? `<div style="display:flex;flex-direction:column;gap:4px">${s.examples.map(x => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px">
        <span>${esc(x.name)}</span><span style="white-space:nowrap">${x.isNew ? `<span class="tag-new">New</span> ${money(x.to)}` : x.from !== x.to ? `${money(x.from)} → <b>${money(x.to)}</b>` : 'details changed'}${x.effectiveFrom > todayIso() && x.from !== x.to ? ` <span class="muted">from ${esc(shortDate(x.effectiveFrom))}</span>` : ''}</span></div>`).join('')}
        ${s.added + s.updated > s.examples.length ? `<span class="muted">…and ${s.added + s.updated - s.examples.length} more</span>` : ''}</div>` : ''}
      ${nothing ? '<p class="muted">Everything already matches. Nothing to save.</p>' : `<div class="btn-row">
        <button type="button" class="btn" id="impCancel">Cancel</button>
        <button type="button" class="btn primary" id="impApply">Save ${s.added + s.updated} change${s.added + s.updated === 1 ? '' : 's'}</button></div>`}
    </div>`;
    box.querySelector('#impCancel')?.addEventListener('click', () => { pendingCsv = null; box.hidden = true; });
    box.querySelector('#impApply')?.addEventListener('click', async ev => {
      ev.target.disabled = true;
      try {
        const res = await api.importSheet(pendingCsv, false);
        if (!res.ok) { showPreview(fileName, res); return; }
        pendingCsv = null;
        forgetAdminCache();
        await loadCatalog({ force: true });
        box.innerHTML = `<p style="margin:0;font-weight:600;color:var(--down)">Saved: ${res.summary.added} new, ${res.summary.updated} updated.</p>`;
        toast('Sheet imported');
      } catch (err) { ev.target.disabled = false; toast(err.message); }
    });
  }

  body.querySelector('#lock').addEventListener('click', () => { logout(); forgetAdminCache(); render(el); toast('Locked'); });
}
