'use client';
import dynamic from 'next/dynamic';

const loading = () => <div aria-busy className="sheet lift min-h-72" />;
const Simple = dynamic(() => import('./SimpleTool'), { ssr: false, loading });
const Pages = dynamic(() => import('./PagesTool'), { ssr: false, loading });
const Edit = dynamic(() => import('./EditTool'), { ssr: false, loading });
const Crop = dynamic(() => import('./CropTool'), { ssr: false, loading });
const Redact = dynamic(() => import('./RedactTool'), { ssr: false, loading });
const Check = dynamic(() => import('./CheckTool'), { ssr: false, loading });
const Bates = dynamic(() => import('./BatesTool'), { ssr: false, loading });
const FormMaker = dynamic(() => import('./FormMaker'), { ssr: false, loading });
const Marks = dynamic(() => import('./BookmarkTool'), { ssr: false, loading });
const Mix = dynamic(() => import('./MixTool'), { ssr: false, loading });
const Half = dynamic(() => import('./HalfTool'), { ssr: false, loading });
const TextSplit = dynamic(() => import('./TextSplitTool'), { ssr: false, loading });
const Comments = dynamic(() => import('./CommentsTool'), { ssr: false, loading });
const Straighten = dynamic(() => import('./StraightenTool'), { ssr: false, loading });
const Overlay = dynamic(() => import('./OverlayTool'), { ssr: false, loading });
const Workflow = dynamic(() => import('./WorkflowTool'), { ssr: false, loading });
const Signature = dynamic(() => import('./SignatureTool'), { ssr: false, loading });
const Scan = dynamic(() => import('./ScanTool'), { ssr: false, loading });
const Summarize = dynamic(() => import('@/components/ai/Summarize').then((m) => m.Summarize), { ssr: false, loading });
const Compare = dynamic(() => import('./CompareTool'), { ssr: false, loading });
const Reader = dynamic(() => import('./ReaderTool'), { ssr: false, loading });
const Chapters = dynamic(() => import('./MoreTools').then((m) => m.ChaptersTool), { ssr: false, loading });
const Form = dynamic(() => import('./MoreTools').then((m) => m.FormTool), { ssr: false, loading });
const Translate = dynamic(() => import('@/components/ai/AiTools').then((m) => m.Translate), { ssr: false, loading });
const Contract = dynamic(() => import('@/components/ai/AiTools').then((m) => m.Contract), { ssr: false, loading });
const Invoices = dynamic(() => import('@/components/ai/AiTools').then((m) => m.Invoices), { ssr: false, loading });
const Study = dynamic(() => import('@/components/ai/AiTools').then((m) => m.StudyTool), { ssr: false, loading });
const Chat = dynamic(() => import('@/components/ai/Chat').then((m) => m.Chat), { ssr: false, loading });

export function ToolClient({ slug }: { slug: string }) {
  switch (slug) {
    case 'organize': case 'extract-pages': case 'delete-pages': case 'rearrange-pages': case 'rotate': return <Pages key={slug} slug={slug} />;
    case 'edit': case 'sign': return <Edit key={slug} slug={slug} />;
    case 'crop': return <Crop />;
    case 'redact': return <Redact />;
    case 'check-redaction': return <Check />;
    case 'bates-numbering': return <Bates />;
    case 'create-form': return <FormMaker slug={slug} />;
    case 'add-bookmarks': return <Marks slug={slug} />;
    case 'mix-pdf': return <Mix slug={slug} />;
    case 'split-in-half': return <Half slug={slug} />;
    case 'split-by-text': return <TextSplit slug={slug} />;
    case 'remove-comments': return <Comments slug={slug} />;
    case 'straighten-pdf': return <Straighten slug={slug} />;
    case 'overlay-pdf': return <Overlay slug={slug} />;
    case 'workflow': return <Workflow slug={slug} />;
    case 'verify-signature': return <Signature />;
    case 'scan-to-pdf': return <Scan slug={slug} />;
    case 'summarize-pdf': return <Summarize />;
    case 'compare': return <Compare />;
    case 'view': return <Reader />;
    case 'split-by-bookmarks': return <Chapters slug={slug} />;
    case 'form-filler': return <Form slug={slug} />;
    case 'translate': return <Translate />;
    case 'contract-scanner': return <Contract />;
    case 'invoice-extractor': return <Invoices />;
    case 'study-ai': return <Study />;
    case 'chat': return <Chat key="one" />;
    case 'workspace': return <Chat key="many" many />;
    default: return <Simple key={slug} slug={slug} />;
  }
}
