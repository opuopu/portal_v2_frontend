import type { MetadataRoute } from 'next';

// ADR 0043: lets Chrome and Edge offer "Install Portal", and iPhone / iPad (iOS 16.4+) get push after Add to Home Screen.
// theme_color is the menu colour and background_color the page colour (--side and --page in globals.css); the icons in public/icons are placeholders to replace.
const THEME_COLOR = '#1b3f14';

// ADR 0153: shared order links (/o/<orderId>) open in the installed app where the platform allows, and an app window
// that is already open moves to the order instead of opening a second one. These two fields are not in Next's type yet.
type LinkHandling = { handle_links: 'preferred'; launch_handler: { client_mode: string[] } };

export default function manifest(): MetadataRoute.Manifest & LinkHandling {
  return {
    name: 'STA PORTAL',
    short_name: 'STA PORTAL',
    description: 'Team portal',
    id: '/',
    start_url: '/activity',
    scope: '/',
    display: 'standalone',
    handle_links: 'preferred',
    launch_handler: { client_mode: ['navigate-existing', 'auto'] },
    background_color: '#f3f6f0',
    theme_color: THEME_COLOR,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
