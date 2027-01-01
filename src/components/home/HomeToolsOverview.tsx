import { Link } from 'react-router-dom';
import {
  ArrowRight,
  AudioLines,
  FileImage,
  FileText,
  Film,
  Scissors,
  VolumeX,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import homeData from '@/data/homeData.json';

const ICON_MAP: Record<string, LucideIcon> = {
  scissors: Scissors,
  audioLines: AudioLines,
  volumeX: VolumeX,
  film: Film,
  fileImage: FileImage,
  fileText: FileText,
  zap: Zap,
};

const CAT_DOT: Record<string, string> = {
  Audio: 'bg-cat-audio',
  Video: 'bg-cat-video',
  Image: 'bg-cat-image',
  PDF: 'bg-cat-pdf',
  Utilities: 'bg-cat-utilities',
};

export default function HomeToolsOverview() {
  return (
    <>
      <section className="border-y border-border-subtle bg-surface-subtle/60 py-14 lg:py-20" id="popular-tools">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-8 text-center sm:text-left">
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-[-0.025em] text-foreground text-balance">
              Popular tools
            </h2>
            <Link
              to="/tools"
              className="group inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] text-sm font-semibold text-primary-ink hover:underline underline-offset-4"
            >
              <span>All tools</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {homeData.popularTools.map((tool) => {
              const Icon = ICON_MAP[tool.icon] ?? Zap;
              const dotCls = CAT_DOT[tool.category] ?? 'bg-cat-utilities';
              return (
                <Link
                  key={tool.title}
                  to={tool.to}
                  className="group bg-card border border-border-subtle hover:border-border-strong rounded-lg p-5 shadow-[var(--shadow-bench)] transition-[border-color,background-color] duration-[var(--duration-fast)] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-9 h-9 rounded-md bg-surface-subtle text-foreground flex items-center justify-center group-hover:bg-primary-soft group-hover:text-primary-ink transition-colors duration-[var(--duration-fast)]">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                      <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                      {tool.category}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-base sm:text-lg font-bold text-foreground group-hover:text-primary-ink transition-colors">
                      {tool.title}
                    </h3>
                    <p className="text-sm text-foreground-secondary mt-1 leading-relaxed">
                      {tool.description}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 lg:py-20" id="categories">
        <div className="mb-7 text-center sm:text-left">
          <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-[-0.025em] text-foreground text-balance">
            Browse by category
          </h2>
        </div>

        <div className="divide-y divide-border-subtle border-y border-border-subtle">
          {homeData.categories.map((cat) => {
            const Icon = ICON_MAP[cat.icon] ?? Zap;
            return (
              <Link
                key={cat.title}
                to={cat.to}
                className="group flex flex-col md:flex-row md:items-center justify-between gap-4 py-5 px-2 hover:bg-surface-subtle/60 transition-colors duration-[var(--duration-fast)]"
              >
                <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-md bg-card border border-border-subtle flex items-center justify-center shrink-0 text-foreground group-hover:border-border-strong transition-colors">
                    <Icon className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-bold text-foreground group-hover:text-primary-ink transition-colors">
                      {cat.title}
                    </h3>
                    <p className="text-sm text-foreground-secondary mt-0.5">{cat.subtitle}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between md:justify-end gap-1.5 shrink-0">
                  <div className="flex flex-wrap md:justify-end items-center gap-1.5">
                    {cat.formats.map((fmt) => (
                      <span
                        key={fmt}
                        className="px-2 py-0.5 text-[11px] font-mono bg-surface-subtle text-foreground-secondary rounded-[4px] whitespace-nowrap"
                      >
                        {fmt}
                      </span>
                    ))}
                  </div>
                  <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary-ink group-hover:translate-x-1 transition-[transform,color] ml-2 shrink-0" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}
