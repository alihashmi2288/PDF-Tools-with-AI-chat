import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { Progress, breathe, loadPdf } from './core';
import { dropUnreachable, mapRaster } from './pages';

const N = PDFName.of;

/** Prepares a PDF/A-2b file. When fonts aren't embedded, pages become images: an archive copy may not rely on outside fonts. */
export async function toPdfA(src: Blob, o: { title: string; author: string }, progress?: Progress) {
  let doc = await loadPdf(src);
  try { const f = doc.getForm(); if (f.getFields().length) f.flatten(); } catch { /* no usable form */ }

  const missing = new Set<string>();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || obj.get(N('Type')) !== N('Font')) continue;
    const sub = obj.get(N('Subtype'))?.toString();
    if (sub === '/Type3' || sub === '/Type0') continue;
    const fd = obj.lookupMaybe(N('FontDescriptor'), PDFDict);
    if (!fd || !['FontFile', 'FontFile2', 'FontFile3'].some((k) => fd.has(N(k)))) missing.add((obj.get(N('BaseFont'))?.toString() ?? 'Unknown').slice(1).replace(/^[A-Z]{6}\+/, ''));
  }
  const rasterised = missing.size > 0;
  if (rasterised) doc = await mapRaster(src, 220, () => {}, { quality: 0.92 }, progress);
  await breathe();

  // PDF/A forbids scripts, launch actions and attachments.
  for (const k of ['OpenAction', 'AA', 'Names', 'AcroForm']) doc.catalog.delete(N(k));
  for (const p of doc.getPages()) {
    p.node.delete(N('AA'));
    const an = p.node.Annots();
    if (!an) continue;
    const links = an.asArray().filter((r) => { const a = doc.context.lookup(r); return a instanceof PDFDict && a.get(N('Subtype')) === N('Link'); });
    links.forEach((r) => (doc.context.lookup(r) as PDFDict).set(N('F'), doc.context.obj(4)));
    p.node.set(N('Annots'), doc.context.obj(links));
  }

  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const iso = now.toISOString().replace('.000Z', 'Z');
  const title = o.title.trim() || 'Untitled', author = o.author.trim();
  doc.setTitle(title); doc.setProducer('Mittenfold'); doc.setCreator('Mittenfold');
  doc.setCreationDate(now); doc.setModificationDate(now);
  if (author) doc.setAuthor(author);
  const info = doc.context.lookup(doc.context.trailerInfo.Info) as PDFDict | undefined;
  ['Subject', 'Keywords', ...(author ? [] : ['Author'])].forEach((k) => info?.delete(N(k)));
  const x = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const xmp = `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
<pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${x(title)}</rdf:li></rdf:Alt></dc:title>${author ? `<dc:creator><rdf:Seq><rdf:li>${x(author)}</rdf:li></rdf:Seq></dc:creator>` : ''}
<pdf:Producer>Mittenfold</pdf:Producer><xmp:CreatorTool>Mittenfold</xmp:CreatorTool><xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  const ctx = doc.context;
  doc.catalog.set(N('Metadata'), ctx.register(ctx.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' })));
  const icc = ctx.register(ctx.flateStream(srgbProfile(), { N: 3 }));
  doc.catalog.set(N('OutputIntents'), ctx.obj([ctx.register(ctx.obj({
    Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB'), Info: PDFString.of('sRGB'), DestOutputProfile: icc,
  }))]));
  const id = PDFHexString.of([...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''));
  const ids = PDFArray.withContext(ctx); ids.push(id); ids.push(id);
  ctx.trailerInfo.ID = ids;
  dropUnreachable(doc);
  return { bytes: await doc.save(), rasterised, missing: [...missing] };
}

/** A minimal, valid ICC v2 matrix profile describing sRGB. */
function srgbProfile(): Uint8Array {
  const s15 = (v: number) => Math.round(v * 65536);
  const xyz = (a: number[]) => { const d = new DataView(new ArrayBuffer(20)); d.setUint32(0, 0x58595a20); a.forEach((v, i) => d.setInt32(8 + i * 4, s15(v))); return new Uint8Array(d.buffer); };
  const curve = () => { const n = 256, d = new DataView(new ArrayBuffer(12 + n * 2)); d.setUint32(0, 0x63757276); d.setUint32(8, n); for (let i = 0; i < n; i++) { const c = i / (n - 1); d.setUint16(12 + i * 2, Math.round((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * 65535)); } return new Uint8Array(d.buffer); };
  const ascii = (s: string) => new TextEncoder().encode(s);
  const desc = () => { const t = ascii('sRGB\0'), d = new Uint8Array(12 + t.length + 78); d.set(ascii('desc')); d[11] = t.length; d.set(t, 12); return d; };
  const cprt = () => { const t = ascii('Public domain\0'), d = new Uint8Array(8 + t.length); d.set(ascii('text')); d.set(t, 8); return d; };
  const trc = curve();
  const tags: [string, Uint8Array][] = [
    ['desc', desc()], ['cprt', cprt()], ['wtpt', xyz([0.9642, 1, 0.8249])],
    ['rXYZ', xyz([0.4361, 0.2225, 0.0139])], ['gXYZ', xyz([0.3851, 0.7169, 0.0971])], ['bXYZ', xyz([0.1431, 0.0606, 0.7141])],
    ['rTRC', trc], ['gTRC', trc], ['bTRC', trc],
  ];
  let off = 128 + 4 + tags.length * 12;
  const at = new Map<Uint8Array, number>();
  for (const [, d] of tags) if (!at.has(d)) { at.set(d, off); off += (d.length + 3) & ~3; }
  const out = new Uint8Array(off), v = new DataView(out.buffer);
  v.setUint32(0, off); v.setUint32(8, 0x02100000);
  out.set(ascii('mntrRGB XYZ '), 12);
  [2026, 1, 1].forEach((n, i) => v.setUint16(24 + i * 2, n));
  out.set(ascii('acsp'), 36);
  [0.9642, 1, 0.8249].forEach((n, i) => v.setInt32(68 + i * 4, s15(n)));
  v.setUint32(128, tags.length);
  tags.forEach(([k, d], i) => { const p = 132 + i * 12; out.set(ascii(k), p); v.setUint32(p + 4, at.get(d)!); v.setUint32(p + 8, d.length); out.set(d, at.get(d)!); });
  return out;
}
