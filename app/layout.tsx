import type { Metadata, Viewport } from 'next';
import { Inter, Source_Serif_4 } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const serif = Source_Serif_4({ subsets: ['latin'], axes: ['opsz'], variable: '--font-serif' });

export const metadata: Metadata = {
  title: 'Simple Exile: Path of Exile 2 Passive Tree',
  description: 'A beginner-friendly passive skill tree for Path of Exile 2',
  robots: { index: false, follow: false },   // not for search engines yet; same in public/_headers
};

export const viewport: Viewport = { themeColor: '#07090c' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${serif.variable}`}>
      <body>{children}</body>
    </html>
  );
}
