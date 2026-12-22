import { Link } from 'react-router-dom';
import {
  ArrowRight,
  AudioLines,
  FileImage,
  FileText,
  Film,
  Instagram,
  Scissors,
  VolumeX,
  Youtube,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import homeData from '@/data/homeData.json';

const ICON_MAP: Record<string, LucideIcon> = {
  scissors: Scissors,
  audioLines: AudioLines,
  volumeX: VolumeX,
  youtube: Youtube,
  instagram: Instagram,
  film: Film,
  fileImage: FileImage,
  fileText: FileText,
  zap: Zap,
};

export default function HomeToolsOverview() {
  return (
    <>
      <section className="border-y border-border bg-secondary/45 py-16 lg:py-20" id="popular-tools">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 text-center sm:text-left">
            <div>
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                01 / Curated Utilities
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground mt-1.5 text-balance">
                Popular Tools
              </h2>
            </div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto sm:mx-0 text-pretty">
              Focused single-task tools with transparent execution labels. Never fake progress or hidden uploads.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {homeData.popularTools.map((tool) => {
              const Icon = ICON_MAP[tool.icon] ?? Zap;
              return (
                <Link
                  key={tool.title}
                  to={tool.to}
                  className="group bg-card border border-border hover:border-foreground/45 rounded-lg p-6 transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/10 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-mono rounded border ${
                          tool.isLocal
                            ? 'bg-accent text-accent-foreground border-foreground/15'
                            : 'bg-secondary text-secondary-foreground border-border'
                        }`}
                      >
                        {tool.mode}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-bold text-foreground group-hover:underline decoration-2 underline-offset-4">
                        {tool.title}
                      </h3>
                      <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                        {tool.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs font-mono text-muted-foreground pt-3 border-t border-border/70">
                    <span>{tool.category}</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 lg:py-20" id="categories">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 text-center sm:text-left">
          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
              02 / Directory
            </span>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground mt-1.5 text-balance">
              Browse by Category
            </h2>
          </div>
          <Link to="/tools" className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] text-sm font-semibold text-foreground hover:underline">
            <span>View full tool directory</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="divide-y divide-border border border-border rounded-lg bg-card overflow-hidden">
          {homeData.categories.map((cat) => {
            const Icon = ICON_MAP[cat.icon] ?? Zap;
            return (
              <Link
                key={cat.title}
                to={cat.to}
                className="group flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 hover:bg-secondary/50 transition-colors"
              >
                <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-md bg-secondary border border-border flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-foreground" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-bold text-foreground">{cat.title}</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">{cat.subtitle}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between md:justify-end gap-2 shrink-0">
                  <div className="flex flex-wrap md:justify-end md:max-w-[230px] xl:max-w-none xl:flex-nowrap items-center gap-2">
                    {cat.formats.map((fmt) => (
                      <span
                        key={fmt}
                        className="px-2.5 py-1 text-xs font-mono bg-background border border-border rounded text-foreground whitespace-nowrap"
                      >
                        {fmt}
                      </span>
                    ))}
                  </div>
                  <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-1 transition-transform ml-1 shrink-0" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}
