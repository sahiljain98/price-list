import { raster } from './thermal.js';

// Embed the same one-bit pixels used by the printer. No customer data leaves
// the browser, and the PDF reader needs no fonts for local scripts.
export function receiptPdf(pages) {
  const chunks = [];
  const offsets = [0];
  let size = 0;
  function write(part) {
    chunks.push(part);
    size += typeof part === 'string' ? part.length : part.byteLength; // ASCII syntax
  }
  function object(body, stream) {
    offsets.push(size);
    write(`${offsets.length - 1} 0 obj\n<< ${body}`);
    if (stream) {
      write(` /Length ${stream.length} >>\nstream\n`);
      write(stream);
      write('\nendstream');
    } else write(' >>');
    write('\nendobj\n');
  }

  write('%PDF-1.4\n');
  object('/Type /Catalog /Pages 2 0 R');
  const kids = pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
  object(`/Type /Pages /Count ${pages.length} /Kids [${kids}]`);
  for (const canvas of pages) {
    const { width, height } = canvas;
    const pt = mm => (mm * 72 / 25.4).toFixed(3);
    const paper = pt(width === 384 ? 58 : 80);
    const w = pt(width / 8), h = pt(height / 8);
    const image = offsets.length + 1;
    object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${paper} ${h}]
      /Resources << /XObject << /Receipt ${image} 0 R >> >> /Contents ${image + 1} 0 R`);
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height);
    object(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height}
      /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0]`, raster(pixels).subarray(8));
    object('', `q ${w} 0 0 ${h} ${(paper - w) / 2} 0 cm /Receipt Do Q`);
  }
  const xref = size;
  write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) write(String(offset).padStart(10, '0') + ' 00000 n \n');
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
