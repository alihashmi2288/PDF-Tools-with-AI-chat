import Link from 'next/link';
import { TOOLS, toolPath } from '@/lib/tools';

export function Footer() {
  const pick = ['merge', 'split', 'compress', 'pdf-to-docx', 'redact', 'ocr', 'pdf-to-markdown', 'split-by-bookmarks'].map((s) => TOOLS.find((t) => t.slug === s)!);
  return (
    <footer className="border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-10 text-[.9375rem] sm:px-6 md:grid-cols-[1fr_auto]">
        <p className="max-w-[60ch] text-soft">Mittenfold does its work inside your browser, so files stay on your device. The exception is Ask AI: those tools send the document’s text, not the file, to Google Gemini to get an answer.</p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-1 md:max-w-md md:justify-end">
          {pick.map((t) => <Link key={t.slug} href={toolPath(t)} className="py-1 hover:underline">{t.name}</Link>)}
          <Link href="/about" className="py-1 hover:underline">About</Link>
          <Link href="/privacy" className="py-1 hover:underline">Privacy</Link>
        </nav>
      </div>
    </footer>
  );
}
