// Bits several screens share: the customer/partner toggle and "+" buttons.

import { state, setShow, addQty } from '../store.js';
import { toast } from '../ui.js';

export function showSeg() {
  const b = v => `<button type="button" data-show="${v}" aria-pressed="${state.prefs.show === v}">${v[0].toUpperCase() + v.slice(1)}</button>`;
  return `<div class="seg" role="group" aria-label="Prices shown">${b('both')}${b('customer')}${b('partner')}</div>`;
}

/** Wire the toggle; `redraw` re-renders the list after a change. */
export function bindSeg(root, redraw) {
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-show]');
    if (!btn) return;
    setShow(btn.dataset.show);
    root.querySelectorAll('[data-show]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.show === state.prefs.show)));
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
