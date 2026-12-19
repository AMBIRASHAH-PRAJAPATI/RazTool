import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Zap } from 'lucide-react';
import HeroWaveformDemo from '@/components/HeroWaveformDemo';

export default function HomeHero() {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-10 pb-16 lg:pt-16 lg:pb-24">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        <div className="lg:col-span-5 space-y-6 text-center lg:text-left">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-border bg-card text-xs font-mono text-muted-foreground">
            <span className="w-2 h-2 rounded-full bg-primary inline-block" aria-hidden="true" />
            <span>Browser-First Media Utilities</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.08] text-balance">
            Useful media tools. No editing software required.
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed text-pretty max-w-xl mx-auto lg:mx-0">
            Trim audio, extract soundtracks, mute videos, or save authorized media, directly from a clean workspace with honest local vs. server labels.
          </p>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
            <Link
              to="/tools"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20 hover:brightness-95 transition-all"
            >
              <span>Explore tools</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/tools?category=audio"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold bg-card text-foreground rounded-md border border-border hover:border-foreground/40 transition-colors"
            >
              <span>Browse audio &amp; video</span>
            </Link>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs font-mono text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-lime-700 dark:text-lime-400" />
              Processed on your device
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-lime-700 dark:text-lime-400" />
              Zero install · Free tier
            </span>
          </div>
        </div>

        <div className="lg:col-span-7">
          <HeroWaveformDemo />
        </div>
      </div>
    </section>
  );
}
