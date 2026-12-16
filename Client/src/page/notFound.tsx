import { Link } from 'react-router';
import { buildRouteMeta } from '../lib/seo';

export function meta() {
  return buildRouteMeta({
    title: '404 — Page Not Found | RazTool',
    description: 'The requested page could not be found on RazTool.',
    path: '/404',
    noIndex: true,
  });
}

export default function NotFoundPage() {
  return (
    <section className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
      <h1 className="text-3xl font-bold font-display">404 — Page not found</h1>
      <p className="text-muted-foreground">
        The page you requested does not exist. Explore our browser-based media utilities instead.
      </p>
      <div className="pt-2 flex justify-center gap-3">
        <Link to="/" className="px-4 py-2 rounded-md border text-sm font-medium hover:bg-muted">
          Go Home
        </Link>
        <Link to="/tools" className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium">
          Browse All Tools
        </Link>
      </div>
    </section>
  );
}
