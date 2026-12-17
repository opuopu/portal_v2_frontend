import type { Metadata, Viewport } from 'next';
import { Figtree, JetBrains_Mono, Lexend } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

const sans = Figtree({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-figtree', fallback: ['system-ui', 'sans-serif'] });
const display = Lexend({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-lexend', fallback: ['Trebuchet MS', 'sans-serif'] });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-jetbrains' });

export const metadata: Metadata = {
  title: 'Portal',
  description: 'Team portal',
  // ADR 0043: installable app (the manifest comes from app/manifest.ts).
  applicationName: 'Portal',
  appleWebApp: { capable: true, title: 'Portal', statusBarStyle: 'default' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#f4f6ff' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
