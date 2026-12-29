import type { Metadata, Viewport } from 'next';
import { Schibsted_Grotesk } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/shell/Providers';
import { Header } from '@/components/shell/Header';
import { Footer } from '@/components/shell/Footer';
import { SITE_URL, share } from '@/lib/site';

const grotesk = Schibsted_Grotesk({ variable: '--font-grotesk', subsets: ['latin', 'latin-ext'] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'Free PDF tools online, no upload | Mittenfold', template: '%s | Mittenfold' },
  description: 'Merge, split, compress, edit, sign, redact and convert PDFs in your browser. No account, no daily limit, and your files aren’t uploaded.',
  applicationName: 'Mittenfold',
  manifest: '/manifest.webmanifest',
  verification: { google: 'tCIeuPq-m4P1uW829mSGEXUHfG6Ki3EJCI2-u3-xO40' }, // Google Search Console; removing it un-verifies the site
  openGraph: share('/'),
  twitter: { card: 'summary_large_image' },
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' }], shortcut: '/icon.svg', apple: '/apple-touch-icon.png' },
};
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#eef0f3' }, { media: '(prefers-color-scheme: dark)', color: '#15171b' }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${grotesk.variable} flex min-h-dvh flex-col font-sans`}>
        <a href="#main" className="btn btn-main fixed left-3 top-3 z-[100] -translate-y-24 focus:translate-y-0">Skip to content</a>
        <Providers>
          <Header />
          <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 sm:px-6">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
