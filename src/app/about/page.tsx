import type { Metadata } from 'next';
import Image from 'next/image';
import { Github, Linkedin, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';

export const metadata: Metadata = { title: 'About', description: 'Who makes PDFKit, and why.', alternates: { canonical: '/about' } };

export default function AboutPage() {
  return (
    <div className="grid gap-10 py-14 md:grid-cols-[16rem_1fr]">
      <div className="grid content-start gap-4">
        <Image src="/profile-new.jpg" alt="Syed Ali Hashmi" width={256} height={256} priority className="sheet lift aspect-square w-48 object-cover md:w-full" />
        <ul className="grid gap-2">
          <li className="flex items-center gap-2"><MapPin aria-hidden className="size-4 text-soft" />Karachi, Pakistan</li>
          <li className="flex items-center gap-2"><Phone aria-hidden className="size-4 text-soft" /><a className="hover:underline" href="tel:+923197345923">03197345923</a></li>
          <li className="flex items-center gap-2"><Mail aria-hidden className="size-4 shrink-0 text-soft" /><a className="hover:underline [overflow-wrap:anywhere]" href="mailto:hashmi.ali2288@gmail.com">hashmi.ali2288@gmail.com</a></li>
        </ul>
      </div>
      <div className="max-w-[62ch]">
        <h1 className="text-4xl">Syed Ali Hashmi</h1>
        <p className="mt-1 text-lg text-soft">Software Engineering Student</p>
        <p className="mt-8 text-lg">I created PDFKit to make working with documents effortless, fast and private. Your files are processed on your device, inside your web browser. The only exception is the Ask AI tools, which send a document’s text to Google Gemini to answer you.</p>
        <p className="mt-4 text-lg">There are no accounts to create, no subscriptions and no artificial file limits. Just reliable tools that help you get your work done.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          {([['LinkedIn', 'https://linkedin.com/in/hashmiali2288', Linkedin], ['GitHub', 'https://github.com/alihashmi2288', Github], ['WhatsApp', 'https://wa.me/923197345923', MessageCircle]] as const).map(([name, href, I]) => <a key={name} href={href} target="_blank" rel="noopener noreferrer" className="btn"><I />{name}</a>)}
        </div>
      </div>
    </div>
  );
}
