import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORIES, TOOLS, toolBySlug, toolPath } from '@/lib/tools';
import { ToolIcon } from '@/components/shell/ToolIcon';
import { DRAWN, Glyph } from '@/components/home/Glyph';
import { Start } from '@/components/home/Start';
import { JsonLd } from '@/components/shell/JsonLd';
import { MAKER, SITE_URL } from '@/lib/site';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default function Home() {
  return (
    <>
      <JsonLd data={{ '@graph': [
        { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: 'Mittenfold', alternateName: new URL(SITE_URL).host, inLanguage: 'en', creator: MAKER, publisher: { '@id': `${SITE_URL}/#organization` } },
        { '@type': 'Organization', '@id': `${SITE_URL}/#organization`, url: `${SITE_URL}/`, name: 'Mittenfold', logo: `${SITE_URL}/icon-512.png`, founder: { '@id': MAKER['@id'] } },
      ] }} />
      <section className="grid items-center gap-8 pb-14 pt-10 lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:pt-16">
        <div>
          <h1 className="text-[clamp(2.4rem,5.2vw,4rem)] leading-[1.02] tracking-[-.035em]">Free PDF tools that run on your device</h1>
          <p className="mt-4 text-xl font-semibold">Put your PDF on the desk. Pick up any tool.</p>
          <p className="mt-3 max-w-[46ch] text-lg text-soft">Merge, split, compress, edit, sign and convert with {TOOLS.length} tools that work inside your browser. There’s no account, and your files stay on your device. Only the Ask AI tools send a document’s text out, and they tell you first. <Link href="/privacy" className="underline">How your files are handled</Link></p>
        </div>
        <Start />
      </section>

      <section aria-labelledby="popular">
        <h2 id="popular" className="mb-4 text-2xl">Most used</h2>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-3 xl:grid-cols-4">
          {DRAWN.map((s) => toolBySlug(s)!).map((t) => (
            <li key={t.slug}><Link href={toolPath(t)} className="grid h-full content-start gap-4 bg-sheet p-4 transition-colors hover:bg-blue-wash focus-visible:relative sm:p-5">
              <Glyph slug={t.slug} /><span><span className="block text-lg font-bold leading-snug">{t.name}</span><span className="mt-1 block text-[.9375rem] text-soft">{t.desc}</span></span>
            </Link></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="all" className="mt-16">
        <h2 id="all" className="mb-2 text-2xl">All {TOOLS.length} tools</h2>
        {CATEGORIES.map((c) => (
          <div key={c.id} id={c.id} className="grid gap-4 border-t border-line py-7 lg:grid-cols-[16rem_1fr]">
            <div><h3 className="text-lg">{c.name}</h3><p className="mt-1 max-w-[34ch] text-soft">{c.blurb}</p></div>
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">{TOOLS.filter((t) => t.cat === c.id).map((t) => (
              <li key={t.slug}><Link href={toolPath(t)} className="flex items-center gap-3 rounded-md px-2 py-2.5 font-medium hover:bg-sheet"><ToolIcon name={t.icon} className="size-5 shrink-0 text-blue-text" />{t.name}</Link></li>
            ))}</ul>
          </div>
        ))}
      </section>
    </>
  );
}
