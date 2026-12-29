import type { MetadataRoute } from 'next';
import { TOOLS, toolPath } from '@/lib/tools';
import { SITE_URL } from '@/lib/site';

/** The day a page's text last really changed. Google ignores these dates if they're wrong, so add a page here when you rewrite it, not at every release. */
const FIRST = '2026-12-29', CHANGED: Record<string, string> = {};

export default function sitemap(): MetadataRoute.Sitemap { return ['/', ...TOOLS.map(toolPath), '/about', '/privacy'].map((p) => ({ url: SITE_URL + p, lastModified: CHANGED[p] ?? FIRST })); }
