// Bits several screens share: the rate dropdown and "+" buttons.

import { state, setTier, tiers, tierName, addQty } from '../store.js';
import { esc } from '../format.js';
import { toast } from '../ui.js';

/** The rate dropdown. Every price on the screen follows it; the choice is remembered. */
export function tierSelect({ id = 'tierPick', value = state.prefs.tier, label = 'Rate', attr = 'data-tier-select' } = {}) {
  return `<label class="tier-pick" for="${esc(id)}"><span>${esc(label)}</span>
    <select id="${esc(id)}" ${attr}>${tiers().map(t => `<option value="${esc(t.id)}" ${t.id === value ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
  </label>`;
}

/** "+" buttons on product rows add one to the quote. */
export function bindAdd(root) {
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-add]');
    if (!btn) return;
    e.preventDefault();
    const id = btn.dataset.add;
    addQty(id, 1);
    const qty = state.quote.items[id];
    btn.classList.add('in');
    btn.textContent = `×${qty}`;
    toast(qty === 1 ? 'Added to quote' : `${qty} in quote`);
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
