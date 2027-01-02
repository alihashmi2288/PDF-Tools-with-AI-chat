import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORIES, POPULAR, TOOLS, toolBySlug, toolPath, type Tool } from '@/lib/tools';
import { Glyph } from '@/components/home/Glyph';
import { Groups } from '@/components/home/Groups';
import { HomeSearch } from '@/components/home/HomeSearch';
import { JsonLd } from '@/components/shell/JsonLd';
import { MAKER, SITE_URL } from '@/lib/site';

export const metadata: Metadata = { alternates: { canonical: '/' } };

const MOST_USED = POPULAR.map((s) => toolBySlug(s)!);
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
      <section className="pb-5 pt-6 text-center sm:pb-[1.125rem] sm:pt-7">
        <h1 className="text-balance text-[clamp(2.125rem,4vw,3rem)] leading-[1.04] tracking-[-.035em]">All the PDF tools you need, free in your browser</h1>
        <p className="mx-auto mt-2.5 max-w-[68ch] text-balance text-[1.0625rem] text-soft sm:mt-3 sm:text-lg">Merge, split, compress, edit, sign, redact and convert with {TOOLS.length} tools. No sign-up, no watermarks, and <Link href="/privacy" className="underline">your files stay on your device</Link>.</p>
        <HomeSearch />
      </section>

      <section aria-labelledby="tools" className="shelf">
        <h2 id="tools" className="sr-only">Tools</h2>
        <Groups groups={GROUPS} />
        <div className="tray">
          <div data-set="popular">
            <h3 className="sr-only">Most used</h3>
            <Cards tools={MOST_USED} />
            <a href="#all" className="more">See all {TOOLS.length} tools</a>
          </div>
          {CATEGORIES.map((c) => (
            <div key={c.id} data-set={c.id}>
              <div className="group-head"><h3>{c.name}</h3><small>{TOOLS.filter((t) => t.cat === c.id).length} tools</small><p>{c.blurb}</p></div>
              <Cards tools={TOOLS.filter((t) => t.cat === c.id)} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
