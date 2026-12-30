import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORIES, TOOLS, toolBySlug, toolPath, type Tool } from '@/lib/tools';
import { COPY } from '@/lib/copy';
import { MAKER, SITE_URL, share } from '@/lib/site';
import { JsonLd } from '@/components/shell/JsonLd';
import { ToolIcon } from '@/components/shell/ToolIcon';
import { ToolClient } from './ToolClient';

export function toolMeta(t: Tool): Metadata {
  const { title, meta } = COPY[t.slug];
  return { title, description: meta, alternates: { canonical: toolPath(t) }, openGraph: share(toolPath(t)) };
}

export function ToolPage({ tool }: { tool: Tool }) {
  const { h1, meta, steps, notes, qa } = COPY[tool.slug];
  const url = SITE_URL + toolPath(tool), cat = CATEGORIES.find((c) => c.id === tool.cat)!;
  // The next few in the same group, going round, so every tool gets linked to and not just the first ones.
  const group = TOOLS.filter((t) => t.cat === tool.cat), at = group.indexOf(tool);
  const own = COPY[tool.slug].related ?? [], named = [...own.map((s) => toolBySlug(s)), ...TOOLS.filter((t) => COPY[t.slug].related?.includes(tool.slug))].filter((t): t is Tool => !!t);
  const related = [...new Set([...named, ...group.slice(at + 1), ...group.slice(0, at)])].slice(0, Math.max(6, named.length + 3));
  return (
    <>
      <JsonLd data={{ '@graph': [
        { '@type': 'WebApplication', '@id': `${url}#app`, name: `Mittenfold ${tool.name}`, description: meta, url, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, creator: MAKER },
        { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'PDF tools', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: tool.name, item: url }] },
      ] }} />
      <div className="pb-6 pt-6">
        <nav aria-label="Breadcrumb" className="mb-2 text-[.9375rem] text-soft"><Link href="/" className="inline-block py-1 hover:underline">PDF tools</Link> <span aria-hidden>/</span> <Link href={`/#${cat.id}`} className="inline-block py-1 hover:underline">{cat.name}</Link></nav>
        <h1 className="text-3xl sm:text-4xl">{h1}</h1>
        <p className="mt-2 max-w-[60ch] text-lg text-soft">{tool.desc} {tool.cat === 'ai' ? 'The document’s text is sent to Google Gemini.' : 'Your file stays on your device.'}</p>
      </div>
      <noscript><p className="note mb-4">Mittenfold works inside your browser, so it needs JavaScript turned on.</p></noscript>
      <ToolClient slug={tool.slug} />
      <div className="mt-16 grid gap-x-14 gap-y-10 border-t border-line pt-8 lg:grid-cols-2">
        <section><h2 className="mb-3 text-xl">How to {h1[0].toLowerCase() + h1.slice(1)}</h2><ol className="grid max-w-[62ch] list-decimal gap-2 pl-5 marker:font-semibold">{steps.map((s) => <li key={s}>{s}</li>)}</ol></section>
        <section><h2 className="mb-3 text-xl">Good to know</h2><ul className="grid max-w-[62ch] list-disc gap-2 pl-5">{notes.map((s) => <li key={s}>{s}</li>)}</ul></section>
        <section className="lg:col-span-2"><h2 className="mb-4 text-xl">Questions</h2><div className="grid gap-x-14 gap-y-6 lg:grid-cols-2">{qa.map(([q, a]) => <div key={q} className="max-w-[62ch]"><h3 className="text-base">{q}</h3><p className="mt-1 text-soft">{a}</p></div>)}</div>
          <p className="mt-6 text-soft">See <Link href="/privacy" className="underline">what happens to your files</Link>.</p></section>
      </div>
      <section className="mt-10 border-t border-line pt-6">
        <h2 className="mb-3 text-lg">Related tools</h2>
        <ul className="flex flex-wrap gap-2">{related.map((t) => <li key={t.slug}><Link href={toolPath(t)} className="btn btn-sm"><ToolIcon name={t.icon} />{t.name}</Link></li>)}</ul>
      </section>
    </>
  );
}
