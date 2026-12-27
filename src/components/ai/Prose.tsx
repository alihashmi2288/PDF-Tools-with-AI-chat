'use client';
import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

/** Shows an AI answer. The text can echo anything in the document, so it is always cleaned before it touches the page. */
export function Prose({ text, onCite }: { text: string; onCite?: (page: number, name?: string) => void }) {
  const html = useMemo(() => {
    const raw = marked.parse(text, { async: false, gfm: true, breaks: true }) as string;
    const clean = DOMPurify.sanitize(raw, { USE_PROFILES: { html: true }, FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'video', 'audio'], FORBID_ATTR: ['style', 'id', 'class'] });
    if (!onCite) return clean;
    return clean.replace(/\[(?:([^\][<>"]{1,200}?),\s*)?p{1,2}\.\s*(\d+)(?:\s*[-–]\s*\d+)?\]/g, (_, name = '', p) => `<button type="button" data-p="${p}" data-n="${name}" class="mx-0.5 rounded-sm bg-mark px-1.5 text-sm font-semibold text-[#14181f]">${name ? `${name}, ` : ''}p. ${p}</button>`);
  }, [text, onCite]);
  return <div dir="auto" className="prose" onClick={(e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-p]'); if (b) onCite?.(Number(b.dataset.p), b.dataset.n || undefined); }} dangerouslySetInnerHTML={{ __html: html }} />;
}
