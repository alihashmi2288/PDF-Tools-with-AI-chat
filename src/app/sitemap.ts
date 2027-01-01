import type { MetadataRoute } from 'next';
import { TOOLS, toolPath } from '@/lib/tools';
import { SITE_URL } from '@/lib/site';

/** The day a page's text last really changed. Google ignores these dates if they're wrong, so add a page here when you rewrite it, not at every release. */
const FIRST = '2026-12-29', NEW = '2026-12-30', LATEST = '2027-01-01', CHANGED: Record<string, string> = Object.fromEntries([...['split-by-size', 'split-by-text', 'split-in-half', 'mix-pdf', 'straighten-pdf', 'add-bookmarks', 'n-up', 'rotate', 'workflow', 'create-form', 'overlay-pdf', 'bates-numbering', 'invert-pdf', 'remove-comments', 'pdf-to-images', 'tiff-to-pdf', 'eml-to-pdf', 'rtf-to-pdf', 'odt-to-pdf', 'odp-to-pdf', 'verify-signature'].map((s) => `/tools/${s}`)].map((p) => [p, NEW]).concat(['/', '/tools/mobi-to-pdf', '/tools/summarize-pdf', '/privacy'].map((p) => [p, LATEST])));

export default function sitemap(): MetadataRoute.Sitemap { return ['/', ...TOOLS.map(toolPath), '/about', '/privacy'].map((p) => ({ url: SITE_URL + p, lastModified: CHANGED[p] ?? FIRST })); }
