'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ThemeProvider } from 'next-themes';
import { X } from 'lucide-react';

interface Files {
  /** Go to a page and hand it these files. */
  send: (files: File[], href: string) => void;
  /** Collect files handed to this page, once. */
  take: () => File[];
  toast: (message: string, tone?: 'good' | 'bad') => void;
}
const Ctx = createContext<Files | null>(null);
export const useApp = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp needs Providers');
  return c;
};

export function Providers({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const held = useRef<{ files: File[]; path: string } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; message: string; tone: string }[]>([]);
  const pathRef = useRef(path);
  useEffect(() => { pathRef.current = path; }, [path]);

  const send = useCallback((files: File[], href: string) => { held.current = { files, path: href }; router.push(href); }, [router]);
  const take = useCallback(() => {
    const h = held.current;
    if (!h || h.path !== window.location.pathname) return [];
    held.current = null;
    return h.files;
  }, []);
  const toast = useCallback((message: string, tone: 'good' | 'bad' = 'good') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    // Dropping a file beside a drop area would otherwise navigate away and lose the work.
    const stop = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    window.addEventListener('dragover', stop); window.addEventListener('drop', stop);
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
  }, []);

  const value = useMemo(() => ({ send, take, toast }), [send, take, toast]);
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <Ctx.Provider value={value}>
        {children}
        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[90] flex flex-col items-center gap-2 px-4">
          {toasts.map((t) => (
            <div key={t.id} className={`sheet lift pointer-events-auto flex max-w-md items-center gap-3 border-l-4 py-2 pl-4 pr-2 ${t.tone === 'bad' ? 'border-l-bad' : 'border-l-good'}`}>
              <span>{t.message}</span>
              <button className="btn btn-quiet btn-icon" aria-label="Dismiss" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><X /></button>
            </div>
          ))}
        </div>
      </Ctx.Provider>
    </ThemeProvider>
  );
}
