import Link from 'next/link';
import { TOOLS, toolPath, type Tool } from '@/lib/tools';
import { SITE_URL } from '@/lib/site';
import { ToolIcon } from '@/components/shell/ToolIcon';
import { ToolClient } from './ToolClient';

export function toolMeta(t: Tool) {
  const ai = t.cat === 'ai';
  return {
    title: `${t.name}${ai ? '' : ' online, free'}`,
    description: `${t.desc} ${ai ? 'Powered by Google Gemini. No account needed.' : 'Runs in your browser, so your file isn’t uploaded. No account and no daily limit.'}`,
    alternates: { canonical: toolPath(t) },
  };
}

export function ToolPage({ tool }: { tool: Tool }) {
  const related = TOOLS.filter((t) => t.cat === tool.cat && t.slug !== tool.slug).slice(0, 6);
  const ld = { '@context': 'https://schema.org', '@type': 'WebApplication', name: `PDFKit ${tool.name}`, description: tool.desc, url: SITE_URL + toolPath(tool), applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="pb-6 pt-8"><h1 className="text-3xl sm:text-4xl">{tool.name}</h1><p className="mt-2 max-w-[60ch] text-lg text-soft">{tool.desc}</p></div>
      <noscript><p className="note mb-4">PDFKit works inside your browser, so it needs JavaScript turned on.</p></noscript>
      <ToolClient slug={tool.slug} />
      <section className="mt-16 border-t border-line pt-6">
        <h2 className="mb-3 text-lg">Related tools</h2>
        <ul className="flex flex-wrap gap-2">{related.map((t) => <li key={t.slug}><Link href={toolPath(t)} className="btn btn-sm"><ToolIcon name={t.icon} />{t.name}</Link></li>)}</ul>
      </section>
    </>
  );
}
