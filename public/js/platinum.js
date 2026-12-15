// The supplier's Item column uses several spellings of Accessories.
// Normalize the browsing labels only, leaving the source fields intact.
export const platinumId = 'nishad--platinum-modular';

export const ranges = [
  ['accessories', 'Accessories'],
  ['s-class', 'S Class'],
  ['flatino', 'Flatino'],
  ['super', 'Super'],
  ['premium-penta', 'Premium Penta'],
  ['electronics', 'Electronics'],
  ['sheets', 'Sheets'],
  ['other', 'Other'],
];

const switches = new Map([
  ['S Class Switches', 's-class'],
  ['Flatino Switches', 'flatino'],
  ['Super Switches', 'super'],
  ['Premium Penta', 'premium-penta'],
]);

export function platinumGroup(p) {
  if (p.subBrandId !== platinumId) return null;
  const item = p.attributes?.Item || '';
  const category = p.category || '';
  if (switches.has(category)) return { range: switches.get(category), label: '' };
  if (item === 'Electronics') return { range: 'electronics', label: category };
  if (item === 'Platinum Modular Sheet') return { range: 'sheets', label: category };
  if (/accessories|assesories|assessories/i.test(item)) {
    const label = item.startsWith('PC PM') ? 'PC PM Range' : item.startsWith('General') ? 'General' : 'Modular';
    return { range: 'accessories', label };
  }
  return { range: 'other', label: category };
}
