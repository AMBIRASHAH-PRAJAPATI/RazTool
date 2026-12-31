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
    <section className="max-w-2xl mx-auto px-4 py-16 sm:py-24 text-center space-y-6">
      <div className="space-y-3">
        <span className="inline-block text-xs font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground tabular-nums">
          Error 404
        </span>
        <h1 className="text-3xl sm:text-4xl font-bold font-display text-balance">Page not found</h1>
        <p className="text-sm sm:text-base text-foreground-secondary max-w-md mx-auto leading-relaxed">
          The page you requested does not exist. Head home or jump into a browser media tool below.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 max-w-sm mx-auto">
        <Link
          to="/"
          className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-md border border-border bg-card text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
        >
          Go home
        </Link>
        <Link
          to="/tools"
          className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors"
        >
          Browse all tools
        </Link>
      </div>

      <div className="pt-6 border-t border-border-subtle max-w-lg mx-auto space-y-3">
        <p className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Popular tools
        </p>
        <div className="grid grid-cols-2 gap-2">
          {POPULAR_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group min-h-[44px] px-3.5 py-2 rounded-md border border-border bg-card text-xs font-mono font-semibold text-foreground hover:border-border-strong inline-flex items-center justify-between gap-2 transition-colors"
            >
              <span className="truncate">{item.label}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground group-hover:text-primary-ink group-hover:translate-x-0.5 transition-[transform,color]" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
