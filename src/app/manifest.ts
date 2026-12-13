import type { MetadataRoute } from 'next';

// ADR 0043: lets Chrome and Edge offer "Install Portal", and iPhone / iPad (iOS 16.4+) get push after Add to Home Screen.
// theme_color is the sidebar ink and background_color the page colour (--side and --page in globals.css); the icons in public/icons are placeholders to replace.
const THEME_COLOR = '#111312';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Portal',
    short_name: 'Portal',
    description: 'Team portal',
    id: '/',
    start_url: '/activity',
    scope: '/',
    display: 'standalone',
    background_color: '#f2f1ee',
    theme_color: THEME_COLOR,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
