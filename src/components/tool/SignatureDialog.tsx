'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { canvasBlob } from '@/lib/engine/basics';
import { holdTouch } from './common';

const HANDS = ['"Segoe Script", "Bradley Hand", "Snell Roundhand", cursive', '"Brush Script MT", "Apple Chancery", cursive', 'Georgia, "Times New Roman", serif'];
const INKS = [['#14181f', 'Black'], ['#1e40af', 'Blue'], ['#b91c1c', 'Red']];

/** Cuts empty space around the ink so the signature sits exactly where it is placed. */
async function trim(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!, { data } = g.getImageData(0, 0, c.width, c.height);
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (data[(y * c.width + x) * 4 + 3] > 12) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return null;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 9; out.height = y1 - y0 + 9;
  out.getContext('2d')!.drawImage(c, 4 - x0, 4 - y0);
  return canvasBlob(out, 'image/png');
}

export function SignatureDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (b: Blob) => void }) {
  const dlg = useRef<HTMLDialogElement>(null), pad = useRef<HTMLCanvasElement>(null);
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw'), [ink, setInk] = useState(INKS[0][0]), [name, setName] = useState(''), [hand, setHand] = useState(0);
  const [strokes, setStrokes] = useState<[number, number][][]>([]), [error, setError] = useState(''), [picture, setPicture] = useState<File>(), [clean, setClean] = useState(true);
  const drawing = useRef(false);
  useEffect(() => { if (open) { dlg.current?.showModal(); setError(''); } else dlg.current?.close(); }, [open]);

  const paint = (c: HTMLCanvasElement, W: number, H: number) => {
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.strokeStyle = g.fillStyle = ink; g.lineWidth = W / 190; g.lineCap = g.lineJoin = 'round';
    for (const s of strokes) {
      g.beginPath();
      if (s.length < 3) { g.arc(s[0][0] * W, s[0][1] * H, g.lineWidth / 1.6, 0, 7); g.fill(); continue; }
      g.moveTo(s[0][0] * W, s[0][1] * H);
      for (let i = 1; i < s.length - 1; i++) g.quadraticCurveTo(s[i][0] * W, s[i][1] * H, ((s[i][0] + s[i + 1][0]) / 2) * W, ((s[i][1] + s[i + 1][1]) / 2) * H);
      g.lineTo(s.at(-1)![0] * W, s.at(-1)![1] * H);
      g.stroke();
    }
  };
  useEffect(() => { if (pad.current && tab === 'draw') paint(pad.current, 1080, 400); });
  const at = (e: { clientX: number; clientY: number }): [number, number] => { const r = pad.current!.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };

  const use = async () => {
    const c = document.createElement('canvas');
    if (tab === 'draw') paint(c, 1080, 400);
    else if (tab === 'type') {
      c.width = 1800; c.height = 460;
      const g = c.getContext('2d')!;
      let size = 200;
      do { g.font = `${size}px ${HANDS[hand]}`; size -= 10; } while (g.measureText(name).width > 1600 && size > 20);
      g.fillStyle = ink; g.textBaseline = 'middle'; g.fillText(name.trim(), 90, 230);
    } else {
      if (!picture) return setError('Choose a picture of your signature first.');
      try {
        const bmp = await createImageBitmap(picture), k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
        c.width = bmp.width * k; c.height = bmp.height * k;
        const g = c.getContext('2d')!;
        g.drawImage(bmp, 0, 0, c.width, c.height);
        if (clean) { // Turn paper see-through, keeping soft edges on the ink.
          const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
          for (let i = 0; i < d.length; i += 4) { const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; d[i + 3] = Math.min(d[i + 3], Math.max(0, Math.min(255, (200 - l) * 4))); }
          g.putImageData(im, 0, 0);
        }
      } catch { return setError('That picture couldn’t be opened. Try a JPG or PNG.'); }
    }
    const blob = await trim(c);
    if (!blob) return setError(tab === 'draw' ? 'Draw your signature in the box first.' : tab === 'type' ? 'Type your name first.' : 'No ink was found in that picture. Try turning off “Remove the paper background”.');
    onDone(blob);
  };

  return (
    <dialog ref={dlg} onClose={onClose} aria-label="Your signature" className="m-auto w-[min(36rem,calc(100vw-1.5rem))] rounded-lg border border-line bg-sheet p-5 text-ink backdrop:bg-black/50">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-xl">Your signature</h2><button className="btn btn-quiet btn-icon" aria-label="Close" onClick={onClose}><X /></button></div>
      <div className="grid gap-4">
        <div className="seg" role="group" aria-label="How to sign">{(['draw', 'type', 'upload'] as const).map((t) => <label key={t}><input type="radio" name="sig" checked={tab === t} onChange={() => { setTab(t); setError(''); }} /><span>{{ draw: 'Draw', type: 'Type', upload: 'Upload' }[t]}</span></label>)}</div>
        {tab === 'draw' && <div className="relative">
          <canvas ref={pad} data-testid="pad" aria-label="Signature pad" className="aspect-[27/10] w-full touch-none rounded-md border border-line-strong bg-white" style={{ cursor: 'crosshair' }}
            onPointerDown={(e) => { holdTouch(e); e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; const p = at(e); setStrokes((s) => [...s, [p]]); }}
            onPointerMove={(e) => { if (!drawing.current) return; const more = (e.nativeEvent.getCoalescedEvents?.() ?? []).map(at); const add = more.length ? more : [at(e)]; setStrokes((s) => [...s.slice(0, -1), [...s.at(-1)!, ...add]]); }}
            onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} />
          <span aria-hidden className="pointer-events-none absolute inset-x-8 bottom-[22%] border-b border-dashed border-slate-400" />
          {strokes.length > 0 && <button className="btn btn-sm absolute right-2 top-2" onClick={() => setStrokes([])}>Clear</button>}
        </div>}
        {tab === 'type' && <>
          <input className="field" dir="auto" aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="grid gap-2">{HANDS.map((h, i) => <button key={i} aria-pressed={hand === i} className="btn min-h-16 justify-start overflow-hidden !bg-white text-3xl font-normal aria-pressed:ring-2 aria-pressed:ring-blue" style={{ fontFamily: h, color: ink }} onClick={() => setHand(i)}>{name || 'Your name'}</button>)}</div>
        </>}
        {tab === 'upload' && <>
          <input type="file" accept="image/*" aria-label="Picture of your signature" className="field file:mr-3 file:border-0 file:bg-transparent file:font-semibold file:text-blue-text" onChange={(e) => setPicture(e.target.files?.[0])} />
          <label className="flex items-center gap-3"><input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />Remove the paper background</label>
        </>}
        {tab !== 'upload' && <div className="flex items-center gap-3" role="group" aria-label="Ink">{INKS.map(([c, n]) => <button key={c} aria-label={n} aria-pressed={ink === c} className="size-10 rounded-full border-4 border-sheet aria-pressed:ring-2 aria-pressed:ring-blue" style={{ background: c }} onClick={() => setInk(c)} />)}</div>}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-main min-h-12" onClick={use}>Use this signature</button>
      </div>
    </dialog>
  );
}
