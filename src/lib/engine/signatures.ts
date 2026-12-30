import { fromBER, type ObjectIdentifier, type OctetString, type Sequence, type Set as AsnSet } from 'asn1js';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFObjectParser, PDFRef, PDFString } from 'pdf-lib';
import { type Certificate, ContentInfo, CryptoEngine, type RelativeDistinguishedNames, SignedData, type SignerInfo, TSTInfo } from 'pkijs';
import { UserError } from './basics';

/**
 * Reads the digital signatures in a PDF and checks them. It only reads.
 * The rule everywhere: "same" is said only when the sums prove it. Anything not understood is "unknown", never good and never bad.
 */
export type State = 'same' | 'changed' | 'unknown';
export interface Stamp { time?: Date; by: string; ok: 'yes' | 'no' | 'unknown' }
export interface Signature {
  kind: 'signature' | 'timestamp'; content: State; /** Why, in plain words, when the content isn't "same". */ why?: string;
  /** Whether the signature belongs to the certificate that came with it. */ matches: 'yes' | 'no' | 'unknown';
  signer: string; organisation?: string; email?: string; issuer: string; from?: Date; to?: Date; selfSigned: boolean;
  /** The signer's own clock. */ claimed?: Date; stamp?: Stamp; reason?: string; place?: string; method?: string; weak: boolean;
  /** Bytes at the end of the file that this signature doesn't cover. */ after: number; pagesThen?: number; rule?: 1 | 2 | 3; loose: boolean; end: number;
}
export interface Report { signatures: Signature[]; pages?: number; /** Places made for a signature that nobody has signed. */ empty: number; /** Signatures that belong to some other file, such as a signed PDF attached to this one. */ others: number; locked: boolean }

const HASH: Record<string, string> = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' };
/** Signing methods this page can check, and the hash each one names itself (if it does). */
const SIGN: Record<string, [kind: string, hash?: string]> = {
  '1.2.840.113549.1.1.1': ['RSA'], '1.2.840.113549.1.1.5': ['RSA', 'SHA-1'], '1.2.840.113549.1.1.11': ['RSA', 'SHA-256'], '1.2.840.113549.1.1.12': ['RSA', 'SHA-384'], '1.2.840.113549.1.1.13': ['RSA', 'SHA-512'], '1.2.840.113549.1.1.10': ['RSA-PSS'],
  '1.2.840.10045.2.1': ['ECDSA'], '1.2.840.10045.4.1': ['ECDSA', 'SHA-1'], '1.2.840.10045.4.3.2': ['ECDSA', 'SHA-256'], '1.2.840.10045.4.3.3': ['ECDSA', 'SHA-384'], '1.2.840.10045.4.3.4': ['ECDSA', 'SHA-512'],
};
const A = { type: '1.2.840.113549.1.9.3', digest: '1.2.840.113549.1.9.4', time: '1.2.840.113549.1.9.5', cert: '1.2.840.113549.1.9.16.2.12', cert2: '1.2.840.113549.1.9.16.2.47', stamp: '1.2.840.113549.1.9.16.2.14' }, STAMPED = '1.2.840.113549.1.9.16.1.4';
const crypto = () => { const c = globalThis.crypto; if (!c?.subtle) throw new UserError('This browser can’t check signatures on this page. Open the site with https, or update the browser.'); return new CryptoEngine({ name: 'here', crypto: c }); };
const digest = async (hash: string, b: Uint8Array) => new Uint8Array(await crypto().digest(hash, b as BufferSource)), equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
class Unsure extends Error {}

const latin = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
function places(b: Uint8Array, word: string) { const w = [...word].map((c) => c.charCodeAt(0)), out: number[] = []; for (let i = b.indexOf(w[0]); i >= 0; i = b.indexOf(w[0], i + 1)) if (w.every((c, k) => b[i + k] === c)) out.push(i); return out; }
const text = (o: unknown) => { try { return o instanceof PDFString || o instanceof PDFHexString ? o.decodeText().replace(/\0/g, '').trim() || undefined : undefined; } catch { return undefined; } };
const part = (n: RelativeDistinguishedNames, id: string) => { const v = n.typesAndValues.filter((t) => t.type === id).map((t) => String(t.value.valueBlock.value)); return v.length ? v.join(', ') : undefined; };
const called = (n: RelativeDistinguishedNames) => part(n, '2.5.4.3') ?? part(n, '2.5.4.10') ?? part(n, '2.5.4.11') ?? part(n, '1.2.840.113549.1.9.1') ?? 'No name given';
const attr = (s: SignerInfo, id: string) => { const l = s.signedAttrs?.attributes.filter((a) => a.type === id) ?? []; if (l.length > 1 || (l[0] && l[0].values.length !== 1)) throw new Unsure('It holds the same detail twice.'); return l[0]?.values[0]; };
const raw = (o: OctetString) => new Uint8Array(o.getValue());

interface Checked { signer: SignerInfo; cert?: Certificate; hash: string; matches: 'yes' | 'no'; content: Uint8Array | null; type: string; said: Uint8Array | null }
function open(der: Uint8Array): SignedData {
  const a = fromBER(der as unknown as ArrayBuffer); if (a.offset === -1) throw new Unsure('The signature data is damaged.');
  let info: ContentInfo, d: SignedData; try { info = new ContentInfo({ schema: a.result }); if (info.contentType !== '1.2.840.113549.1.7.2') throw 0; d = new SignedData({ schema: info.content }); } catch { throw new Unsure('The signature data is damaged, or of a kind this page doesn’t know.'); }
  if (d.signerInfos.length !== 1) throw new Unsure('It holds an unusual number of signers.'); return d;
}
const certs = (d: SignedData) => (d.certificates ?? []).filter((c): c is Certificate => 'subjectPublicKeyInfo' in c);
/** The certificate the signature says it was made with. */
async function certOf(d: SignedData) {
  const s = d.signerInfos[0], sid = s.sid as unknown as { issuer?: RelativeDistinguishedNames; serialNumber?: { valueBlock: { valueHexView: Uint8Array } }; valueBlock?: { valueHexView: Uint8Array; value?: OctetString[] } };
  if (sid.issuer && sid.serialNumber) return certs(d).find((c) => c.issuer.isEqual(sid.issuer!) && equal(c.serialNumber.valueBlock.valueHexView, sid.serialNumber!.valueBlock.valueHexView));
  const id = sid.valueBlock?.value?.[0] ? raw(sid.valueBlock.value[0]) : sid.valueBlock ? new Uint8Array(sid.valueBlock.valueHexView) : null; if (!id?.length) return undefined;
  for (const c of certs(d)) { const own = c.extensions?.find((e) => e.extnID === '2.5.29.14')?.parsedValue as OctetString | undefined; if (own && equal(raw(own), id)) return c; if (equal(await digest('SHA-1', c.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView), id)) return c; }
  return undefined;
}
/** Does the sum of the signature itself. `data` is what it was made over when it names no details of its own. */
async function check(d: SignedData, data: Uint8Array, inner: Uint8Array | null): Promise<Checked> {
  const s = d.signerInfos[0], cert = await certOf(d), type = d.encapContentInfo.eContentType, hash = HASH[s.digestAlgorithm.algorithmId]; if (!cert) throw new Unsure('The signer’s certificate isn’t in the file.');
  const [kind, own] = SIGN[s.signatureAlgorithm.algorithmId] ?? []; if (!hash || !kind) throw new Unsure('It uses a signing method this page doesn’t know.'); if (own && own !== hash) throw new Unsure('It names two different methods.');
  let over = data, said: Uint8Array | null = null;
  if (s.signedAttrs) {
    const m = attr(s, A.digest) as OctetString | undefined, t = attr(s, A.type) as ObjectIdentifier | undefined; if (!m || !t) throw new Unsure('It leaves out details it needs.'); if (t.valueBlock.toString() !== type) throw new Unsure('It names two different kinds of content.');
    said = raw(m); over = new Uint8Array(s.signedAttrs.encodedValue);
    // Newer signatures also name the certificate, so nobody can swap it for another.
    for (const [id, old] of [[A.cert2, false], [A.cert, true]] as const) { const v = attr(s, id) as Sequence | undefined; if (!v) continue; try { const one = (v.valueBlock.value[0] as Sequence).valueBlock.value[0] as Sequence, p = one.valueBlock.value, alg = old ? 'SHA-1' : 'getValue' in p[0] ? 'SHA-256' : HASH[((p[0] as Sequence).valueBlock.value[0] as ObjectIdentifier).valueBlock.toString()], h = raw(p.find((x) => 'getValue' in x) as OctetString); if (alg && !equal(await digest(alg, new Uint8Array(cert.toSchema().toBER())), h)) return { signer: s, cert, hash, matches: 'no', content: inner, type, said }; } catch { throw new Unsure('The signature data is damaged.'); } }
  }
  let ok: boolean; try { ok = await crypto().verifyWithPublicKey(over as BufferSource, s.signature, cert.subjectPublicKeyInfo, s.signatureAlgorithm, hash); } catch { throw new Unsure('It uses a signing method this browser can’t check.'); }
  return { signer: s, cert, hash, matches: ok ? 'yes' : 'no', content: inner, type, said };
}
const inside = (d: SignedData) => (d.encapContentInfo.eContent ? raw(d.encapContentInfo.eContent) : null);
/** A time stamp from a time service, over `data`. */
async function stampOf(d: SignedData, data: Uint8Array): Promise<Stamp> {
  let by = 'an unnamed service', time: Date | undefined;
  try {
    const c = await certOf(d); if (c) by = called(c.subject); const t = inside(d); if (!t || d.encapContentInfo.eContentType !== STAMPED) throw new Unsure('');
    const a = fromBER(t as unknown as ArrayBuffer), info = new TSTInfo({ schema: a.result }), h = HASH[info.messageImprint.hashAlgorithm.algorithmId]; time = info.genTime; if (!h) throw new Unsure('');
    const r = await check(d, t, t), whole = r.said ? equal(await digest(r.hash, t), r.said) : true; return { time, by, ok: r.matches === 'yes' && whole && equal(await digest(h, data), raw(info.messageImprint.hashedMessage)) ? 'yes' : 'no' };
  } catch { return { time, by, ok: 'unknown' }; }
}

/** The signature's own details, read from the file as they stand there, and where they start. */
function around(b: Uint8Array, at: number, context: PDFDocument['context']): { dict: PDFDict; from: number } | null {
  const N = PDFName.of('ByteRange');
  // The letters "obj" can also turn up inside a sentence, so a few places are tried.
  for (let i = at, tries = 0; i > 2 && at - i < 400_000 && tries < 8; i--) if (b[i] === 0x6a && b[i - 1] === 0x62 && b[i - 2] === 0x6f) { tries++; try { const o = PDFObjectParser.forBytes(b.subarray(i + 1), context).parseObject(); if (!(o instanceof PDFDict)) continue; const v = o.get(PDFName.of('V')); for (const d of [o, v]) if (d instanceof PDFDict && d.has(N)) return { dict: d, from: i }; return null; } catch { /* not the start of an object */ } }
  return null;
}
const isGap = (b: Uint8Array) => { for (const v of b) if (!((v >= 48 && v <= 57) || (v >= 65 && v <= 70) || (v >= 97 && v <= 102) || v === 32 || v === 10 || v === 13 || v === 9 || v === 12 || v === 0)) return false; return true; };
const pagesOf = async (b: Uint8Array) => { try { const d = await PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false }); return d.getPageCount() || undefined; } catch { return undefined; } };

export async function readSignatures(file: Blob, progress: (at: number, label?: string) => void = () => {}): Promise<Report> {
  const b = new Uint8Array(await file.arrayBuffer()), start = latin(b.subarray(0, 1024)); if (!b.length) throw new UserError('This file is empty.'); if (!start.includes('%PDF-')) throw new UserError('This doesn’t look like a PDF. It may be damaged, or another kind of file with a PDF name.');
  const context = (await PDFDocument.create()).context; crypto();
  // What the document itself lists: signed places, empty places, and the objects they point at.
  let doc: PDFDocument | null = null; try { doc = await PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false }); } catch { /* the file is searched below all the same */ }
  let empty = 0, listed = 0, others = 0; const known = new Set<string>(), locked = !!doc?.isEncrypted || (!doc && places(b, '/Encrypt').length > 0), pages = doc ? (() => { try { return doc!.getPageCount(); } catch { return undefined; } })() : undefined;
  if (doc) {
    const N = (n: string) => PDFName.of(n), seen = new Set<unknown>(), walk = (o: unknown, sig: boolean) => { const f = o instanceof PDFRef ? doc!.context.lookup(o) : o; if (!(f instanceof PDFDict) || seen.has(f)) return; seen.add(f); const is = f.has(N('FT')) ? f.lookup(N('FT')) === N('Sig') : sig, kids = f.lookup(N('Kids')); if (kids instanceof PDFArray) kids.asArray().forEach((k) => walk(k, is)); if (is && (f.has(N('T')) || !(kids instanceof PDFArray))) { if (f.has(N('V'))) { listed++; let v; try { v = f.lookup(N('V')); } catch { /* counted, and said to be unreadable */ } const r = v instanceof PDFDict ? v.lookup(N('ByteRange')) : null; if (r instanceof PDFArray) known.add(r.asArray().join()); } else if (!(kids instanceof PDFArray)) empty++; } };
    try { const form = doc.catalog.lookup(N('AcroForm')), f = form instanceof PDFDict ? form.lookup(N('Fields')) : null; if (f instanceof PDFArray) f.asArray().forEach((x) => walk(x, false)); } catch { /* an odd form: the search below still finds signatures */ }
  }
  const out: Signature[] = [], hits = places(b, '/ByteRange');
  for (const [n, at] of hits.entries()) {
    progress(n / hits.length, hits.length > 1 ? `Signature ${n + 1} of ${hits.length}` : undefined); const m = latin(b.subarray(at + 10, at + 200)).match(/^\s*\[\s*([-+\d.\s]*?)\s*\]/), hold = around(b, at, context), r = m?.[1] ? m[1].split(/\s+/).map(Number) : [], loose = !!hold && !known.has(r.join());
    const base: Signature = { kind: 'signature', content: 'unknown', matches: 'unknown', signer: 'Name could not be read', issuer: 'Could not be read', selfSigned: false, weak: false, after: 0, loose, end: b.length };
    const [r0, r1, r2, r3] = r, fits = r.length === 4 && r.every((v) => Number.isInteger(v) && v >= 0) && r0 === 0 && r1 > 0 && r2 > r1 + 1;
    // Another signed PDF can be attached inside this one. Its signatures aren't about this file.
    if (loose && hold && (!fits || r1 < hold.from || b[r1] !== 0x3c) && doc && !locked) { others++; continue; }
    if (hold) { const g = (k: string) => hold.dict.get(PDFName.of(k)); if (!locked) { base.reason = text(g('Reason')); base.place = text(g('Location')); } const p = g('Reference'), one = p instanceof PDFArray ? p.get(0) : null, how = one instanceof PDFDict && String(one.get(PDFName.of('TransformMethod'))) === '/DocMDP' ? one.get(PDFName.of('TransformParams')) : null; if (how instanceof PDFDict) { const v = how.get(PDFName.of('P')); base.rule = v instanceof PDFNumber && [1, 2, 3].includes(v.asNumber()) ? (v.asNumber() as 1) : 2; } }
    out.push(base); const sub = hold ? String(hold.dict.get(PDFName.of('SubFilter')) ?? '') : '';
    try {
      if (!hold || !fits) throw new Unsure('It doesn’t say clearly which part of the file it covers.');
      const end = r2 + r3; base.end = end; if (sub === '/ETSI.RFC3161') base.kind = 'timestamp';
      const short = end > b.length, whole = b.subarray(r1, Math.min(r2, b.length)), hex = whole[0] === 0x3c && (short || whole[whole.length - 1] === 0x3e) && isGap(whole.subarray(1, -1));
      // What is left out must be the signature itself and nothing else. Words could hide in a wider hole.
      const own = hold.dict.get(PDFName.of('Contents')), clean = (s: string) => s.replace(/[^\da-fA-F]/g, '').toLowerCase(), digits = clean(latin(whole.subarray(1, short ? undefined : -1)));
      if (!hex || r1 < hold.from || !(own instanceof PDFHexString) || (!short && clean(own.asString()) !== digits)) throw new Unsure('It leaves out a part of the file that could hold other things.');
      if (!short) { let last = b.length; while (last > end && [0, 9, 10, 13, 32].includes(b[last - 1])) last--; base.after = last - end; }
      const der = Uint8Array.from({ length: digits.length >> 1 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
      if (sub === '/adbe.x509.rsa_sha1') throw new Unsure('It uses an old signing method this page doesn’t know.'); if (!['/adbe.pkcs7.detached', '/adbe.pkcs7.sha1', '/ETSI.CAdES.detached', '/ETSI.RFC3161'].includes(sub)) throw new Unsure('It’s a kind of signature this page doesn’t know.');
      const d = open(der), cert = await certOf(d);
      if (cert) { const s = cert.subject; Object.assign(base, { signer: called(s), organisation: part(s, '2.5.4.10'), email: part(s, '1.2.840.113549.1.9.1') ?? (cert.extensions?.find((e) => e.extnID === '2.5.29.17')?.parsedValue as { altNames?: { type: number; value: unknown }[] } | undefined)?.altNames?.find((a) => a.type === 1)?.value as string | undefined, issuer: called(cert.issuer), from: cert.notBefore.value, to: cert.notAfter.value, selfSigned: cert.issuer.isEqual(cert.subject) }); }
      const s = d.signerInfos[0]; try { const t = attr(s, A.time) as { toDate?: () => Date } | undefined; base.claimed = t?.toDate?.(); } catch { /* shown as missing */ }
      if (!base.claimed && !locked) { const t = text(hold.dict.get(PDFName.of('M')))?.match(/^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:Z|([+-])(\d\d)'?(\d\d)?)?/); if (t) base.claimed = new Date(Date.UTC(+t[1], +(t[2] ?? 1) - 1, +(t[3] ?? 1), +(t[4] ?? 0), +(t[5] ?? 0), +(t[6] ?? 0)) - (t[7] ? (t[7] === '-' ? -1 : 1) * (+t[8] * 60 + +(t[9] ?? 0)) * 60_000 : 0)); }
      const data = new Uint8Array(r1 + Math.max(0, Math.min(r3, b.length - r2))); data.set(b.subarray(0, r1)); data.set(b.subarray(r2, Math.min(end, b.length)), r1);
      const late = s.unsignedAttrs?.attributes.find((a) => a.type === A.stamp)?.values[0]; if (late) { try { base.stamp = await stampOf(open(new Uint8Array((late as AsnSet).toBER())), new Uint8Array(s.signature.valueBlock.valueHexView)); } catch { base.stamp = { by: 'an unnamed service', ok: 'unknown' }; } }
      const inner = inside(d); let c: Checked, right: boolean;
      if (base.kind === 'timestamp') { base.stamp = await stampOf(d, data); if (!inner || d.encapContentInfo.eContentType !== STAMPED) throw new Unsure('The time stamp couldn’t be read.'); c = await check(d, inner, inner); const info = new TSTInfo({ schema: fromBER(inner as unknown as ArrayBuffer).result }), h = HASH[info.messageImprint.hashAlgorithm.algorithmId]; if (!h) throw new Unsure('It uses a signing method this page doesn’t know.'); right = equal(await digest(h, data), raw(info.messageImprint.hashedMessage)) && (!c.said || equal(await digest(c.hash, inner), c.said)); if (h === 'SHA-1') base.weak = true; }
      else if (sub === '/adbe.pkcs7.sha1') { if (!inner) throw new Unsure('It leaves out details it needs.'); c = await check(d, inner, inner); right = equal(await digest('SHA-1', data), inner) && (!c.said || equal(await digest(c.hash, inner), c.said)); base.weak = true; }
      else { c = await check(d, data, inner); right = c.said ? equal(await digest(c.hash, data), c.said) : c.matches === 'yes'; }
      base.matches = c.matches; if (c.hash === 'SHA-1') base.weak = true; const [kind] = SIGN[s.signatureAlgorithm.algorithmId]; base.method = `${kind}, ${c.hash}`;
      if (short) { base.content = 'changed'; base.why = 'The end of the signed file is missing.'; }
      else if (!c.said && c.matches === 'no') { base.content = 'changed'; base.why = 'Either the content or the signature was altered. This kind of signature can’t show which.'; }
      else if (!right) base.content = 'changed';
      else if (c.matches === 'no') { base.content = 'unknown'; base.why = 'The signature doesn’t match its certificate, so it proves nothing about the content.'; }
      else base.content = 'same';
      if (base.content === 'same' && base.after && !locked) base.pagesThen = await pagesOf(b.slice(0, end));
    } catch (e) { base.content = 'unknown'; base.why = e instanceof Unsure ? e.message : 'The signature data is damaged, or of a kind this page doesn’t know.'; }
  }
  // A signed place whose signature wasn't found in the file as it should be.
  for (let i = out.filter((s) => !s.loose).length; i < listed; i++) out.push({ kind: 'signature', content: 'unknown', why: 'It doesn’t say which part of the file it covers.', matches: 'unknown', signer: 'Name could not be read', issuer: 'Could not be read', selfSigned: false, weak: false, after: 0, loose: false, end: b.length });
  if (!out.length && !locked && !pages) throw new UserError('This PDF is damaged and couldn’t be read, so it can’t be said whether it is signed.');
  progress(1); return { signatures: out, pages, empty, others, locked };
}
