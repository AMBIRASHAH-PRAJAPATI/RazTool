import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, AudioLines, ChevronDown, FileImage, Film, Search, Star, Wrench } from 'lucide-react';
import { MEDIA_TOOLS, type ToolCategory } from '@/data/toolsCatalog';
import { buildRouteMeta } from '@/lib/seo';

export function meta() {
  return buildRouteMeta({
    title: 'All Media Tools — RazTool',
    description:
      'Browse audio, video, image, and PDF utilities that run locally in your browser with FFmpeg.wasm and Web APIs.',
    path: '/tools',
  });
}

const CATEGORY_TABS: { id: 'all' | ToolCategory; label: string }[] = [
  { id: 'all', label: 'All Tools' },
  { id: 'audio', label: 'Audio' },
  { id: 'video', label: 'Video' },
  { id: 'image-pdf', label: 'Image & PDF' },
  { id: 'utilities', label: 'Utilities' },
];

const FORMAT_OPTIONS = ['ALL', 'MP3', 'WAV', 'AAC', 'MP4', 'WEBM', 'GIF', 'PNG', 'PDF'];

function categoryIcon(cat: ToolCategory) {
  switch (cat) {
    case 'audio':
      return AudioLines;
    case 'video':
      return Film;
    case 'image-pdf':
      return FileImage;
    default:
      return Wrench;
  }
}

function MediaToolsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlCategory = (searchParams.get('category') as 'all' | ToolCategory) || 'all';
  const [category, setCategory] = useState<'all' | ToolCategory>(
    CATEGORY_TABS.some((c) => c.id === urlCategory) ? urlCategory : 'all'
  );
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState('ALL');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('raztool-favorites');
      if (raw) setFavorites(JSON.parse(raw));
    } catch {
      // Ignore invalid localStorage data.
    }
  }, []);

  useEffect(() => {
    const param = (searchParams.get('category') as 'all' | ToolCategory) || 'all';
    if (CATEGORY_TABS.some((c) => c.id === param)) setCategory(param);
  }, [searchParams]);

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      localStorage.setItem('raztool-favorites', JSON.stringify(next));
      return next;
    });
  };

  const handleCategoryChange = (cat: 'all' | ToolCategory) => {
    setCategory(cat);
    if (cat === 'all') {
      searchParams.delete('category');
      setSearchParams(searchParams, { replace: true });
    } else {
      setSearchParams({ category: cat }, { replace: true });
    }
  };

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MEDIA_TOOLS.filter((tool) => {
      if (category !== 'all' && tool.category !== category) return false;
      if (onlyFavorites && !favorites.includes(tool.id)) return false;
      if (formatFilter !== 'ALL') {
        const allFormats = [...tool.inputs, ...tool.outputs].map((f) => f.toUpperCase());
        if (!allFormats.includes(formatFilter)) return false;
      }
      if (q) {
        return (
          tool.name.toLowerCase().includes(q) ||
          tool.description.toLowerCase().includes(q) ||
          tool.inputs.some((i) => i.toLowerCase().includes(q)) ||
          tool.outputs.some((o) => o.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [category, search, formatFilter, onlyFavorites, favorites]);

  const favoriteTools = useMemo(() => {
    return MEDIA_TOOLS.filter((t) => favorites.includes(t.id));
  }, [favorites]);
  const visibleFavoriteTools = favoriteTools.slice(0, 4);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 space-y-12">
      {/* Header */}
      <div className="space-y-3 border-b border-border pb-8">
        <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
          Directory · Browser Media Studio
        </span>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-foreground">
          All Media Tools
        </h1>
        <p className="text-muted-foreground max-w-2xl text-base">
          Filter by category or format. All {MEDIA_TOOLS.length} tools run inside your browser via Web Audio API, Canvas, and FFmpeg.wasm with zero server uploads.
        </p>
      </div>

      {/* Favorites Strip — only rendered when user has favorites, capped at 4 */}
      {favoriteTools.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-foreground inline-flex items-center gap-2">
              <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
              Favorite Tools
            </h2>

            {favoriteTools.length > 4 && (
              <button
                type="button"
                onClick={() => {
                  setOnlyFavorites(true);
                  document.getElementById('directory-search')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-foreground hover:underline px-2.5 py-1 rounded-md border border-border bg-card hover:border-foreground/40 transition-colors"
              >
                <span>Show more ({favoriteTools.length})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {visibleFavoriteTools.map((tool) => {
              const Icon = categoryIcon(tool.category);
              return (
                <Link
                  key={tool.id}
                  to={`/tools/${tool.slug}`}
                  className="group cursor-pointer bg-card border border-foreground/20 hover:border-foreground rounded-lg p-5 transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Icon className="w-5 h-5 text-lime-700 dark:text-lime-400" />
                      <button
                        type="button"
                        aria-label={`Remove ${tool.name} from favorites`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleFavorite(tool.id);
                        }}
                        className="cursor-pointer p-1 rounded hover:bg-secondary text-muted-foreground"
                      >
                        <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                      </button>
                    </div>
                    <h3 className="font-display text-base font-bold text-foreground group-hover:underline">
                      {tool.name}
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{tool.description}</p>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono text-foreground pt-2 border-t border-border">
                    <span>{tool.outputs.join(' / ')}</span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <section id="directory-search" className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-card border border-border rounded-lg p-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tools by name, task, or format (e.g., trim, mp3, gif)..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-background border border-border rounded-md outline-none focus:border-foreground"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative inline-flex items-center">
              <select
                aria-label="Filter by format"
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                className="cursor-pointer appearance-none h-10 pl-3.5 pr-9 text-xs font-mono bg-background border border-border rounded-md outline-none focus:border-foreground"
              >
                {FORMAT_OPTIONS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt === 'ALL' ? 'All formats' : fmt}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground pointer-events-none absolute right-3" />
            </div>

            <button
              type="button"
              onClick={() => setOnlyFavorites((prev) => !prev)}
              className={`cursor-pointer h-10 px-3 text-xs font-mono rounded-md border inline-flex items-center gap-1.5 transition-colors ${
                onlyFavorites
                  ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-current' : ''}`} />
              <span>Favorites ({favorites.length})</span>
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap gap-2">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleCategoryChange(tab.id)}
              className={`cursor-pointer px-3.5 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                category === tab.id
                  ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Directory Results */}
        {filteredTools.length === 0 ? (
          <div className="border border-border rounded-lg bg-card p-10 text-center space-y-3">
            <p className="font-display text-lg font-bold text-foreground">No matching tools found</p>
            <p className="text-sm text-muted-foreground">
              Try clearing your search query, format filter, or favorites toggle.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFormatFilter('ALL');
                setOnlyFavorites(false);
                handleCategoryChange('all');
              }}
              className="cursor-pointer px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTools.map((tool) => {
              const Icon = categoryIcon(tool.category);
              const isFav = favorites.includes(tool.id);
              const isLive = tool.status === 'available';
              return (
                <Link
                  key={tool.id}
                  to={`/tools/${tool.slug}`}
                  className="group cursor-pointer bg-card border border-border rounded-lg p-5 flex flex-col justify-between gap-4 hover:border-foreground/40 hover:-translate-y-0.5 transition-all"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                        <Icon className="w-4 h-4 text-foreground" />
                        {tool.category}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={isFav ? `Remove ${tool.name} from favorites` : `Favorite ${tool.name}`}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            toggleFavorite(tool.id);
                          }}
                          className="cursor-pointer p-1 rounded hover:bg-secondary text-muted-foreground"
                        >
                          <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-500' : ''}`} />
                        </button>
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                            isLive
                              ? 'bg-accent text-accent-foreground border-foreground/15'
                              : 'bg-secondary text-muted-foreground border-border'
                          }`}
                        >
                          {isLive ? 'Available' : `Coming soon · ${tool.phaseLabel}`}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-display text-base font-bold text-foreground group-hover:underline">
                        {tool.name}
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        {tool.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-border/70 text-xs font-mono">
                    <span className="text-muted-foreground">
                      {tool.inputs.slice(0, 3).join('/')} → {tool.outputs.join('/')}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                      <span>{isLive ? 'Open' : 'Details'}</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default MediaToolsPage;
