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

export const links: LinksFunction = () => [
  { rel: 'icon', type: 'image/svg+xml', href: '/vite.svg' },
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
        <Meta />
        <Links />
      </head>
      <body suppressHydrationWarning>
        <div className="min-h-screen flex flex-col bg-background text-foreground">
          <Navbar />
          <main className="flex-1">{children}</main>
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
  let heading = 'Something went wrong';
  let message = 'An unexpected error occurred while loading this page.';

  if (isRouteErrorResponse(error) && error.status === 404) {
    heading = '404 — Page not found';
    message = 'The page you requested does not exist on RazTool.';
  }

  return (
    <section className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 className="text-3xl font-bold font-display">{heading}</h1>
      <p className="text-muted-foreground">{message}</p>
      <div className="pt-2 flex justify-center gap-3">
        <Link to="/" className="px-4 py-2 rounded-md border text-sm font-medium hover:bg-muted">
          Go Home
        </Link>
        <Link to="/tools" className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium">
          Browse Tools
        </Link>
      </div>
    </section>
  );
}
