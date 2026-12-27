/** A small drawing of what each tool does to a page. Paper is white, change is blue, marks are highlighter yellow. */
const P = ({ x = 0, y = 0, w = 30, h = 40, lines = true, on = false, r = 0 }: { x?: number; y?: number; w?: number; h?: number; lines?: boolean; on?: boolean; r?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${r} ${w / 2} ${h / 2})`}>
    <path d={`M0 0h${w - 7}l7 7v${h - 7}H0z`} fill={on ? 'var(--blue)' : 'var(--sheet)'} stroke={on ? 'var(--blue)' : 'var(--line-strong)'} strokeWidth="1.5" strokeLinejoin="round" />
    {lines && [0.34, 0.5, 0.66, 0.82].map((t, i) => <path key={t} d={`M5 ${h * t}h${(w - 10) * (i === 3 ? 0.55 : 1)}`} stroke={on ? '#fff' : 'var(--line-strong)'} strokeOpacity={on ? 0.75 : 0.7} strokeWidth="1.75" />)}
  </g>
);
const Arrow = ({ x = 46, y = 28 }) => <path d={`M${x} ${y}h9m-3.5-3.5 3.5 3.5-3.5 3.5`} fill="none" stroke="var(--blue-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />;
const Label = ({ x, t }: { x: number; t: string }) => <g><rect x={x - 3} y="21" width="36" height="16" rx="2" fill="var(--blue)" /><text x={x + 15} y="32.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#fff">{t}</text></g>;

const ART: Record<string, React.ReactNode> = {
  merge: <><P x={4} y={3} r={-6} /><P x={14} y={12} r={5} /><Arrow x={52} /><P x={66} y={8} on /></>,
  split: <><P x={8} y={8} /><Arrow /><P x={64} y={2} w={22} h={24} on /><P x={64} y={30} w={22} h={24} on /></>,
  compress: <><P x={6} y={2} w={39} h={52} /><Arrow x={52} /><P x={68} y={15} w={20} h={26} on lines={false} /></>,
  organize: <><P x={2} y={10} w={26} h={36} /><P x={36} y={2} w={26} h={36} on /><P x={70} y={10} w={26} h={36} /><path d="M49 44v8m-3.5-3.5L49 52l3.5-3.5" fill="none" stroke="var(--blue-text)" strokeWidth="2" strokeLinecap="round" /></>,
  edit: <><P x={26} y={2} w={39} h={52} /><rect x="30" y="24" width="31" height="6.5" fill="var(--mark)" /><path d="M31 27h27" stroke="#14181f" strokeWidth="1.75" /><path d="m62 44 14-14 5 5-14 14-6.5 1.5z" fill="var(--blue)" /></>,
  sign: <><P x={26} y={2} w={39} h={52} /><path d="M32 47h27" stroke="var(--line-strong)" strokeWidth="1.5" /><path d="M36 44c5-14 8-13 7-5s5-6 7-4 0 6 3 5 6-5 9-3 8 1 11-3" fill="none" stroke="var(--blue-text)" strokeWidth="2.5" strokeLinecap="round" /></>,
  redact: <><P x={30} y={2} w={39} h={52} /><path d="M35 26h29M35 34.5h18" stroke="var(--ink)" strokeWidth="6" /></>,
  compare: <><P x={10} y={5} w={34} h={46} /><P x={54} y={5} w={34} h={46} /><rect x="14" y="25" width="26" height="6" fill="#dc2626" opacity=".35" /><rect x="58" y="25" width="26" height="6" fill="var(--mark)" /><path d="M59 28h24" stroke="#14181f" strokeWidth="1.750" /></>,
  ocr: <><rect x="8" y="6" width="34" height="44" fill="var(--line)" stroke="var(--line-strong)" strokeWidth="1.5" /><path d="M13 18l24-2M13 27l24-2M13 36l16-1.5" stroke="var(--soft)" strokeWidth="2.5" strokeOpacity=".5" /><Arrow x={49} /><P x={64} y={6} w={33} h={44} /><rect x="67" y="24" width="26" height="6" fill="var(--mark)" /><path d="M69 27h23" stroke="#14181f" strokeWidth="1.750" /></>,
  'pdf-to-docx': <><P x={8} y={8} /><Arrow /><P x={66} y={8} lines={false} /><Label x={66} t="DOC" /></>,
  'image-to-pdf': <><rect x="4" y="12" width="36" height="30" rx="2" fill="var(--sheet)" stroke="var(--line-strong)" strokeWidth="1.5" /><circle cx="14" cy="21" r="3" fill="var(--mark)" stroke="var(--line-strong)" /><path d="m5 40 11-11 8 8 6-6 9 9z" fill="var(--line-strong)" opacity=".6" /><Arrow x={47} /><P x={64} y={8} lines={false} /><Label x={64} t="PDF" /></>,
  protect: <><P x={30} y={2} w={39} h={52} /><path d="M56 34v-5a6.5 6.5 0 0 1 13 0v5" fill="none" stroke="var(--blue-text)" strokeWidth="2.5" /><rect x="52" y="33" width="21" height="16" rx="2.5" fill="var(--blue)" /><circle cx="62.5" cy="41" r="2.2" fill="#fff" /></>,
};
export const DRAWN = Object.keys(ART);
export const Glyph = ({ slug }: { slug: string }) => <svg viewBox="0 0 100 56" aria-hidden className="h-16 w-auto">{ART[slug]}</svg>;
