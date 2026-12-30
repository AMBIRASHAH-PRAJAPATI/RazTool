import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, AudioLines, ChevronDown, Clock, FileImage, FileText, Film, Search, Star, Wrench } from 'lucide-react';
import {
  CATEGORY_ORDER,
  MEDIA_TOOLS,
  getCatalogSeoKeywords,
  getCategoryLabel,
  getRegistrySummary,
  matchesToolQuery,
  type ToolCategory,
} from '@/data/toolsCatalog';
import { buildRouteMeta, SITE_URL, withTrailingSlash } from '@/lib/seo';
import { captureEvent } from '@/lib/posthog';

export function meta() {
  const { localCount } = getRegistrySummary();
  return buildRouteMeta({
    title: `All ${localCount} Local Media Tools — PDF Editor, Office, Image, Audio & Video | RazWebTools`,
    description: `Browse ${localCount} local in-browser tools including a private PDF editor (sign, compress, redact, merge, split, compare), Word & Excel converters, OCR, CSV/JSON, images, audio & video.`,
    keywords: getCatalogSeoKeywords([
      'all media tools',
      'pdf editor',
      'free pdf tools',
      'qr',
      'qr code',
      'pdf se word',
      'word se pdf',
      'image se pdf',
      'pdf size kam',
      'photo ka size kam',
      'background hatao',
      'video se mp3',
    ]),
    path: '/tools',
  });
}

const CATEGORY_TABS: { id: 'all' | ToolCategory; label: string }[] = [
  { id: 'all', label: 'All Tools' },
  ...CATEGORY_ORDER.map((id) => ({ id, label: getCategoryLabel(id) })),
];

const FORMAT_OPTIONS = [
  'ALL',
  'MP3',
  'WAV',
  'M4A',
  'FLAC',
  'OGG',
  'MP4',
  'WEBM',
  'MOV',
  'MKV',
  'GIF',
  'PNG',
  'JPG',
  'WEBP',
  'SVG',
  'PDF',
  'DOCX',
  'XLSX',
  'CSV',
  'JSON',
  'TXT',
  'ZIP',
];

function categoryIcon(cat: ToolCategory) {
  switch (cat) {
    case 'audio':
      return AudioLines;
    case 'video':
      return Film;
    case 'image':
      return FileImage;
    case 'pdf':
      return FileText;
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
  const [showAllFavorites, setShowAllFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const rawFavs = localStorage.getItem('razwebtools-favorites') ?? localStorage.getItem('raztool-favorites');
      if (rawFavs) setFavorites(JSON.parse(rawFavs));
      const rawRecent = localStorage.getItem('razwebtools-recent-tools') ?? localStorage.getItem('raztool-recent-tools');
      if (rawRecent) setRecentIds(JSON.parse(rawRecent));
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
      const adding = !prev.includes(id);
      const next = adding ? [...prev, id] : prev.filter((item) => item !== id);
      localStorage.setItem('razwebtools-favorites', JSON.stringify(next));
      captureEvent('tool_favorited', {
        target_tool_slug: id,
        action: adding ? 'add' : 'remove',
      });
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
        return matchesToolQuery(tool, q);
      }
      return true;
    });
  }, [category, search, formatFilter, onlyFavorites, favorites]);

  const favoriteTools = useMemo(() => {
    return MEDIA_TOOLS.filter((t) => favorites.includes(t.id));
  }, [favorites]);
  const recentTools = useMemo(() => {
    return recentIds
      .map((id) => MEDIA_TOOLS.find((t) => t.id === id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .slice(0, 4);
  }, [recentIds]);
  const clearRecentTools = () => {
    setRecentIds([]);
    try {
      localStorage.removeItem('razwebtools-recent-tools');
      localStorage.removeItem('raztool-recent-tools');
    } catch {
      // Ignore storage errors.
    }
  };
  const visibleFavoriteTools = showAllFavorites ? favoriteTools : favoriteTools.slice(0, 4);
  const hiddenFavoriteCount = Math.max(0, favoriteTools.length - 4);
  const isDefaultBrowse =
    !onlyFavorites && category === 'all' && formatFilter === 'ALL' && search.trim() === '';
  const { localCount } = getRegistrySummary();
  const structuredData = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: `All ${localCount} Local Media Tools — RazWebTools`,
      url: `${SITE_URL}/tools/`,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: MEDIA_TOOLS.length,
        itemListElement: MEDIA_TOOLS.map((tool, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: tool.name,
          url: `${SITE_URL}${withTrailingSlash(`/tools/${tool.slug}`)}`,
        })),
      },
    }),
    [localCount],
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 space-y-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      {/* Header */}
      <div className="space-y-3 border-b border-border pb-8 text-center sm:text-left">
        <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
          Directory · Browser Media Studio
        </span>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-foreground text-balance">
          All Media Tools
        </h1>
        <p className="text-muted-foreground max-w-2xl mx-auto sm:mx-0 text-base text-pretty">
          Filter by category or format. All {localCount} tools run locally in your browser (via Web Audio, Canvas, FFmpeg.wasm, PDF.js/pdf-lib, MediaPipe, and QR decoders) without uploading files.
        </p>
      </div>

      {/* Favorites Strip — only rendered in default browse mode so active filters show a clean, non-duplicated grid */}
      {favoriteTools.length > 0 && isDefaultBrowse && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-foreground inline-flex items-center gap-2">
              <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
              Favorites ({favoriteTools.length})
            </h2>

            {hiddenFavoriteCount > 0 && (
              <button
                type="button"
                aria-expanded={showAllFavorites}
                onClick={() => setShowAllFavorites((prev) => !prev)}
                className="cursor-pointer inline-flex items-center gap-1.5 min-h-[40px] text-xs font-mono font-semibold text-foreground hover:underline px-3 py-1 rounded-md border border-border bg-card hover:border-foreground/40 transition-colors"
              >
                <span>
                  {showAllFavorites ? 'Show less' : `Show more (${hiddenFavoriteCount})`}
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {visibleFavoriteTools.map((tool) => {
              const Icon = categoryIcon(tool.category);
              return (
                <article
                  key={tool.id}
                  className="relative group bg-card border border-foreground/20 hover:border-foreground rounded-lg p-4 sm:p-5 transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Icon className="w-5 h-5 text-lime-700 dark:text-lime-400" />
                      <button
                        type="button"
                        aria-label={`Remove ${tool.name} from favorites`}
                        onClick={() => toggleFavorite(tool.id)}
                        className="relative z-10 cursor-pointer w-11 h-11 -mr-2 -mt-2 inline-flex items-center justify-center rounded-md hover:bg-secondary text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                      </button>
                    </div>
                    <h3 className="font-display text-base font-bold text-foreground group-hover:underline">
                      <Link
                        to={`/tools/${tool.slug}`}
                        className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                      >
                        {tool.name}
                      </Link>
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{tool.description}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs font-mono text-foreground pt-2 border-t border-border">
                    <span className="truncate min-w-0">{tool.outputs.join(' / ')}</span>
                    <span className="inline-flex items-center gap-1 font-semibold shrink-0">
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <section id="directory-search" className="space-y-5">
        {recentTools.length > 0 && !onlyFavorites && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-border bg-card/70">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground shrink-0">
                <Clock className="w-3.5 h-3.5" />
                <span>Recently used:</span>
              </span>
              {recentTools.map((tool) => (
                <Link
                  key={tool.id}
                  to={`/tools/${tool.slug}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-background hover:border-foreground/40 text-xs font-mono text-foreground transition-colors"
                >
                  <span>{tool.name}</span>
                </Link>
              ))}
            </div>
            <button
              type="button"
              onClick={clearRecentTools}
              className="text-[11px] font-mono text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
            >
              Clear
            </button>
          </div>
        )}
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

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <div className="relative inline-flex items-center w-full sm:w-auto">
              <select
                aria-label="Filter by format"
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                className="cursor-pointer appearance-none w-full sm:w-auto h-11 pl-3.5 pr-9 text-xs font-mono bg-background border border-border rounded-md outline-none focus:border-foreground"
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
              aria-pressed={onlyFavorites}
              onClick={() => setOnlyFavorites((prev) => !prev)}
              className={`cursor-pointer h-11 px-3 text-xs font-mono rounded-md border inline-flex items-center justify-center gap-1.5 transition-colors ${
                onlyFavorites
                  ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              <Star className={`w-3.5 h-3.5 shrink-0 ${onlyFavorites ? 'fill-current' : ''}`} />
              <span>Favorites ({favorites.length})</span>
            </button>
          </div>
        </div>

        {/* Category Tabs + Result Count */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={category === tab.id}
                onClick={() => handleCategoryChange(tab.id)}
                className={`cursor-pointer shrink-0 min-h-[40px] px-3.5 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                  category === tab.id
                    ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono text-muted-foreground shrink-0">
            Showing {filteredTools.length} of {MEDIA_TOOLS.length}
          </span>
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
                <article
                  key={tool.id}
                  className="relative group bg-card border border-border rounded-lg p-4 sm:p-5 flex flex-col justify-between gap-3 hover:border-foreground/40 hover:-translate-y-0.5 transition-all"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground min-w-0">
                        <Icon className="w-4 h-4 text-foreground shrink-0" />
                        <span className="truncate">{getCategoryLabel(tool.category)}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={isFav ? `Remove ${tool.name} from favorites` : `Favorite ${tool.name}`}
                          aria-pressed={isFav}
                          onClick={() => toggleFavorite(tool.id)}
                          className="relative z-10 cursor-pointer w-11 h-11 -mr-2 -my-2 inline-flex items-center justify-center rounded-md hover:bg-secondary text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-500' : ''}`} />
                        </button>
                        {!isLive && (
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded border bg-secondary text-muted-foreground border-border">
                            Upcoming
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <h3 className="font-display text-base font-bold text-foreground group-hover:underline">
                        <Link
                          to={`/tools/${tool.slug}`}
                          className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                        >
                          {tool.name}
                        </Link>
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed line-clamp-2">
                        {tool.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-border/70 text-xs font-mono">
                    <span className="text-muted-foreground truncate min-w-0">
                      {tool.inputs.slice(0, 3).join('/')} → {tool.outputs.join('/')}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground shrink-0">
                      <span>{isLive ? 'Open' : 'Details'}</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default MediaToolsPage;
