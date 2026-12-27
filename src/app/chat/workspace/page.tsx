import { toolBySlug } from '@/lib/tools';
import { ToolPage, toolMeta } from '@/components/tool/ToolPage';

const tool = toolBySlug('workspace')!;
export const metadata = toolMeta(tool);
export default function Page() { return <ToolPage tool={tool} />; }
