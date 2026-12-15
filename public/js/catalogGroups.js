import { platinumGroup, ranges } from './platinum.js';
import { wireInfo } from './wires.js';

const lighting = [
  [/PORTABLE|TORCH/, 'Portable'],
  [/BATTEN|TUBE LIGHT/, 'Battens & tubes'],
  [/LAMP|MH -/, 'Lamps'],
  [/PANEL|JAZZ/, 'Panels'],
  [/SPOT|TRACK/, 'Spot & track'],
  [/DOWNLIGHT|KORNET|MUN PRO/, 'Downlights'],
  [/WALL|STRIP|TWINKLE/, 'Decorative'],
  [/FLOOD|STREET|BULK HEAD/, 'Outdoor'],
  [/SENSOR/, 'Sensor lights'],
];
const nonLighting = [
  [/FAN|VENT-O-AIR|AXO-AIR/, 'Fans'],
  [/HEATER|IRON|ZAPPER/, 'Appliances'],
  [/UPS/, 'Inverters'],
];

function pole(text) {
  if (/single pole/i.test(text)) return 'Single pole';
  if (/double pole/i.test(text)) return 'Double pole';
  if (/four pole/i.test(text)) return 'Four pole';
  return text.match(/\b(SPN|SP|DP|TPN|FP|TP)\b/i)?.[1].toUpperCase();
}

// Display-only taxonomy. Unknown lines continue to use the imported category.
export function subgroups(p, line) {
  const category = p.category?.trim() || '';
  const group = platinumGroup(p);
  if (group) {
    const order = ranges.findIndex(([key]) => key === group.range);
    return [{ id: group.range, name: ranges[order][1], order }, group.label];
  }
  const wire = wireInfo(p, line);
  if (wire) return [{ id: String(wire.size), name: wire.size + ' mm²', order: wire.size }];
  const number = p.name.match(/\d+/)?.[0];
  switch (p.subBrandId) {
    case 'halonix--lighting':
    case 'halonix--non-lighting': {
      const lights = p.subBrandId === 'halonix--lighting';
      const family = (lights ? lighting : nonLighting).find(([pattern]) => pattern.test(category))?.[1];
      return [family || (lights ? category : 'Accessories'), category];
    }
    case 'halonix--switchgear':
      return [category.replace(/^HALONIX /, ''), category.startsWith('DISTRIBUTION BOARD') ? '' : pole(p.name)];
    case 'nishad--mcb-isolators':
      return [category.split('-')[0].trim(), pole(category)];
    case 'nishad--distribution-boards':
      if (/MCB/i.test(p.name)) return ['MCB box'];
      return [category.startsWith('TPN') ? 'TPN' : 'Double door', number && number + ' way'];
    case 'nishad--metal-boxes':
      return category.startsWith('FAN BOX') ? ['Fan boxes', category.slice(8)] : [category];
    case 'nishad--changeover-switches':
      return [pole(p.name), /knife/i.test(p.name) ? 'Knife type' : 'Standard'];
    case 'nishad--main-reversible-switches':
      return [category, pole(p.name)];
    case 'hi-tech--cable-nail-clips':
      return [/double nail/i.test(p.name) ? 'Double nail' : 'Single nail', number && number + ' mm'];
    case 'nishad--surface-boxes':
    case 'nishad--insulation-tape':
    case 'nishad--busbar': {
      const unit = p.subBrandId.endsWith('boxes') ? 'M' : p.subBrandId.endsWith('tape') ? ' m' : ' A';
      if (number) return [{ id: number, name: number + unit, order: Number(number) }];
    }
  }
  return [category];
}

export function catalogTree(products, lines, brands, includeBrand, ranked) {
  const root = { children: new Map(), items: products };
  const order = new Map([...brands.keys(), ...lines.keys()].map((key, i) => [key, i]));
  for (const product of products) {
    const line = lines.get(product.subBrandId);
    const path = includeBrand ? [brands.get(line.brandId), line] : [line];
    path.push(...subgroups(product, line));
    let parent = root;
    for (const part of path) {
      if (!part) continue;
      const entry = typeof part === 'string' ? { id: part, name: part } : part;
      if (entry.name === parent.name) continue;
      if (!parent.children.has(entry.id)) {
        parent.children.set(entry.id, { ...entry, items: [], children: new Map() });
      }
      parent = parent.children.get(entry.id);
      parent.items.push(product);
    }
  }
  function finish(node) {
    const children = [...node.children.values()];
    // Keep uncategorized rows alongside any more specific variants.
    const direct = node.items.length - children.reduce((n, child) => n + child.items.length, 0);
    if (direct > 0 && children.length) {
      const grouped = new Set(children.flatMap(child => child.items));
      children.push({ id: '_other', name: 'Other', items: node.items.filter(p => !grouped.has(p)), children: new Map() });
    }
    const rank = child => child.order ?? order.get(child.id) ?? Infinity;
    if (!ranked) children.sort((a, b) => rank(a) - rank(b));
    node.children = children.map(finish);
    return node;
  }
  return finish(root);
}
