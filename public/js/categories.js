// Map supplier-specific lines and the newer cross-brand categories to the same shelves.
export const categories = new Map([
  ['lighting', 'LED lighting'],
  ['decorative', 'Decorative & festive lights'],
  ['switches', 'Switches, sockets & plates'],
  ['switchgear', 'Switchgear & DBs'],
  ['wires', 'Wires & cables'],
  ['fixings', 'Pipes, boxes & fixings'],
  ['appliances', 'Fans & appliances'],
  ['tape', 'Tape'],
  ['other', 'Other items'],
]);

export function categoryOf(product, line) {
  const name = line?.name || '';
  if (name === 'Non-Lighting') {
    if (/TAPE/i.test(product.category)) return 'tape';
    if (/PLUG|DOOR BELL|COMBINE BOX/i.test(product.category)) return 'switches';
    return 'appliances';
  }
  if (/decorative/i.test(name)) return 'decorative';
  if (/lighting/i.test(name)) return 'lighting';
  if (/boxes|clips|fixings/i.test(name)) return 'fixings';
  if (/wire|cable/i.test(name)) return 'wires';
  if (/switchgear|distribution boards|mcb|busbar|changeover|main & reversible/i.test(name)) return 'switchgear';
  if (/modular|sockets/i.test(name)) return 'switches';
  if (/tape/i.test(name)) return 'tape';
  if (/iron|rod|appliances/i.test(name)) return 'appliances';
  return 'other';
}
