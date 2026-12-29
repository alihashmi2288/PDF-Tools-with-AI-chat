import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'Mittenfold', short_name: 'Mittenfold', description: 'PDF tools that run on your device', start_url: '/', display: 'standalone', background_color: '#eef0f3', theme_color: '#2455e6', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] };
}
