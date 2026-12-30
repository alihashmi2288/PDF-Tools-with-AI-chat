"""Small made-up MOBI books, written byte by byte: PalmDOC packing, plain text, Windows letters, UTF-8 with Urdu, pictures, links and a contents page.
They follow the published layout but aren't from a real book program. Already run; results are in tests/samples/mobi: python tests/make-mobi-fixtures.py"""
import io, os, struct
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'samples', 'mobi'); os.makedirs(OUT, exist_ok=True)
def pack(d):
    o = bytearray(); i = 0
    while i < len(d):
        best = 0
        for n in range(min(10, len(d) - i), 2, -1):
            k = d.rfind(d[i:i + n], max(0, i - 2047), i)
            if k >= 0: best, back = n, i - k; break
        if best: o += struct.pack('>H', 0x8000 | back << 3 | best - 3); i += best; continue
        c = d[i]
        if c == 32 and i + 1 < len(d) and 0x40 <= d[i + 1] < 0x80: o.append(d[i + 1] ^ 0x80); i += 2; continue
        if c == 0 or 9 <= c < 0x80: o.append(c); i += 1; continue
        n = 1
        while n < 8 and i + n < len(d) and (d[i + n] >= 0x80 or 1 <= d[i + n] < 9): n += 1
        o.append(n); o += d[i:i + n]; i += n
    return bytes(o)
def picture(colour, kind='PNG', size=(300, 200)): b = io.BytesIO(); Image.new('RGB', size, colour).save(b, kind); return b.getvalue()
def book(name, html, title, author, enc='utf-8', packed=2, pics=(), drm=0, cover=None, tail=False):
    text = html.encode(enc); chunks = [text[i:i + 4096] for i in range(0, len(text), 4096)]
    recs = [(pack(c) if packed == 2 else c) + (b'\x00' if tail else b'') for c in chunks]; first = 1 + len(recs); T = title.encode(enc)
    ex = [(100, author.encode(enc)), (503, T)] + ([(201, struct.pack('>I', cover))] if cover is not None else []); e = b''.join(struct.pack('>II', t, 8 + len(d)) + d for t, d in ex); e = b'EXTH' + struct.pack('>II', 12 + len(e), len(ex)) + e; e += b'\0' * (-len(e) % 4)
    h = bytearray(232); put = lambda at, v: h.__setitem__(slice(at - 16, at - 12), struct.pack('>I', v)); h[:4] = b'MOBI'; put(20, 232); put(24, 2); put(28, 65001 if enc == 'utf-8' else 1252); put(32, 1234); put(36, 6); put(84, 248 + len(e)); put(88, len(T)); put(108, first); put(128, 0x40); put(240, 1 if tail else 0); put(244, 0xffffffff)
    r0 = struct.pack('>HHIHHHH', packed, 0, len(text), len(recs), 4096, drm, 0) + bytes(h) + e + T + b'\0' * 4; all_ = [r0] + recs + list(pics); at = 78 + 8 * len(all_) + 2; idx = b''
    for i, r in enumerate(all_): idx += struct.pack('>II', at, i); at += len(r)
    open(os.path.join(OUT, name), 'wb').write(name.encode()[:31].ljust(32, b'\0') + b'\0' * 28 + b'BOOKMOBI' + b'\0' * 8 + struct.pack('>H', len(all_)) + idx + b'\0\0' + b''.join(all_))
def place(html, enc='utf-8'):
    """Fills {name} with the byte position of {{name}}."""
    import re
    names = re.findall(r'\{\{(\w+)\}\}', html); h = re.sub(r'(?<!\{)\{(\w+)\}(?!\})', r'0000000000', html); at = {}; keys = re.findall(r'(?<!\{)\{(\w+)\}(?!\})', html)
    for n in names: at[n] = len(h.split('{{' + n + '}}')[0].encode(enc)); h = h.replace('{{' + n + '}}', '', 1)
    for k in keys: h = h.replace('0000000000', f'{at[k]:010d}', 1)
    return h
long = ''.join(f'<p>Paragraph {i} of the first chapter. The garden was quiet and the gate stood open all morning, as it had the day before.</p>' for i in range(1, 60))
main = place('<html><head><guide><reference type="toc" title="Contents" filepos={toc} /></guide></head><body>{{toc}}<h2>Contents</h2><p><a filepos={one}>One: The gate</a><br></p><blockquote><p><a filepos={inner}>A smaller part</a></p></blockquote><p><a filepos={two}>Two: Café &amp; اردو</a></p><mbp:pagebreak/>{{one}}<h1>One: The gate</h1>' + long + '{{inner}}<h2>A smaller part</h2><p>Some <i>slanted</i> and <b>bold</b> words, and <a href="https://example.com/seeds">a web link</a>.</p><p align="center"><img recindex="00002"></p><mbp:pagebreak/>{{two}}<h1>Two: Café</h1><p>Zoë went to the café. “Quoted”, she said — twice.</p><p dir="rtl">یہ کتاب کا دوسرا باب ہے</p><p><a filepos={inner}>Back to the smaller part</a></p></body></html>')
book('garden.mobi', main, 'The Garden Gate', 'Amal Example', pics=[picture('navy', 'JPEG', (400, 600)), picture('green')], cover=0, tail=True)
book('plain.mobi', '<html><head></head><body><p>Caf\xe9 \u201cplain\u201d words.</p><img recindex="00001"><img recindex="00009"></body></html>', 'Plain caf\xe9', 'Zo\xeb Example', enc='cp1252', packed=1, pics=[picture('red', 'GIF')])
book('locked.mobi', main, 'Locked', 'Shop', drm=2)
g = open(os.path.join(OUT, 'garden.mobi'), 'rb').read(); open(os.path.join(OUT, 'cut.mobi'), 'wb').write(g[:900]); open(os.path.join(OUT, 'kfx.azw3'), 'wb').write(b'CONT\x02\x00' + b'\0' * 200); open(os.path.join(OUT, 'store.azw'), 'wb').write(b'\xeaDRMION\xee' + b'\0' * 200)
print(sorted(os.listdir(OUT)))
