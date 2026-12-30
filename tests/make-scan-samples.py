"""Made-up "photos" of paper on a desk, with the true corners written down, to measure how well the edges are found.
Already run; the results are in tests/samples/scan. Needs Pillow and numpy: python tests/make-scan-samples.py"""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'samples', 'scan'); os.makedirs(OUT, exist_ok=True)
random.seed(7); np.random.seed(7)
FONT = 'C:/Windows/Fonts/arial.ttf'

def sheet(kind, w=1240, h=1754):
    im = Image.new('RGB', (w, h), (250, 249, 245)); d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, 30); big = ImageFont.truetype(FONT, 64)
    if kind == 'blank': return im
    if kind == 'receipt':
        f = ImageFont.truetype(FONT, 44)
        for i in range(24): d.text((60, 60 + i * 66), f'Item {i + 1}', font=f, fill=(40, 40, 40)); d.text((w - 260, 60 + i * 66), f'{i * 1.37 + 2:.2f}', font=f, fill=(40, 40, 40))
        return im
    d.text((110, 100), 'Garden club report', font=big, fill=(20, 40, 120))
    words = 'the club met on monday and agreed to plant new trees beside the old wall before the rain comes back again'.split()
    y = 230
    while y < h - 130:
        if kind == 'table' and 700 < y < 1200:
            for r in range(6): d.rectangle([110, 700 + r * 80, w - 110, 780 + r * 80], outline=(0, 0, 0), width=4)
            for c in range(1, 4): d.line([110 + c * 255, 700, 110 + c * 255, 1180], fill=(0, 0, 0), width=4)
            y = 1240; continue
        if kind == 'photo' and 600 < y < 1100:
            g = np.zeros((480, w - 220, 3), np.uint8); g[..., 0] = np.linspace(20, 200, w - 220); g[..., 1] = np.linspace(40, 120, 480)[:, None]; g[..., 2] = 90; im.paste(Image.fromarray(g), (110, 610)); y = 1130; continue
        x = 110
        while x < w - 260: t = random.choice(words); d.text((x, y), t, font=f, fill=(30, 30, 30)); x += d.textlength(t + ' ', font=f)
        y += 46
    return im

def desk(kind, W, H):
    y, x = np.mgrid[0:H, 0:W].astype(np.float32); n = np.random.normal(0, 1, (H, W)).astype(np.float32)
    if kind == 'wood': v = 0.5 + 0.12 * np.sin(y / 9 + 3 * np.sin(x / 260)) + 0.05 * np.sin(y / 2.3) + n * 0.02; a = np.stack([v * 190, v * 130, v * 80], -1)
    elif kind == 'planks': v = 0.55 + n * 0.02 + 0.06 * np.sin(x / 7 + 2 * np.sin(y / 200)); v[(y % 260) < 7] = 0.18; a = np.stack([v * 200, v * 150, v * 100], -1)
    elif kind == 'dark': v = 0.13 + n * 0.012; a = np.stack([v * 255] * 3, -1)
    elif kind == 'light': v = 0.80 + n * 0.012; a = np.stack([v * 235, v * 232, v * 226], -1)
    elif kind == 'grid': v = 0.6 + n * 0.02; v[(x % 90) < 5] = 0.25; v[(y % 90) < 5] = 0.25; a = np.stack([v * 140, v * 170, v * 210], -1)
    else: v = 0.45 + n * 0.02; a = np.stack([v * 90, v * 150, v * 120], -1)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))

def coeffs(dst, src):
    A = []
    for (X, Y), (x, y) in zip(dst, src): A += [[X, Y, 1, 0, 0, 0, -x * X, -x * Y], [0, 0, 0, X, Y, 1, -y * X, -y * Y]]
    return np.linalg.solve(np.array(A, float), np.array([c for p in src for c in p], float))

def make(name, page, bg, quad, W=1500, H=2000, shadow=0.0, clutter=False, blur=0.8, exif=False, noise=3):
    im = desk(bg, W, H); d = ImageDraw.Draw(im)
    if clutter: d.rounded_rectangle([W * .02, H * .02, W * .16, H * .5], 30, fill=(30, 30, 34)); d.ellipse([W * .8, H * .82, W * 1.05, H * 1.03], fill=(200, 60, 40)); d.line([(0, H * .97), (W, H * .9)], fill=(240, 220, 60), width=26)
    q = [(x * W, y * H) for x, y in quad]
    if page:
        s = sheet(page, *( (700, 1754) if page == 'receipt' else (1240, 1754))); w, h = s.size; c = coeffs(q, [(0, 0), (w, 0), (w, h), (0, h)])
        sh = Image.new('L', (W, H), 0); ImageDraw.Draw(sh).polygon([(x + 10, y + 14) for x, y in q], fill=110); im = Image.composite(Image.new('RGB', (W, H), (0, 0, 0)), im, sh.filter(ImageFilter.GaussianBlur(10)))
        big = 2; warp = s.transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC); m = Image.new('L', (W * big, H * big), 0); ImageDraw.Draw(m).polygon([(x * big, y * big) for x, y in q], fill=255); im = Image.composite(warp, im, m.resize((W, H), Image.LANCZOS))
    a = np.asarray(im).astype(np.float32); y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    if shadow: a *= (1 - shadow * (1 / (1 + np.exp(-(x + y * 0.6 - W * 0.9) / 90))))[..., None]; a *= (1 - shadow * 0.4 * (y / H))[..., None]
    a += np.random.normal(0, noise, a.shape); im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(blur)); kw = {}
    if exif:
        e = Image.Exif(); e[0x010F] = 'ExampleCam'; e[0x0110] = 'Model Nine'; e[0x0112] = 6; g = e.get_ifd(0x8825); g[1] = 'N'; g[2] = (51.0, 30.0, 0.0); g[3] = 'W'; g[4] = (0.0, 7.0, 0.0); im = im.transpose(Image.ROTATE_90); kw['exif'] = e
    im.save(os.path.join(OUT, name + '.jpg'), quality=68, **kw); return {'quad': [[round(x, 4), round(y, 4)] for x, y in quad] if page else None, 'w': W, 'h': H}

def view(rx, ry, rz, d, ox=0, oy=0, ratio=1754 / 1240, W=1500, H=2000, f=.74):
    """Where a real camera would see the corners of a sheet tilted by these angles (in degrees)."""
    rx, ry, rz = map(math.radians, (rx, ry, rz)); q = []
    for x, y in [(-.5, -ratio / 2), (.5, -ratio / 2), (.5, ratio / 2), (-.5, ratio / 2)]:
        x, y = x * math.cos(rz) - y * math.sin(rz), x * math.sin(rz) + y * math.cos(rz); y, z = y * math.cos(rx), y * math.sin(rx); x, z = x * math.cos(ry) + z * math.sin(ry), -x * math.sin(ry) + z * math.cos(ry); F = f * max(W, H); q.append((.5 + F * (x + ox) / (z + d) / W, .5 + F * (y + oy) / (z + d) / H))
    assert all(0.02 < v < .98 for p in q for v in p), q
    return q
Q = view(6, -4, 1, 1.45)
truth = {
    'plain': make('plain', 'text', 'dark', Q), 'angled': make('angled', 'text', 'wood', view(-34, 12, 6, 1.9, .02, -.03)), 'turned': make('turned', 'text', 'green', view(8, 6, 24, 1.75)),
    'light': make('light', 'text', 'light', view(-10, 3, -2, 1.45)), 'shadow': make('shadow', 'text', 'wood', Q, shadow=.6), 'planks': make('planks', 'text', 'planks', view(-14, -8, 2, 1.6)),
    'grid': make('grid', 'text', 'grid', view(12, 9, -3, 1.55)), 'clutter': make('clutter', 'text', 'green', view(-9, 5, 1, 1.65, .05, -.02), clutter=True), 'table': make('table', 'table', 'dark', Q),
    'photo': make('photo', 'photo', 'wood', Q), 'blank': make('blank', 'blank', 'wood', Q), 'receipt': make('receipt', 'receipt', 'dark', view(-7, 2, 1, 2.3, ratio=1754 / 700)), 'sideways': make('sideways', 'text', 'wood', view(-20, 6, 2, 2.2, W=2000, H=1500), W=2000, H=1500),
    'phone': make('phone', 'text', 'wood', Q, exif=True), 'nothing': make('nothing', None, 'wood', Q), 'nothing-grid': make('nothing-grid', None, 'grid', Q), 'dim': make('dim', 'text', 'dark', Q, shadow=.75, noise=7, blur=1.4),
}
json.dump(truth, open(os.path.join(OUT, 'corners.json'), 'w'), indent=1); print({k: os.path.getsize(os.path.join(OUT, k + '.jpg')) // 1024 for k in truth})
