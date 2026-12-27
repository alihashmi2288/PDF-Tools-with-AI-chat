'use client';
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <div className="py-24"><h1 className="text-4xl">This page stopped working</h1><p className="mb-6 mt-3 max-w-[60ch] text-lg text-soft">Your original file hasn’t been changed. Try again, and if it keeps happening, reload the page.</p><button className="btn btn-main" onClick={reset}>Try again</button></div>;
}
