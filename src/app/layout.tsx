import type { Metadata, Viewport } from 'next';
import { Google_Sans, Noto_Sans_Thai } from 'next/font/google';
import './globals.css';

const googleSans = Google_Sans({
  subsets: ['latin', 'thai'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-google-sans',
  display: 'swap',
  adjustFontFallback: false,
});

const notoSansThai = Noto_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-sans-thai',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Puppydoo Puppa',
  description: 'Interactive performing arts stage technology prototype.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#08090d',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="th"
      className={`${googleSans.variable} ${notoSansThai.variable} dark`}
    >
      <body className="min-h-dvh bg-[#08090d] font-sans text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
