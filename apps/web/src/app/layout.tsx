import type { Metadata } from 'next';
import './globals.css';
import Shell from '@/components/Shell';
import { ThemeProvider } from '@/components/ThemeProvider';
import { AuthProvider } from '@/components/AuthProvider';
import AuthModal from '@/components/AuthModal';
import { Suspense } from 'react';

export const metadata: Metadata = {
  title: 'RecallBridge AI — A little more in reach',
  description: 'A consent-first, evidence-backed personal memory assistant prototype.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var stored = localStorage.getItem('recallbridge-theme');
                  var theme = stored ? stored : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
                  document.documentElement.setAttribute('data-theme', theme);
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body>
        <ThemeProvider>
          <AuthProvider>
            <Suspense fallback={<div className="loading-line">Loading RecallBridge…</div>}>
              <Shell>{children}</Shell>
            </Suspense>
            <AuthModal />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
