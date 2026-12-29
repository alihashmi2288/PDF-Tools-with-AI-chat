/** Public address, for canonical links and the sitemap. Set NEXT_PUBLIC_SITE_URL when deploying. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');

/** Sharing details for a page. Next replaces openGraph whole instead of merging it, so every page repeats all of it. */
export const share = (path: string) => ({
  type: 'website' as const, siteName: 'Mittenfold', url: path,
  images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Mittenfold: free PDF tools that run on your device' }],
});

/** Who made the site, for structured data. The About page describes the same person in full. */
export const MAKER = { '@type': 'Person', '@id': `${SITE_URL}/about#person`, name: 'Syed Ali Hashmi', url: `${SITE_URL}/about` };
