// Derive the comparison from active catalog rows. Keep the original product
// attached so variants with the same size never overwrite one another.
export function wireInfo(p, sub) {
  if (!sub) return null;
  const line = sub.name;
  if (!/\b(?:wires?|cables?)\b/i.test(line) || /\b(?:clips?|ties|accessories)\b/i.test(line)) return null;
  const sizePattern = /(\d*\.\d+|\d+)\s*(?:sq\.?\s*mm|mm²|mm2|mm\b)/i;
  const size = Number(p.attributes?.['Size (sq mm)'] || p.spec?.match(sizePattern)?.[1] || p.name.match(sizePattern)?.[1]);
  if (!Number.isFinite(size) || size <= 0) return null;
  const length = p.unit?.match(/(\d+(?:\.\d+)?)\s*(m|met(?:er|re)s?|yards?|yds?)\b/i);
  const yards = /^y/i.test(length?.[2]);
  const metres = length ? Number(length[1]) * (yards ? 0.9144 : 1) : null;
  const pack = metres ? length[1] + (yards ? ' yd' : ' m') : 'Length not listed';
  // Mixed lines include loose wire and bundles alongside multicore cables.
  if (line === 'Wires & cables') {
    const family = /[2-9]\s*core|multicore|armoured|cable/i.test(p.name) ? 'cable' : 'wire';
    return { p, family, size, pack: p.unit || pack, metres, series: p.name, brandId: sub.brandId };
  }
  const family = /\bcables?\b/i.test(line) ? 'cable' : 'wire';
  const series = line.replace(/\s+(?:multist[ra]+nd\s+)?wires?$/i, '') || line;
  const variant = p.name.match(/variant\s+\w+/i)?.[0];
  return { p, family, size, pack, metres, series, variant, brandId: sub.brandId };
}

export function wireRows(catalog) {
  const subs = new Map(catalog.subBrands.map(s => [s.id, s]));
  return catalog.products.map(p => wireInfo(p, subs.get(p.subBrandId))).filter(Boolean);
}
