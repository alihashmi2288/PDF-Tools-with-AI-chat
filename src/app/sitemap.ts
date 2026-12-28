import type { MetadataRoute } from 'next';
import { TOOLS, toolPath } from '@/lib/tools';
import { SITE_URL } from '@/lib/site';
export default function sitemap(): MetadataRoute.Sitemap { return ['/', ...TOOLS.map(toolPath), '/about', '/privacy'].map((p) => ({ url: SITE_URL + p })); }
