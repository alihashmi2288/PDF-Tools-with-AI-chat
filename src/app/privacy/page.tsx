import type { Metadata } from 'next';
import Link from 'next/link';
import { share } from '@/lib/site';
import { TOOLS, toolBySlug } from '@/lib/tools';

export const metadata: Metadata = {
  title: 'Privacy: what happens to your files',
  description: 'Most Mittenfold tools work on your device and never upload your file. See exactly what the AI tools send, what is stored, and what isn’t.',
  alternates: { canonical: '/privacy' }, openGraph: share('/privacy'),
};

const asks = TOOLS.filter((t) => t.cat === 'ai').length;
const H = ({ children }: { children: React.ReactNode }) => <h2 className="mb-2 mt-10 text-xl">{children}</h2>;

export default function PrivacyPage() {
  return (
    <div className="max-w-[68ch] py-14 text-lg">
      <h1 className="text-4xl">What happens to your files</h1>
      <p className="mt-4">Most tools on Mittenfold do their work inside your browser. Your file is opened, changed and saved on your own device, and it isn’t uploaded. The {['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][asks] ?? asks} Ask AI tools are the exception, because they need Google Gemini to answer.</p>
      <H>Tools that work on your device</H>
      <p>Everything outside the Ask AI group works this way, including merging, compressing, editing, signing, redacting and converting. Your document isn’t sent to this site or to anyone else. Passwords you type stay on your device too.</p>
      <p className="mt-3">Three of these tools can download something, though none of them sends your document:</p>
      <ul className="mt-3 grid list-disc gap-2 pl-6">
        <li><Link href="/tools/ocr" className="underline">OCR</Link> downloads language data from jsDelivr, a public file host, the first time you use a language.</li>
        <li><Link href="/tools/redact" className="underline">Redact PDF</Link> downloads the same language data, but only if you ask it to make the text searchable.</li>
        <li><Link href="/tools/html-to-pdf" className="underline">HTML to PDF</Link> loads pictures and stylesheets from other sites if your HTML links to them.</li>
      </ul>
      {toolBySlug('scan-to-pdf') && <><H>The camera</H>
      <p><Link href="/tools/scan-to-pdf" className="underline">Scan to PDF</Link> is the only page that can use your camera, and your browser asks you first. The camera starts when you press the button. It turns off when you finish, leave the page or switch to another app. The pictures stay on your device, and place, time and camera details in photos aren’t put in the PDF.</p></>}
      <H>Ask AI tools</H>
      <p>These tools read the text out of your PDF on your device, then send that text through this site’s server to Google Gemini. The PDF file itself isn’t sent. Depending on the tool, your questions, the document’s name and the options you choose go with it. Invoice to Excel can take up to 20 PDFs, and says how many before anything is sent.{toolBySlug('summarize-pdf') && ' Summarize a PDF sends a long document in several parts, one after another.'}</p>
      <p className="mt-3">Mittenfold doesn’t save the text or the answers. Google handles what it receives under its own terms, which you can read in the <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer" className="underline">Gemini API terms</a>. Don’t use these tools for anything you aren’t allowed to share.</p>
      <p className="mt-3">To prevent abuse, the server briefly keeps your IP address in memory to count requests. If something fails, the error message is logged.</p>
      <H>What is stored</H>
      <ul className="grid list-disc gap-2 pl-6">
        <li>Your browser keeps your light or dark setting, the site’s own files so tools open faster and can work without a connection, and any OCR language data. Clearing this site’s data in your browser removes them.</li>
        <li>If you save a list of words in <Link href="/tools/redact" className="underline">Redact PDF</Link>, your browser keeps it until you delete it. It isn’t sent anywhere, but other people who use the same browser can see it.</li>
        <li>If you save a workflow in <Link href="/tools/workflow" className="underline">Workflow</Link>, or your settings in <Link href="/tools/bates-numbering" className="underline">Bates numbering</Link>, your browser keeps those too until you delete them. They hold your choices and any text you typed, such as a watermark, but never a password or a document.</li>
        <li>Your documents are never kept in that storage. They’re gone when you close the page.</li>
        <li>There are no accounts, no adverts and no analytics scripts.</li>
      </ul>
      <p className="mt-3">The site is hosted by Vercel. As with any website, the host receives your IP address and the address of each page you open.</p>
      <H>Questions</H>
      <p>Contact details are on the <Link href="/about" className="underline">About page</Link>. This page was last updated on 30 December 2026.</p>
    </div>
  );
}
