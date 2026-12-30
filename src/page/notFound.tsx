import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { buildRouteMeta } from '../lib/seo';

export function meta() {
  return buildRouteMeta({
    title: '404 — Page Not Found | RazWebTools',
    description: 'The requested page could not be found on RazWebTools.',
    path: '/404',
    noIndex: true,
  });
}

const POPULAR_LINKS = [
  { to: '/tools/mp3-cutter', label: 'MP3 Cutter' },
  { to: '/tools/image-compressor', label: 'Compress Image' },
  { to: '/tools/video-converter', label: 'Video Converter' },
  { to: '/tools/image-to-pdf', label: 'Image to PDF' },
];

export default function NotFoundPage() {
  return (
    <section className="max-w-3xl mx-auto px-4 py-14 sm:py-20 text-center space-y-6">
      <div className="space-y-2.5">
        <span className="inline-block text-xs font-mono uppercase tracking-wider px-2.5 py-1 rounded border border-border bg-secondary text-muted-foreground">
          Error 404
        </span>
        <h1 className="text-3xl sm:text-4xl font-bold font-display text-balance">Page not found</h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-md mx-auto text-pretty">
          The page you requested does not exist. Jump back home or open one of our browser-based media tools below.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-sm mx-auto">
        <Link
          to="/"
          className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md border border-border bg-card text-sm font-semibold hover:bg-secondary transition-colors"
        >
          Go Home
        </Link>
        <Link
          to="/tools"
          className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-primary text-primary-foreground border border-foreground/20 text-sm font-semibold hover:brightness-95 transition-all"
        >
          Browse All Tools
        </Link>
      </div>

      <div className="pt-4 border-t border-border max-w-lg mx-auto space-y-3">
        <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Popular tools</p>
        <div className="grid grid-cols-2 gap-2">
          {POPULAR_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="min-h-[44px] px-3 py-2 rounded-md border border-border bg-card text-xs font-mono font-semibold text-foreground hover:border-foreground/40 inline-flex items-center justify-between gap-2 transition-colors"
            >
              <span className="truncate">{item.label}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
