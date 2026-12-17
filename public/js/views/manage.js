// Manage: unlock with PIN, find any product (hidden ones too) to edit,
// rate discounts (defaults and per product line), download / upload the master sheet.

import { state, logout, loadCatalog, tiers, lockCosts, search } from '../store.js';
import { api } from '../api.js';
import { esc, norm, money, shortDate, todayIso } from '../format.js';
import { settingsButton, icon, toast, requirePin, requireDlpPin, renderList, productRow, pctOff } from '../ui.js';

export const keepOnData = true; // keep the import result on screen when the catalog refreshes

let adminCache = null;
export async function adminProducts({ fresh = false } = {}) {
  if (!adminCache || fresh) adminCache = (await api.adminProducts()).items;
  return adminCache;
}
export const forgetAdminCache = () => { adminCache = null; };

const RATE_TIERS = () => tiers().filter(t => t.id !== 'customer');

/** Read-only table of the discounts in effect, for when editing is off. */
function discountsTable() {
  const { subBrands, brands, meta } = state.catalog;
  const d = meta.tierDiscounts || {};
  const SHORT = { retailer: 'Retail', distributor: 'Dist.', premium: 'Prem.' };
  const head = RATE_TIERS().map(t => `<th title="${esc(t.name)}">${esc(SHORT[t.id] || t.name)}</th>`).join('');
  const rows = brands.flatMap(b => subBrands.filter(s => s.brandId === b.id).map(s => {
    const products = state.catalog.products.filter(p => p.subBrandId === s.id);
    if (products.length && products.every(p => RATE_TIERS().every(t => p.fixedRates?.[t.id] != null))) {
      return `<tr><td>${esc(b.name)} · ${esc(s.name)}</td><td colspan="3" class="fixed-label">Sheet rates</td></tr>`;
    }
    const own = s.tierDiscounts || {};
    return `<tr><td>${esc(b.name)} · ${esc(s.name)}</td>${RATE_TIERS().map(t => `<td${own[t.id] != null ? ' class="own"' : ''}>${esc(pctOff(own[t.id] ?? d[t.id]))}</td>`).join('')}</tr>`;
  }));
  return `<section class="card" style="display:flex;flex-direction:column;gap:10px">
    <h2 class="h2" style="font-size:18px">Rate discounts</h2>
    <p class="muted">Discounts apply to the customer price unless the sheet provides a fixed rate. Defaults are ${RATE_TIERS().map(t => `${esc(t.name)} ${esc(pctOff(d[t.id]))}`).join(' · ')}. <b>Bold</b> = the line's own value.</p>
    <div class="table-wrap"><table class="dtable"><thead><tr><th>Product line</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>
  </section>`;
}

// Refresh only this panel so locking costs never discards pending edits or imports.
export function refreshDlp(el) {
  const panel = el.querySelector('#dlpPanel');
  if (!panel) return;
  const available = p => state.costs[p.id] > 0;
  const unlocked = Object.keys(state.costs).length > 0;
  const total = unlocked ? state.catalog.products.filter(available).length : 0;
  panel.innerHTML = `<h2 class="h2">Landing prices (DLP)</h2>
    <p class="muted">${unlocked
      ? `${total} products with recorded costs. Prices lock automatically after 15 minutes.`
      : 'Use your 10-digit DLP PIN to view costs and markup for 15 minutes. Editing stays separate.'}</p>
    <button type="button" class="btn ${unlocked ? '' : 'primary'}" id="dlpAccess">${unlocked ? 'Hide' : 'Show'} DLP prices</button>
    ${unlocked ? `<label class="search">${icon.search}
      <input id="dlpSearch" type="search" placeholder="Search items with DLP" aria-label="Search items with DLP" autocomplete="off">
    </label><ul class="list" id="dlpList"></ul>` : ''}`;
  panel.querySelector('#dlpAccess').addEventListener('click', () => {
    if (unlocked) lockCosts();
    else requireDlpPin();
  });
  if (!unlocked) return;
  const input = panel.querySelector('#dlpSearch');
  const draw = () => renderList(panel.querySelector('#dlpList'), search(input.value).filter(available), {
    context: true, showAdd: false, emptyText: 'No matching items with a recorded landing price.',
  });
  input.addEventListener('input', draw);
  draw();
  el.querySelector('#find')?.dispatchEvent(new Event('input'));
}

export function render(el, params = {}) {
  el.innerHTML = `<header class="hdr"><div class="hdr-row">${settingsButton}<h1>Manage</h1>
    ${state.session.authenticated ? `<span class="sub" style="display:flex;gap:4px;align-items:center">${icon.lock} Unlocked</span>` : ''}</div></header>
    <div class="page">
      <section id="dlpPanel" class="card section"></section>
      <div class="section" id="body"></div>
    </div>`;
  refreshDlp(el);
  const body = el.querySelector('#body');

  if (!state.session.editingEnabled) {
    body.innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:8px">
      <strong class="lock-title">${icon.lock} Price editing is off</strong>
      <p class="muted">${esc(state.session.editingNote || 'Set ADMIN_PIN on the server to edit prices from here.')}</p>
      <details class="setup"><summary>How to enable editing</summary><p class="muted">On Netlify: Project configuration → Environment variables, then redeploy. Running it yourself: <code>ADMIN_PIN=482913 npm start</code>.</p>
      <p class="muted">Without a PIN you can still change the discounts in <code>data/catalog.json</code> (see the README).</p></details></div>
      ${discountsTable()}`;
    return;
  }
  if (!state.session.authenticated) {
    body.innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:10px">
      <strong>Price editing is locked</strong><p class="muted">Use your admin PIN to edit prices and discounts.</p>
      <button type="button" class="btn primary" id="unlock">Unlock editing</button></div>`;
    body.insertAdjacentHTML('beforeend', discountsTable());
    body.querySelector('#unlock').addEventListener('click', async () => { if (await requirePin()) render(el, params); });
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

    <section class="card" style="display:flex;flex-direction:column;gap:12px" id="rates">
      <h2 class="h2" style="font-size:18px">Rate discounts</h2>
      <p class="muted">% off the customer price. Fixed sheet rates take priority over discounts.</p>
      <strong style="font-size:14px">Defaults (every product line)</strong>
      <div class="grid3" id="defInputs"></div>
      <button type="button" class="btn blue" id="defSave">Save defaults</button>
      <hr class="sep">
      <strong style="font-size:14px">One product line</strong>
      <label class="field">Brand<select id="dBrand">${brands.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label>
      <label class="field">Product line<select id="dSub"></select></label>
      <div class="grid3" id="lineInputs"></div>
      <p class="muted" id="dHint"></p>
      <div class="btn-row">
        <button type="button" class="btn" id="lineReset">Use defaults</button>
        <button type="button" class="btn blue" id="lineSave">Save for this line</button>
      </div>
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
      && terms.every(t => norm(`${p.name} ${p.attributes?.Code || ''} ${p.sku} ${p.spec || ''} ${p.category || ''}`).includes(t))).slice(0, 60);
    found.innerHTML = hits.length
      ? hits.map(p => productRow(p, { href: `#/edit/${encodeURIComponent(p.id)}`, showAdd: false, context: true })).join('')
      : '<li class="empty">No products found.</li>';
  };
  find.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runFind, 120); });
  onlyHidden.addEventListener('change', runFind);

  // ---- rate discounts ----
  const defaults = () => state.catalog.meta.tierDiscounts || {};
  const inputs = (prefix, values, placeholders) => RATE_TIERS().map(t => `<label class="field">${esc(t.name)} (%)
      <input id="${prefix}-${esc(t.id)}" type="number" inputmode="decimal" min="0" max="100" step="0.5"
        value="${values[t.id] ?? ''}" placeholder="${placeholders ? esc(pctOff(placeholders[t.id])) : ''}"></label>`).join('');
  const read = (prefix, allowEmpty) => {
    const out = {};
    for (const t of RATE_TIERS()) {
      const v = body.querySelector(`#${prefix}-${t.id}`).value.trim();
      if (v === '') { if (!allowEmpty) throw new Error(`Enter a ${t.name} discount`); out[t.id] = null; continue; }
      const n = Number(v);
      if (!(n >= 0 && n <= 100)) throw new Error(`${t.name} discount must be between 0 and 100`);
      out[t.id] = n;
    }
    return out;
  };
  const save = async (btn, payload, msg) => {
    btn.disabled = true;
    try {
      await api.tierDiscounts(payload);
      forgetAdminCache();
      await loadCatalog({ force: true });
      toast(msg);
      drawRates();
    } catch (err) { toast(err.message); }
    btn.disabled = false;
  };

  const dBrand = body.querySelector('#dBrand'), dSub = body.querySelector('#dSub'), dHint = body.querySelector('#dHint');
  const startLine = params.line && state.subById.get(params.line);
  if (startLine) dBrand.value = startLine.brandId;
  const fillSubs = keep => {
    dSub.innerHTML = state.catalog.subBrands.filter(s => s.brandId === dBrand.value)
      .map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    if (keep && state.subById.has(keep) && state.subById.get(keep).brandId === dBrand.value) dSub.value = keep;
    drawLine();
  };
  const drawLine = () => {
    const sub = state.subById.get(dSub.value);
    body.querySelector('#lineInputs').innerHTML = inputs('ln', (sub && sub.tierDiscounts) || {}, defaults());
    const items = state.catalog.products.filter(p => p.subBrandId === dSub.value);
    const ex = items[0];
    dHint.textContent = `${items.length} product${items.length === 1 ? '' : 's'}. Leave a box empty to use the default.`
      + (ex ? ` Example: ${ex.name}, customer ${money(ex.price.customer)} → ${RATE_TIERS().map(t => `${t.name} ${money(ex.price[t.id])}`).join(', ')}.` : '');
  };
  const drawRates = () => {
    body.querySelector('#defInputs').innerHTML = inputs('df', defaults());
    fillSubs(dSub.value);
  };
  dBrand.addEventListener('change', () => fillSubs());
  dSub.addEventListener('change', drawLine);
  drawRates();
  if (startLine) { dSub.value = startLine.id; drawLine(); setTimeout(() => body.querySelector('#rates').scrollIntoView({ block: 'start' }), 50); }

  body.querySelector('#defSave').addEventListener('click', e => {
    let discounts;
    try { discounts = read('df', false); } catch (err) { toast(err.message); return; }
    save(e.target, { discounts }, 'Default discounts saved');
  });
  body.querySelector('#lineSave').addEventListener('click', e => {
    let discounts;
    try { discounts = read('ln', true); } catch (err) { toast(err.message); return; }
    save(e.target, { subBrandId: dSub.value, discounts }, `Saved for ${state.subById.get(dSub.value).name}`);
  });
  body.querySelector('#lineReset').addEventListener('click', e => {
    const discounts = Object.fromEntries(RATE_TIERS().map(t => [t.id, null]));
    save(e.target, { subBrandId: dSub.value, discounts }, `${state.subById.get(dSub.value).name} now uses the defaults`);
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

  body.querySelector('#lock').addEventListener('click', () => { logout(); forgetAdminCache(); render(el, params); toast('Locked'); });
}
