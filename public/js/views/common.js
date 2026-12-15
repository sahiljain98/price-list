// Bits several screens share: the rate dropdown and "+" buttons.

import { state, setTier, tiers, tierName, setQty, rememberProduct } from '../store.js';
import { esc } from '../format.js';
import { quoteControls, toast } from '../ui.js';

/** The rate dropdown. Every price on the screen follows it; the choice is remembered. */
export function tierSelect({ id = 'tierPick', value = state.prefs.tier, label = 'Rate', attr = 'data-tier-select' } = {}) {
  return `<label class="tier-pick" for="${esc(id)}"><span>${esc(label)}</span>
    <select id="${esc(id)}" ${attr}>${tiers().map(t => `<option value="${esc(t.id)}" ${t.id === value ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
  </label>`;
}

/** Keep the selected row editable without rebuilding the surrounding list. */
export function bindAdd(root) {
  root.addEventListener('click', e => {
    const button = e.target.closest('[data-add], [data-minus], [data-remove]');
    if (!button) return;
    const { add, minus, remove } = button.dataset;
    const id = add ?? minus ?? remove;
    const qty = state.quote.items[id] || 0;
    setQty(id, remove ? 0 : qty + (add ? 1 : -1));
    const row = button.closest('.row');
    const controls = button.closest('.quote-controls') || button;
    controls.outerHTML = quoteControls(state.productById.get(id));
    const selected = state.quote.items[id];
    row.querySelector(minus && selected ? '[data-minus], [data-remove]' : '[data-add]').focus({ preventScroll: true });
    toast(selected ? '' : 'Removed from quote');
    if (selected && !qty) {
      rememberProduct(id);
      // Make room for the newly visible quote bar on small screens.
      const bottom = row.getBoundingClientRect().bottom;
      const edge = document.querySelector('#quoteBar').getBoundingClientRect().top - 8;
      if (bottom > edge) window.scrollBy(0, bottom - edge);
    }
  });
}

export function rateButton() {
  return `<button type="button" id="globalRate" aria-haspopup="dialog" aria-label="Change rate, ${esc(tierName(state.prefs.tier))}">
    <span>${esc(tierName(state.prefs.tier))}</span><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`;
}

export function bindRateSheet(root, redraw) {
  const trigger = root.querySelector('#globalRate');
  const sheet = document.getElementById('rateSheet');
  trigger.onclick = () => {
    sheet.innerHTML = `<div class="sheet-top"><h2 id="rateTitle">Choose a rate</h2>
      <button type="button" aria-label="Close" data-close>×</button></div>
      ${tiers().map(t => `<button type="button" data-tier="${esc(t.id)}" aria-pressed="${state.prefs.tier === t.id}">
        ${esc(t.name)}<span aria-hidden="true">${state.prefs.tier === t.id ? '✓' : ''}</span></button>`).join('')}`;
    sheet.onclick = e => {
      const choice = e.target.closest('[data-tier]');
      if (choice) {
        setTier(choice.dataset.tier);
        trigger.querySelector('span').textContent = tierName(state.prefs.tier);
        trigger.setAttribute('aria-label', 'Change rate, ' + tierName(state.prefs.tier));
        redraw();
      }
      const box = sheet.getBoundingClientRect();
      const outside = e.clientY < box.top || e.clientX < box.left || e.clientX > box.right;
      if (choice || e.target.closest('[data-close]') || (e.target === sheet && outside)) sheet.close();
    };
    sheet.showModal();
    sheet.querySelector('[aria-pressed=true]').focus();
  };
}
