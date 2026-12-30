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
import stylesheet from './index.css?url';
import Navbar from './components/navbar';
import Footer from './components/Footer';
import { useEffect } from 'react';
import posthog from './lib/posthog';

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
    href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap',
  },
  { rel: 'stylesheet', href: stylesheet },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#f7f6f2" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#111210" media="(prefers-color-scheme: dark)" />
        <meta name="google-site-verification" content="Prsui21MORZ0lst0nh5zV6KAUta9db6j8tbZwI_2XwY" />
        <Meta />
        <Links />
      </head>
      <body suppressHydrationWarning>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-md focus:bg-primary focus:text-primary-foreground focus:font-semibold focus:shadow-lg"
        >
          Skip to main content
        </a>
        <div className="min-h-screen flex flex-col bg-background text-foreground">
          <Navbar />
          <main id="main-content" className="flex-1">{children}</main>
          <Footer />
        </div>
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
  // The root boundary swallows route/render errors, so report them to PostHog here.
  useEffect(() => {
    if (posthog.__loaded && error && !(isRouteErrorResponse(error) && error.status === 404)) {
      posthog.captureException(error);
    }
  }, [error]);

  let heading = 'Something went wrong';
  let message = 'An unexpected error occurred while loading this page.';

  if (isRouteErrorResponse(error) && error.status === 404) {
    heading = '404 — Page not found';
    message = 'The page you requested does not exist on RazWebTools.';
  }

  return (
    <section className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 className="text-3xl font-bold font-display">{heading}</h1>
      <p className="text-muted-foreground">{message}</p>
      <div className="pt-2 grid grid-cols-1 sm:inline-grid sm:grid-cols-2 gap-3 max-w-sm mx-auto">
        <Link to="/" className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted">
          Go Home
        </Link>
        <Link to="/tools" className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-primary text-primary-foreground border border-foreground/20 text-sm font-semibold">
          Browse Tools
        </Link>
      </div>
    </section>
  );
}
