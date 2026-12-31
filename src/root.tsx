import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  Link,
} from 'react-router';
import type { LinksFunction } from 'react-router';
import { AlertCircle, ArrowRight, RotateCcw } from 'lucide-react';
import stylesheet from './index.css?url';
import Navbar from './components/navbar';
import Footer from './components/Footer';
import { ToastProvider } from './components/ui/toast';
import { RouteProgressBar } from './components/ui/route-progress';
import { useEffect } from 'react';
import posthog from './lib/posthog';

/**
 * Tiny blocking pre-paint script to prevent dark-mode flash (FOUC).
 * Honors saved user preference first, then system prefers-color-scheme.
 */
const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem('razwebtools-theme')||localStorage.getItem('raztool-theme');var d=s?s==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export const links: LinksFunction = () => [
  { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
  { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
  { rel: 'icon', type: 'image/png', sizes: '48x48', href: '/favicon-48x48.png' },
  { rel: 'icon', type: 'image/png', sizes: '96x96', href: '/favicon-96x96.png' },
  { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
  { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
  { rel: 'manifest', href: '/manifest.webmanifest' },
  { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
  { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
  {
    rel: 'stylesheet',
    href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;700;800&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
  },
  { rel: 'stylesheet', href: stylesheet },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#f6f7f8" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0e1113" media="(prefers-color-scheme: dark)" />
        <meta name="google-site-verification" content="Prsui21MORZ0lst0nh5zV6KAUta9db6j8tbZwI_2XwY" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <Meta />
        <Links />
      </head>
      <body suppressHydrationWarning>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-route-bar)] focus:px-4 focus:py-2.5 focus:rounded-md focus:bg-primary focus:text-primary-foreground focus:text-sm focus:font-semibold focus:shadow-[var(--shadow-floating)]"
        >
          Skip to main content
        </a>
        <ToastProvider>
          <RouteProgressBar />
          <div className="min-h-screen flex flex-col bg-background text-foreground">
            <Navbar />
            <main id="main-content" className="flex-1">
              {children}
            </main>
            <Footer />
          </div>
        </ToastProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: { error: unknown }) {
  useEffect(() => {
    if (posthog.__loaded && error && !(isRouteErrorResponse(error) && error.status === 404)) {
      posthog.captureException(error);
    }
  }, [error]);

  const isNotFound = isRouteErrorResponse(error) && error.status === 404;
  const heading = isNotFound ? 'Page not found' : 'Something went wrong';
  const message = isNotFound
    ? 'The page you requested does not exist on RazWebTools.'
    : 'An unexpected error interrupted this page. Try reloading or return to the tool directory.';

  return (
    <section className="max-w-2xl mx-auto px-4 py-20 text-center space-y-5">
      <div className="inline-flex items-center justify-center w-12 h-12 rounded-lg bg-destructive-soft text-destructive-ink mx-auto">
        {isNotFound ? (
          <span className="font-mono text-sm font-semibold">404</span>
        ) : (
          <AlertCircle className="w-5 h-5" />
        )}
      </div>
      <div className="space-y-2">
        <h1 className="text-3xl font-bold font-display text-balance">{heading}</h1>
        <p className="text-sm sm:text-base text-foreground-secondary max-w-md mx-auto leading-relaxed">
          {message}
        </p>
      </div>
      <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
        {!isNotFound && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md border border-border bg-card text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Reload page
          </button>
        )}
        <Link
          to="/"
          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-md border border-border bg-card text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
        >
          Go home
        </Link>
        <Link
          to="/tools"
          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors"
        >
          Browse tools
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </section>
  );
}
