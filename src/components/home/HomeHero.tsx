import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Zap } from 'lucide-react';
import { getRegistrySummary } from '@/data/toolsCatalog';
import HeroWaveformDemo from '@/components/HeroWaveformDemo';

export default function HomeHero() {
  const { localCount } = getRegistrySummary();

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-10 pb-14 lg:pt-14 lg:pb-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
        <div className="lg:col-span-5 space-y-5 text-center lg:text-left">
          <h1 className="font-display text-4xl sm:text-5xl lg:text-[52px] font-bold tracking-[-0.03em] text-foreground leading-[1.06] text-balance">
            Edit media and PDFs. Your files stay in your browser.
          </h1>

          <p className="text-base sm:text-[17px] text-foreground-secondary leading-relaxed text-pretty max-w-lg mx-auto lg:mx-0">
            {localCount} browser tools for audio, video, images, PDFs, and data files. Open a file, make your edits, and save it right away. Free, with no account.
          </p>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center lg:justify-start gap-3 pt-1">
            <Link
              to="/tools"
              className="group inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 text-sm font-semibold bg-primary text-primary-foreground rounded-md hover:bg-primary-hover transition-[background-color,transform] duration-[var(--duration-fast)] active:scale-[0.98]"
            >
              <span>Browse {localCount} tools</span>
              <ArrowRight className="w-4 h-4 transition-transform duration-[var(--duration-fast)] group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/tools?category=pdf"
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 text-sm font-semibold bg-card text-foreground rounded-md border border-border-control hover:border-border-strong hover:bg-surface-subtle transition-colors duration-[var(--duration-fast)] active:scale-[0.98]"
            >
              <span>PDF tools</span>
            </Link>
          </div>

          <div className="pt-1 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs font-mono text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-primary-ink" />
              Zero uploads
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-primary-ink" />
              No install
            </span>
          </div>
        </div>

        <div className="lg:col-span-7 animate-rb-hero-rise">
          <HeroWaveformDemo />
        </div>
      </div>
    </section>
  );
}
