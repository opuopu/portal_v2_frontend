import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Noto_Sans_Bengali, Poppins } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

const sans = Poppins({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-poppins' });
// Poppins has no Bengali letters. Loaded only when a page shows some.
const bengali = Noto_Sans_Bengali({ subsets: ['bengali'], weight: ['400', '500', '600'], variable: '--font-bengali', preload: false });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-jetbrains' });

export const metadata: Metadata = {
  title: 'STA PORTAL',
  description: 'Team portal',
  // ADR 0043: installable app (the manifest comes from app/manifest.ts).
  applicationName: 'STA PORTAL',
  appleWebApp: { capable: true, title: 'STA PORTAL', statusBarStyle: 'default' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#1b3f14' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${bengali.variable} ${mono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
