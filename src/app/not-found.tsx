import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found' };
export default function NotFound() {
  return <div className="py-24"><h1 className="text-4xl">This page isn’t here</h1><p className="mb-6 mt-3 text-lg text-soft">The link may be old. Every tool is listed on the home page.</p><Link href="/" className="btn btn-main">See all tools</Link></div>;
}
