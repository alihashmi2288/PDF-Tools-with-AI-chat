"""Signed PDFs for testing, made with OpenSSL and Python's cryptography package, not with the library the site checks them with.
Every name, key and certificate is made up on the spot, and the keys are thrown away. Already run; results are in tests/samples/signed.
Needs openssl, cryptography and pymupdf (used here only, never in the site): python tests/make-signed-samples.py"""
import datetime as dt, hashlib, os, re, subprocess, tempfile
import pymupdf
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, padding, rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'samples', 'signed'); os.makedirs(OUT, exist_ok=True)
TMP = tempfile.mkdtemp(); T = lambda n: os.path.join(TMP, n); now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0); day = dt.timedelta(days=1)

# ---- people and certificates
def name(cn, org=None): return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)] + ([x509.NameAttribute(NameOID.ORGANIZATION_NAME, org)] if org else []))
def cert(key, subject, issuer, by, a, b, tsa=False, serial=None):
    c = x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(key.public_key()).serial_number(serial or x509.random_serial_number()).not_valid_before(a).not_valid_after(b)
    if tsa: c = c.add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.TIME_STAMPING]), critical=True)
    return c.sign(by, hashes.SHA256())
RSA = lambda: rsa.generate_private_key(65537, 2048)
class Who:
    def __init__(s, cn, org='Example Office', key=None, a=now - 30 * day, b=now + 3650 * day, own=False, **k):
        s.key = key or RSA(); s.cert = cert(s.key, name(cn, org), name(cn, org) if own else CA_NAME, s.key if own else CA_KEY, a, b, **k); s.id = 'k' + str(id(s))
        open(T(s.id + '.key'), 'wb').write(s.key.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption())); open(T(s.id + '.pem'), 'wb').write(s.cert.public_bytes(ser.Encoding.PEM))
CA_KEY, CA_NAME = RSA(), name('Example Test Authority', 'Made-up Certificates')
def ssl(*a):
    r = subprocess.run(['openssl', *a], capture_output=True)
    if r.returncode: raise SystemExit(r.stderr.decode('utf-8', 'replace'))
    return r.stdout
def cms(who, *extra, md='sha256', detached=True):
    def f(data):
        open(T('d'), 'wb').write(data); ssl('cms', '-sign', '-binary', '-in', T('d'), '-signer', T(who.id + '.pem'), '-inkey', T(who.id + '.key'), '-md', md, '-outform', 'DER', '-out', T('o'), *([] if detached else ['-nodetach']), *extra); return open(T('o'), 'rb').read()
    return f

# ---- just enough DER to change a finished signature
def tree(b, i=0):
    """[tag, children or bytes], next position"""
    t = b[i]; n = b[i + 1]; j = i + 2
    if n & 128: k = n & 127; n = int.from_bytes(b[j:j + k], 'big'); j += k
    if t & 32:
        c = []; p = j
        while p < j + n: x, p = tree(b, p); c.append(x)
        return [t, c], j + n
    return [t, b[j:j + n]], j + n
def der(x):
    v = b''.join(map(der, x[1])) if isinstance(x[1], list) else x[1]; n = len(v)
    return bytes([x[0]]) + (bytes([n]) if n < 128 else (lambda q: bytes([128 | len(q)]) + q)(n.to_bytes((n.bit_length() + 7) // 8, 'big'))) + v
signer_info = lambda t: t[1][1][1][0][1][-1][1][0]
def edit(b, f): t, _ = tree(b); f(t); return der(t)

# ---- time stamps
def stamper(who):
    open(T('ts.cnf'), 'w').write(f"[tsa]\ndefault_tsa=t\n[t]\nserial={T('serial').replace(chr(92), '/')}\ncrypto_device=builtin\nsigner_cert={T(who.id + '.pem').replace(chr(92), '/')}\ncerts={T(who.id + '.pem').replace(chr(92), '/')}\nsigner_key={T(who.id + '.key').replace(chr(92), '/')}\nsigner_digest=sha256\ndefault_policy=1.2.3.4.1\ndigests=sha256\naccuracy=secs:1\nordering=yes\ntsa_name=yes\ness_cert_id_chain=no\ness_cert_id_alg=sha256\n"); open(T('serial'), 'w').write('01')
    def f(data):
        open(T('q'), 'wb').write(data); ssl('ts', '-query', '-data', T('q'), '-sha256', '-cert', '-out', T('q.tsq')); ssl('ts', '-reply', '-queryfile', T('q.tsq'), '-config', T('ts.cnf'), '-token_out', '-out', T('q.tsr')); return open(T('q.tsr'), 'rb').read()
    return f
def with_stamp(sign, stamp, wrong=False):
    def f(data):
        def add(t): si = signer_info(t); tok = stamp(si[1][-1][1] + (b'x' if wrong else b'')); si[1].append([0xA1, [[0x30, [[6, bytes.fromhex('2a864886f70d010910020e')], [0x31, [tree(tok)[0]]]]]]])
        return edit(sign(data), add)
    return f

# ---- PDFs
def plain(n=1, text='Agreement'):
    objs = {1: '<</Type/Catalog/Pages 2 0 R>>', 2: f'<</Type/Pages/Count {n}/Kids[{" ".join(f"{4 + 2 * i} 0 R" for i in range(n))}]>>', 3: '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'}
    for i in range(n): s = f'BT /F1 18 Tf 72 740 Td ({text}, page {i + 1}) Tj 0 -40 Td /F1 12 Tf (The price is 1000 dollars.) Tj ET'; objs[4 + 2 * i] = f'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents {5 + 2 * i} 0 R>>'; objs[5 + 2 * i] = f'<</Length {len(s)}>>\nstream\n{s}\nendstream'
    b = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'; at = []
    for k in sorted(objs): at.append(len(b)); b += f'{k} 0 obj\n{objs[k]}\nendobj\n'.encode()
    x = len(b); return b + f'xref\n0 {len(at) + 1}\n0000000000 65535 f \n'.encode() + b''.join(b'%010d 00000 n \n' % o for o in at) + f'trailer\n<</Size {len(at) + 1}/Root 1 0 R>>\nstartxref\n{x}\n%%EOF\n'.encode()
def rev(b, objs, extra=''):
    """Adds objects at the end of a PDF, the way every program saves a signed one."""
    d = pymupdf.open(stream=b, filetype='pdf'); root = int(re.search(r'/Root (\d+)', d.pdf_trailer()).group(1)); prev = int(re.findall(rb'startxref\s+(\d+)', b)[-1]); size = max([d.xref_length()] + [k + 1 for k in objs]); out = b if b.endswith(b'\n') else b + b'\n'; at = {}
    for k, v in objs.items(): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + (v if isinstance(v, bytes) else v.encode('latin1')) + b'\nendobj\n'
    x = len(out); out += b'xref\n' + b''.join(f'{k} 1\n{at[k]:010d} 00000 n \n'.encode() for k in sorted(at)) + f'trailer\n<</Size {size}/Root {root} 0 R/Prev {prev}{extra}>>\nstartxref\n{x}\n%%EOF\n'.encode(); return out
def set_key(src, key, val): src = re.sub(rf'/{key}\s*(\[.*?\]|<<.*?>>|\d+ 0 R)', '', src, flags=re.S); i = src.rindex('>>'); return src[:i] + f'/{key} {val}' + src[i:]
def sign(b, by, sub='adbe.pkcs7.detached', room=9000, pre='', post='', ranges=None, info='', field=True, extra='', typ='Sig', mdp=''):
    d = pymupdf.open(stream=b, filetype='pdf'); n = d.xref_length(); root = int(re.search(r'/Root (\d+)', d.pdf_trailer()).group(1)); page = d[0].xref; cat = d.xref_object(root); pg = d.xref_object(page); old = re.search(r'/Fields\s*\[(.*?)\]', cat, re.S); olda = re.search(r'/Annots\s*\[(.*?)\]', pg, re.S)
    count = len(re.findall(r'0 R', old.group(1))) if old else 0
    sig = f'<</Type/{typ}/Filter/Adobe.PPKLite/SubFilter/{sub}{info}{mdp}/ByteRange [0 0000000000 0000000000 0000000000]/Contents {pre}<{"0" * room}>{post}>>'
    objs = {n: sig, n + 1: f'<</Type/Annot/Subtype/Widget/FT/Sig/F 132/T(Signature{count + 1})/V {n} 0 R/Rect[0 0 0 0]/P {page} 0 R>>'}
    if field: objs[root] = set_key(cat, 'AcroForm', f'<</Fields[{old.group(1) if old else ""} {n + 1} 0 R]/SigFlags 3>>'); objs[page] = set_key(pg, 'Annots', f'[{olda.group(1) if olda else ""} {n + 1} 0 R]')
    out = rev(b, objs, extra); g = re.search(rb'/Contents ' + pre.encode() + rb'<0{%d}>' % room, out); a = g.start() + len('/Contents ' + pre); z = g.end()
    r = (ranges or (lambda a, z, n: (0, a, z, n - z)))(a, z, len(out)); out = out.replace(b'/ByteRange [0 0000000000 0000000000 0000000000]', b'/ByteRange [%d %010d %010d %010d]' % r); data = out[r[0]:r[0] + r[1]] + out[r[2]:r[2] + r[3]]
    h = by(data).hex().encode(); assert len(h) <= room, len(h); return out[:a + 1] + h + b'0' * (room - len(h)) + out[a + 1 + room:]
def add_page(b):
    d = pymupdf.open(stream=b, filetype='pdf'); n = d.xref_length(); root = int(re.search(r'/Root (\d+)', d.pdf_trailer()).group(1)); pages = int(re.search(r'/Pages (\d+)', d.xref_object(root)).group(1)); kids = re.search(r'/Kids\s*\[(.*?)\]', d.xref_object(pages), re.S).group(1); s = 'BT /F1 18 Tf 72 700 Td (Added later) Tj ET'
    return rev(b, {n: f'<</Length {len(s)}>>stream\n{s}\nendstream', n + 1: f'<</Type/Page/Parent {pages} 0 R/MediaBox[0 0 595 842]/Contents {n} 0 R/Resources<</Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>', pages: f'<</Type/Pages/Count {len(d) + 1}/Kids[{kids} {n + 1} 0 R]>>'})
def flip(b, at, to=None): assert 0 <= at < len(b); return b[:at] + bytes([to if to is not None else b[at] ^ 1]) + b[at + 1:]
def inside(b, f):
    """Changes the finished signature itself."""
    g = re.search(rb'/Contents <([0-9a-f]+)>', b); raw = bytes.fromhex(g.group(1).decode()); t, n = tree(raw); new = f(raw[:n]).hex().encode(); room = g.end(1) - g.start(1); return b[:g.start(1)] + new + b'0' * (room - len(new)) + b[g.end(1):]
def save(n, b): open(os.path.join(OUT, n + '.pdf'), 'wb').write(b)

amal, zoe, tsa = Who('Amal Example'), Who('Zoë Müller عائشہ', 'Büro Beispiel'), Who('Example Time Service', tsa=True)
good = sign(plain(2), cms(amal), info='/Reason(I agree)/Location(Leeds)/M(D:20261230120000Z)'); save('good', good); text = good.index(b'1000 dollars')
save('changed-text', flip(good, text)); save('changed-end', flip(good, good.rindex(b'startxref') - 3)); save('cut-short', good[:-60])
save('added-page', add_page(good)); two = sign(good, cms(zoe)); save('two', two); save('two-changed', flip(two, text)); save('two-second-changed', flip(two, two.rindex(b'/SigFlags 3') + 10, ord('1')))
save('changed-signature', inside(good, lambda b: flip(b, len(b) - 10))); save('changed-time', inside(good, lambda b: flip(b, b.rindex(bytes.fromhex('2a864886f70d010905')) + 20)))
other = Who('Mallory Example', serial=amal.cert.serial_number)
def swap(t): t[1][1][1][0][1][3] = [0xA0, [tree(other.cert.public_bytes(ser.Encoding.DER))[0]]]
save('other-certificate', inside(good, lambda b: edit(b, swap))); save('no-certificate', sign(plain(), cms(amal, '-nocerts')))
save('expired', sign(plain(), cms(Who('Old Certificate', a=now - 900 * day, b=now - 200 * day)))); save('expired-since', sign(plain(), cms(Who('Short Certificate', b=now + dt.timedelta(minutes=2))))); save('self-signed', sign(plain(), cms(Who('Self Made', own=True))))
save('ecdsa', sign(plain(), cms(Who('Curve Example', key=ec.generate_private_key(ec.SECP256R1()))))); save('ecdsa-384', sign(plain(), cms(Who('Curve Example', key=ec.generate_private_key(ec.SECP384R1())), md='sha384')))
save('pss', sign(plain(), cms(amal, '-keyopt', 'rsa_padding_mode:pss'))); save('sha512', sign(plain(), cms(amal, md='sha512'))); save('no-attributes', sign(plain(), cms(amal, '-noattr'))); save('key-id', sign(plain(), cms(Who('Key Id'), '-cades')))
save('brainpool', sign(plain(), cms(Who('Rare Curve', key=ec.generate_private_key(ec.BrainpoolP256R1()))))); save('md5', sign(plain(), cms(amal, md='md5')))
save('sha1', sign(plain(), cms(amal, md='sha1'))); save('old-sha1', sign(plain(), lambda d: cms(amal, md='sha1', detached=False)(hashlib.sha1(d).digest()), sub='adbe.pkcs7.sha1'))
save('raw-rsa', sign(plain(), lambda d: der([4, amal.key.sign(d, padding.PKCS1v15(), hashes.SHA1())]), sub='adbe.x509.rsa_sha1', info=f'/Cert<{amal.cert.public_bytes(ser.Encoding.DER).hex()}>'))
save('stamped', sign(plain(), with_stamp(cms(amal), stamper(tsa)))); save('wrong-stamp', sign(plain(), with_stamp(cms(amal), stamper(tsa), wrong=True))); save('document-stamp', sign(plain(), stamper(tsa), sub='ETSI.RFC3161', typ='DocTimeStamp')); save('stamp-changed', flip(sign(plain(), stamper(tsa), sub='ETSI.RFC3161', typ='DocTimeStamp'), 400))
# Holes: a signature that leaves part of the file out, with words that look fine.
save('hole', sign(plain(), cms(amal), post='/Hidden(pay 9000)', ranges=lambda a, z, n: (0, a, z + 17, n - z - 17))); save('late-start', sign(plain(), cms(amal), ranges=lambda a, z, n: (9, a - 9, z, n - z))); save('early-end', sign(plain(), cms(amal), ranges=lambda a, z, n: (0, a, z, n - z - 300))); save('attached', sign(plain(), cms(amal, detached=False)))
# A second byte range inside someone else's file content, carried in without its own signature being right.
wrong = sign(plain(), lambda d: cms(amal, detached=False)(b'some other file')); save('other-content', wrong)
save('certified', sign(plain(), cms(amal), mdp='/Reference[<</Type/SigRef/TransformMethod/DocMDP/TransformParams<</Type/TransformParams/P 1/V/1.2>>>>]')); save('removed', sign(plain(), cms(amal), field=False))
b = plain(); d = pymupdf.open(stream=b, filetype='pdf'); n = d.xref_length(); root = int(re.search(r'/Root (\d+)', d.pdf_trailer()).group(1)); save('mangled', good.replace(b'/Type/Sig/Filter', b'/Type/Sig<(Filter', 1)); save('empty-field', rev(b, {n: f'<</Type/Annot/Subtype/Widget/FT/Sig/T(Sign here)/Rect[72 72 200 120]/P {d[0].xref} 0 R>>', root: set_key(d.xref_object(root), 'AcroForm', f'<</Fields[{n} 0 R]>>')}))
d = pymupdf.open(); p = d.new_page(); p.insert_text((72, 100), 'Signed: Amal Example', fontsize=18); s = p.new_shape(); s.draw_bezier((80, 160), (120, 100), (160, 220), (240, 140)); s.finish(width=2); s.commit(); save('drawn', d.tobytes())
save('embedded', (lambda e: (e.embfile_add('signed.pdf', good, filename='signed.pdf'), e.tobytes(deflate=False))[1])(pymupdf.open(stream=plain(), filetype='pdf')))
for n, user in (('locked-open', ''), ('locked-password', 'pw')):
    e = pymupdf.open(stream=plain(), filetype='pdf').tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw=user, owner_pw='owner', use_objstms=0); t = e[e.rindex(b'trailer'):]; enc = t[t.index(b'/Encrypt'):t.rindex(b'>>')].decode('latin1'); ids = re.search(rb'/ID\s*\[.*?\]', t, re.S).group(0).decode('latin1')
    real = pymupdf.open; pymupdf.open = lambda *a, **k: (lambda q: (q.authenticate('owner'), q)[1])(real(*a, **k)); save(n, sign(e, cms(amal), extra=enc + ids)); pymupdf.open = real
print({f: os.path.getsize(os.path.join(OUT, f)) for f in sorted(os.listdir(OUT))})
