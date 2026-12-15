import { catalogTree } from '../catalogGroups.js';
import { state } from '../store.js';
import { renderList } from '../ui.js';
import { esc } from '../format.js';

const keys = ['sub', 'range', 'detail'];

// A sticky rail belongs to its parent block, so it leaves with that block.
export function sectionNavigator(el, params, signal) {
  const header = el.querySelector('.catalog-head');
  const top = header.querySelector('.section-pills');
  let root;
  let initial = true;

  function highlight(node, current) {
    if (node.active === current || !node.bar) return;
    node.active?.button.setAttribute('aria-pressed', 'false');
    node.active = current;
    const { button } = current;
    button.setAttribute('aria-pressed', 'true');
    const bar = node.bar;
    bar.scrollLeft += button.getBoundingClientRect().left - bar.getBoundingClientRect().left
      + (button.offsetWidth - bar.clientWidth) / 2;
  }

  function track() {
    let edge = header.getBoundingClientRect().bottom + 10;
    let node = root;
    while (node?.children.length) {
      if (node.bar && node.bar !== top) edge += node.bar.offsetHeight;
      let current = node.children[0];
      for (const child of node.children) {
        if (child.block.getBoundingClientRect().top > edge) break;
        current = child;
      }
      highlight(node, current);
      node = current;
    }
  }

  function layout(node = root, offset = header.offsetHeight) {
    if (!node) return;
    if (node.bar && node.bar !== top) {
      node.bar.style.top = offset + 'px';
      offset += node.bar.offsetHeight;
    }
    for (const child of node.children) layout(child, offset);
  }

  function jump(path, save) {
    let node = root;
    let offset = header.offsetHeight + 8;
    for (const id of path) {
      const child = node.children.find(c => c.id === id);
      if (!child) break;
      if (node.bar && node.bar !== top) offset += node.bar.offsetHeight;
      node = child;
    }
    if (node === root) return;
    window.scrollBy(0, node.block.getBoundingClientRect().top - offset);
    track();
    if (save) {
      const [route, query] = location.hash.split('?');
      const sp = new URLSearchParams(query);
      keys.forEach((key, i) => path[i] ? sp.set(key, path[i]) : sp.delete(key));
      history.replaceState(null, '', route + '?' + sp);
    }
  }

  window.addEventListener('scroll', track, { passive: true, signal });
  window.addEventListener('resize', () => { layout(); track(); }, { signal });

  function build(node, path, context) {
    const depth = path.length;
    const kids = node.children;
    if (!kids.length) {
      const list = document.createElement('ul');
      list.className = 'list';
      node.block.append(list);
      renderList(list, node.items, { context });
      return;
    }
    if (kids.length > 1 && depth < keys.length) {
      const bar = depth ? document.createElement('div') : top;
      node.bar = bar;
      bar.hidden = false;
      if (depth) {
        bar.className = 'chips range-pills' + (depth === 2 ? ' detail-pills' : '');
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', node.name);
        node.block.append(bar);
      }
      bar.innerHTML = kids.map(child => '<button type="button" class="chip" data-' + keys[depth]
        + '="' + esc(child.id) + '" aria-pressed="false">' + esc(child.name) + '</button>').join('');
      kids.forEach((child, i) => {
        child.button = bar.children[i];
        child.button.onclick = () => jump([...path, child.id], true);
      });
      kids[0].button.setAttribute('aria-pressed', 'true');
      node.active = kids[0];
    }
    for (const child of kids) {
      const block = document.createElement(depth ? 'div' : 'section');
      child.block = block;
      const label = esc(child.name) + ' <span>' + child.items.length + '</span>';
      if (!depth) block.innerHTML = '<h2 class="section-label">' + label + '</h2>';
      else if (depth === 1) {
        block.className = 'range-block';
        if (child.items.length > 1) block.innerHTML = '<h3>' + label + '</h3>';
      } else {
        block.className = 'detail-block';
        if (child.items.length > 1 || !node.bar) block.innerHTML = '<h4 class="group-title">' + esc(child.name) + '</h4>';
      }
      node.block.append(block);
      build(child, [...path, child.id], context);
    }
  }

  return function show(list, products, all, query) {
    top.hidden = true;
    top.replaceChildren();
    root = null;
    if (!list) return;
    list.replaceChildren();
    if (!products.length) {
      list.innerHTML = '<div class="empty">No products found. Try fewer words.</div>';
      return;
    }
    const { subById, brandById } = state;
    const multiple = all && products.some(p => subById.get(p.subBrandId).brandId !== subById.get(products[0].subBrandId).brandId);
    top.setAttribute('aria-label', multiple ? 'Brands' : 'Product lines');
    root = catalogTree(products, subById, brandById, multiple, !!query);
    root.block = list;
    build(root, [], !!query);
    // Allow even the shortest final group to align just below the sticky controls.
    let last = root;
    while (last.children.length) last = last.children.at(-1);
    if (products.length > 1) last.block.classList.add('last-group');
    layout();
    track();
    if (initial) requestAnimationFrame(() => {
      if (!list.isConnected || !root) return;
      if (params.sub && !history.state?.product) jump(keys.map(k => params[k]), false);
      track();
    });
    initial = false;
  };
}
