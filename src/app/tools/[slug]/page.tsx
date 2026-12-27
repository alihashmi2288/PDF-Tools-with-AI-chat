import { notFound } from 'next/navigation';
import { TOOLS, toolBySlug } from '@/lib/tools';
import { ToolPage, toolMeta } from '@/components/tool/ToolPage';

type Props = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => TOOLS.filter((t) => !t.path).map((t) => ({ slug: t.slug }));
export const generateMetadata = async ({ params }: Props) => { const t = toolBySlug((await params).slug); return t ? toolMeta(t) : {}; };

export default async function Page({ params }: Props) {
  const tool = toolBySlug((await params).slug);
  if (!tool || tool.path) notFound();
  return <ToolPage key={tool.slug} tool={tool} />;
}
