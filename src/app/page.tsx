import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORIES, TOOLS, toolBySlug, toolPath, type Tool } from '@/lib/tools';
import { Glyph } from '@/components/home/Glyph';
import { Groups } from '@/components/home/Groups';
import { Start } from '@/components/home/Start';
import { JsonLd } from '@/components/shell/JsonLd';
import { MAKER, SITE_URL } from '@/lib/site';

export const metadata: Metadata = { alternates: { canonical: '/' } };

const POPULAR = ['merge', 'compress', 'edit', 'sign', 'pdf-to-docx', 'split', 'organize', 'ocr', 'image-to-pdf', 'protect', 'redact', 'compare'].map((s) => toolBySlug(s)!);
const SHORT: Partial<Record<Tool['cat'], string>> = { from: 'From PDF', to: 'To PDF' };
const GROUPS = [{ id: 'popular', name: 'Most used' }, { id: 'all', name: 'All', count: TOOLS.length }, ...CATEGORIES.map((c) => ({ id: c.id, name: SHORT[c.id] ?? c.name, count: TOOLS.filter((t) => t.cat === c.id).length }))];

const Cards = ({ tools }: { tools: Tool[] }) => (
  <ul className="cards">{tools.map((t) => (
    <li key={t.slug}><Link href={toolPath(t)}><Glyph slug={t.slug} /><b>{t.name}</b><span>{t.brief ?? t.desc}</span></Link></li>
  ))}</ul>
);

export default function Home() {
  return (
    <>
      <JsonLd data={{ '@graph': [
        { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: 'Mittenfold', alternateName: new URL(SITE_URL).host, inLanguage: 'en', creator: MAKER, publisher: { '@id': `${SITE_URL}/#organization` } },
        { '@type': 'Organization', '@id': `${SITE_URL}/#organization`, url: `${SITE_URL}/`, name: 'Mittenfold', logo: `${SITE_URL}/icon-512.png`, founder: { '@id': MAKER['@id'] } },
      ] }} />
      <section className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 pb-4 pt-5 sm:gap-6 sm:pb-6 sm:pt-8 lg:grid-cols-2 lg:gap-12">
        <div>
          <h1 className="text-[clamp(1.9rem,3.4vw,2.75rem)] leading-[1.04] tracking-[-.035em]">Free PDF tools that run on your device</h1>
          <p className="mt-2 max-w-[54ch] text-soft sm:mt-3 sm:text-lg">No account. <Link href="/privacy" className="underline">Files stay on your device</Link>. Ask AI sends only the text, and tells you first.</p>
        </div>
        <Start />
      </section>

      <section aria-labelledby="tools" className="shelf">
        <h2 id="tools" className="sr-only">Tools</h2>
        <Groups groups={GROUPS} />
        <div className="tray">
          <div data-set="popular">
            <h3 className="sr-only">Most used</h3>
            <Cards tools={POPULAR} />
            <a href="#all" className="flex min-h-12 items-center justify-center border-t border-line px-4 py-3 font-semibold text-blue-text hover:bg-blue-wash focus-visible:-outline-offset-4">See all {TOOLS.length} tools</a>
          </div>
          {CATEGORIES.map((c) => (
            <div key={c.id} data-set={c.id}>
              <div className="flex flex-wrap items-baseline gap-x-3 px-4 py-2.5"><h3 className="text-lg">{c.name}</h3><p className="text-[.9375rem] text-soft">{c.blurb}</p></div>
              <Cards tools={TOOLS.filter((t) => t.cat === c.id)} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
