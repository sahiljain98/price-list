// Bits several screens share: the rate dropdown and "+" buttons.

import { state, setTier, tiers, addQty } from '../store.js';
import { esc } from '../format.js';
import { toast } from '../ui.js';

/** The rate dropdown. Every price on the screen follows it; the choice is remembered. */
export function tierSelect({ id = 'tierPick', value = state.prefs.tier, label = 'Rate', attr = 'data-tier-select' } = {}) {
  return `<label class="tier-pick" for="${esc(id)}"><span>${esc(label)}</span>
    <select id="${esc(id)}" ${attr}>${tiers().map(t => `<option value="${esc(t.id)}" ${t.id === value ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
  </label>`;
}

/** Wire the dropdown; `redraw` re-renders the prices after a change. */
export function bindTier(root, redraw) {
  root.addEventListener('change', e => {
    const sel = e.target.closest('[data-tier-select]');
    if (!sel) return;
    setTier(sel.value);
    redraw();
  });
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
