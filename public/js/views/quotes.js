// Quotes: the quote being built (#/quotes) and saved quotes (#/quotes/saved).

import { state, setQty, setQuoteField, clearQuote, loadQuote, quoteLines, quoteTotal, tierName } from '../store.js';
import { tierSelect } from './common.js';
import { receiptLabel, showReceipt } from '../receipt.js';
import { localQuotes } from '../localQuotes.js';
import { esc, money, date, shortDate } from '../format.js';
import { settingsButton, toast, copyText, subLine } from '../ui.js';

export function render(el, params) {
  const saved = params.tab === 'saved';
  el.innerHTML = `
    <header class="hdr">
      <div class="hdr-row">${settingsButton}<h1>Quotes</h1></div>
      <nav class="tabs" aria-label="Quote views">
        <a href="#/quotes" ${saved ? '' : 'aria-current="page"'}>Current</a>
        <a href="#/quotes/saved" ${saved ? 'aria-current="page"' : ''}>Saved</a>
      </nav>
    </header>
    <div class="page" id="body"></div>`;
  const body = el.querySelector('#body');
  if (saved) renderSaved(body); else renderCurrent(body);
}

// ---------- current quote ----------

function quoteText(lines) {
  const q = state.quote;
  const out = [`*Quotation*${q.name ? ` for ${q.name}` : ''}`, `Date: ${date(new Date().toISOString())}`, ''];
  lines.forEach((l, i) => {
    const desc = subLine(l.p);
    out.push(`${i + 1}. ${l.p.name}${desc ? ` (${desc})` : ''}`);
    out.push(l.unit == null ? `    ${l.qty} × price on request` : `    ${l.qty} × ${money(l.unit)} = ${money(l.amount)}`);
  });
  out.push('', `*Total: ${money(quoteTotal(lines))}*`);
  return out.join('\n');
}

function saveLabel(quote) {
  const action = quote.savedId ? 'Save changes' : 'Save quote';
  const customer = quote.name.trim();
  return customer ? action + ' for ' + customer : action;
}

function renderCurrent(body) {
  const draw = () => {
    const q = state.quote;
    const lines = quoteLines();
    if (!lines.length) {
      body.innerHTML = `<div class="card empty">
        <div class="empty-icon"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5ZM14 3v5h5M9 12h6M9 16h4"/></svg></div>
        <h2 class="h2">Start a quote</h2>
        <p class="muted">Tap <b>+</b> on any product to add it.</p>
        <p style="margin:14px 0 0"><a class="btn primary" href="#/brand/all">Browse products</a></p>
        ${q.savedId ? '<p class="muted" style="margin-top:10px">Saved quotes are under <a href="#/quotes/saved">Saved</a>.</p>' : ''}
      </div>`;
      return;
    }
    const missing = lines.filter(l => l.unit == null).length;
    const pcs = lines.reduce((s, l) => s + l.qty, 0);
    body.innerHTML = `<section class="card" style="display:flex;flex-direction:column;gap:12px">
      ${q.savedId ? '<p class="muted">Editing a saved quote. “Save” updates it.</p>' : ''}
      <label class="field">Quote for
        <input id="qName" placeholder="Customer or shop name" maxlength="80" value="${esc(q.name)}">
      </label>
      ${tierSelect({ id: 'qTier', value: q.tier, label: 'Quote at', attr: 'data-quote-tier' })}
      <div>${lines.map(l => `<div class="q-line" data-id="${esc(l.p.id)}">
          <div style="flex:1;min-width:0">
            <div class="nm">${esc(l.p.name)}</div>
            ${l.p.attributes?.Code ? `<div class="sb">Code ${esc(l.p.attributes.Code)}</div>` : ''}
            <div class="sb">${l.unit == null ? '<span class="warn">No price for this tier</span>' : `${money(l.unit)} each`} · <button type="button" class="link-btn" data-remove>Remove</button></div>
          </div>
          <div class="stepper sm"><button type="button" data-d="-1" aria-label="Decrease">−</button><input type="number" inputmode="numeric" min="0" value="${l.qty}" aria-label="Quantity"><button type="button" data-d="1" aria-label="Increase">+</button></div>
          <div class="amt">${l.amount == null ? '—' : money(l.amount)}</div>
        </div>`).join('')}</div>
      ${missing ? `<p class="warn">${missing} item${missing === 1 ? ' has' : 's have'} no ${esc(tierName(q.tier).toLowerCase())} price and ${missing === 1 ? 'is' : 'are'} left out of the total.</p>` : ''}
      <div class="q-total"><span style="font-weight:600">Total · ${pcs} ${pcs === 1 ? 'pc' : 'pcs'}</span><b>${money(quoteTotal(lines))}</b></div>
      <button type="button" class="btn primary" id="receipt">${receiptLabel}</button>
      <div class="btn-row">
        <button type="button" class="btn" id="save">${esc(saveLabel(q))}</button>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" id="copy">Copy text</button>
        ${q.savedId ? '<button type="button" class="btn" id="saveNew">Save as new</button>' : ''}
        <button type="button" class="btn danger" id="clear">Clear</button>
      </div>
    </section>`;
  };
  draw();

  body.addEventListener('input', e => {
    if (e.target.id !== 'qName') return;
    setQuoteField('name', e.target.value);
    body.querySelector('#save').textContent = saveLabel(state.quote);
  });
  body.addEventListener('change', e => {
    if (e.target.matches('[data-quote-tier]')) { setQuoteField('tier', e.target.value); draw(); return; }
    const line = e.target.closest('.q-line');
    if (line && e.target.matches('input')) { setQty(line.dataset.id, Math.max(0, parseInt(e.target.value, 10) || 0)); draw(); }
  });
  body.addEventListener('click', async e => {
    const t = e.target;
    const line = t.closest('.q-line');
    if (line && t.closest('[data-remove]')) { setQty(line.dataset.id, 0); draw(); return; }
    if (line && t.closest('[data-d]')) { setQty(line.dataset.id, (state.quote.items[line.dataset.id] || 0) + Number(t.closest('[data-d]').dataset.d)); draw(); return; }
    if (t.id === 'receipt') return showReceipt(body, quoteLines(), state.quote.name);
    if (t.id === 'copy') return copyText(quoteText(quoteLines()));
    if (t.id === 'clear') {
      if (t.dataset.armed) { clearQuote(); draw(); return; }
      t.dataset.armed = '1'; t.textContent = 'Tap again to clear';
      setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = 'Clear'; } }, 3000);
      return;
    }
    if (t.id === 'save' || t.id === 'saveNew') {
      const q = state.quote;
      const payload = { name: q.name, tier: q.tier, items: Object.entries(q.items).map(([productId, qty]) => ({ productId, qty })) };
      try {
        const res = t.id === 'save' && q.savedId ? localQuotes.update(q.savedId, payload) : localQuotes.create(payload);
        if (!res) { setQuoteField('savedId', null); toast('That saved quote was deleted. Tap Save again to save it as new.'); draw(); return; }
        setQuoteField('savedId', res.id);
        toast('Quote saved on this device');
        draw();
      } catch (err) { toast(err.message); }
    }
  });
}

// ---------- saved quotes ----------

function renderSaved(body) {
  const items = localQuotes.list();
  if (!items.length) {
    body.innerHTML = '<div class="card empty"><p style="margin:0;font-weight:700;color:var(--ink)">No saved quotes yet</p><p class="muted">Build a quote and tap “Save quote”. Quotes are saved on this device only.</p></div>';
    return;
  }
  body.innerHTML = `<ul class="list">${items.map(q => {
    const changed = q.lines.filter(l => { const p = state.productById.get(l.productId); return p && p.price[q.tier] !== l.unitPrice; }).length;
    const gone = q.lines.filter(l => !state.productById.has(l.productId)).length;
    return `<li class="card saved-row" data-id="${esc(q.id)}">
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:14px">${esc(q.name || 'Untitled quote')}</div>
        <div class="muted" style="font-size:12px">${esc(shortDate(q.updatedAt.slice(0, 10)))} · ${q.lines.length} item${q.lines.length === 1 ? '' : 's'} · ${esc(tierName(q.tier))} rates · ${money(q.total)}</div>
        ${changed ? `<div class="warn" style="margin-top:2px">${changed} price${changed === 1 ? '' : 's'} changed since</div>` : ''}
        ${gone ? `<div class="warn" style="margin-top:2px">${gone} product${gone === 1 ? '' : 's'} no longer listed</div>` : ''}
      </div>
      <button type="button" class="btn" data-open style="min-height:40px">Open</button>
      <button type="button" class="btn danger" data-del style="min-height:40px;padding:0 12px" aria-label="Delete quote">Delete</button>
    </li>`;
  }).join('')}</ul>
  <p class="muted" style="font-size:12px;margin-top:8px">Saved on this device only. Clearing the browser’s data deletes them.</p>`;

  body.addEventListener('click', async e => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    const q = items.find(x => x.id === row.dataset.id);
    if (e.target.closest('[data-open]')) {
      loadQuote(q);
      toast('Opened with today’s prices');
      location.hash = '#/quotes';
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = 'Sure?'; return; }
      try { localQuotes.delete(q.id); if (state.quote.savedId === q.id) setQuoteField('savedId', null); row.remove(); toast('Deleted'); }
      catch (err) { toast(err.message); }
    }
  });
}
