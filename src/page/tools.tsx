import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Clock,
  Search,
  SearchX,
  Star,
  X,
} from 'lucide-react';
import {
  CATEGORY_ORDER,
  MEDIA_TOOLS,
  getCatalogSeoKeywords,
  getCategoryLabel,
  getRegistrySummary,
  matchesToolQuery,
  type MediaToolItem,
  type ToolCategory,
} from '@/data/toolsCatalog';
import { buildRouteMeta, SITE_URL, withTrailingSlash } from '@/lib/seo';
import { captureEvent } from '@/lib/posthog';
import { Badge } from '@/components/ui/badge';
import { AppSelect, type SelectOption } from '@/components/ui/select';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';

export function meta() {
  const { localCount } = getRegistrySummary();
  return buildRouteMeta({
    title: `All ${localCount} Local Media Tools | RazWebTools`,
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
  { id: 'all', label: 'All' },
  ...CATEGORY_ORDER.map((id) => ({ id, label: getCategoryLabel(id) })),
];

const CATEGORY_DOTS: Record<ToolCategory, string> = {
  audio: 'bg-cat-audio',
  video: 'bg-cat-video',
  image: 'bg-cat-image',
  pdf: 'bg-cat-pdf',
  utilities: 'bg-cat-utilities',
};

const FORMAT_SELECT_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'All formats' },
  ...['MP3', 'WAV', 'M4A', 'FLAC', 'OGG'].map((v) => ({ value: v, label: v, group: 'Audio' })),
  ...['MP4', 'WEBM', 'MOV', 'MKV', 'GIF'].map((v) => ({ value: v, label: v, group: 'Video' })),
  ...['PNG', 'JPG', 'WEBP', 'SVG'].map((v) => ({ value: v, label: v, group: 'Image' })),
  ...['PDF', 'DOCX', 'XLSX', 'CSV', 'JSON', 'TXT', 'ZIP'].map((v) => ({ value: v, label: v, group: 'Document & Data' })),
];

function MediaToolsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlCategory = (searchParams.get('category') as 'all' | ToolCategory) || 'all';
  const urlQuery = searchParams.get('q') ?? '';
  const urlFormat = (searchParams.get('format') ?? 'ALL').toUpperCase();

  const [category, setCategory] = useState<'all' | ToolCategory>(
    CATEGORY_TABS.some((c) => c.id === urlCategory) ? urlCategory : 'all'
  );
  const [searchDraft, setSearchDraft] = useState(urlQuery);
  const [search, setSearch] = useState(urlQuery);
  const [formatFilter, setFormatFilter] = useState(
    FORMAT_SELECT_OPTIONS.some((o) => o.value === urlFormat) ? urlFormat : 'ALL'
  );
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [lastPoppedFav, setLastPoppedFav] = useState<string | null>(null);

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

  // Sync external URL changes (e.g. clicking navbar category links)
  useEffect(() => {
    const param = (searchParams.get('category') as 'all' | ToolCategory) || 'all';
    if (CATEGORY_TABS.some((c) => c.id === param)) setCategory(param);
    const fmt = (searchParams.get('format') ?? 'ALL').toUpperCase();
    if (FORMAT_SELECT_OPTIONS.some((o) => o.value === fmt)) setFormatFilter(fmt);
  }, [searchParams]);

  // Debounce search query and sync to URL `?q=`
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchDraft);
      const next = new URLSearchParams(searchParams);
      if (searchDraft.trim()) next.set('q', searchDraft.trim());
      else next.delete('q');
      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: true });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchDraft, searchParams, setSearchParams]);

  const toggleFavorite = (id: string, name: string) => {
    setFavorites((prev) => {
      const adding = !prev.includes(id);
      const next = adding ? [...prev, id] : prev.filter((item) => item !== id);
      try {
        localStorage.setItem('razwebtools-favorites', JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      captureEvent('tool_favorited', {
        target_tool_slug: id,
        action: adding ? 'add' : 'remove',
      });
      if (adding) {
        setLastPoppedFav(id);
        toast.success(`Saved ${name}`, { id: `fav-${id}`, duration: 2200 });
      } else {
        toast.info(`Removed ${name}`, {
          id: `fav-${id}`,
          actionLabel: 'Undo',
          onAction: () => {
            setFavorites((curr) => {
              const restored = curr.includes(id) ? curr : [...curr, id];
              try {
                localStorage.setItem('razwebtools-favorites', JSON.stringify(restored));
              } catch {
                // Ignore storage errors.
              }
              return restored;
            });
          },
        });
      }
      return next;
    });
  };

  const handleCategoryChange = (cat: 'all' | ToolCategory) => {
    setCategory(cat);
    const next = new URLSearchParams(searchParams);
    if (cat === 'all') next.delete('category');
    else next.set('category', cat);
    setSearchParams(next, { replace: true });
  };

  const handleFormatChange = (fmt: string) => {
    setFormatFilter(fmt);
    const next = new URLSearchParams(searchParams);
    if (fmt === 'ALL') next.delete('format');
    else next.set('format', fmt);
    setSearchParams(next, { replace: true });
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
      if (q) return matchesToolQuery(tool, q);
      return true;
    });
  }, [category, search, formatFilter, onlyFavorites, favorites]);

  const showGrouped =
    category === 'all' && !search.trim() && formatFilter === 'ALL' && !onlyFavorites;

  const groupedTools = useMemo(() => {
    const map = new Map<ToolCategory, MediaToolItem[]>();
    for (const cat of CATEGORY_ORDER) {
      map.set(cat, []);
    }
    for (const tool of filteredTools) {
      map.get(tool.category)?.push(tool);
    }
    return CATEGORY_ORDER.map((cat) => ({
      cat,
      items: map.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filteredTools]);

  const recentTools = useMemo(() => {
    return recentIds
      .map((id) => MEDIA_TOOLS.find((t) => t.id === id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .slice(0, 4);
  }, [recentIds]);

  const clearRecentTools = () => {
    const backup = [...recentIds];
    setRecentIds([]);
    try {
      localStorage.removeItem('razwebtools-recent-tools');
      localStorage.removeItem('raztool-recent-tools');
    } catch {
      // Ignore storage errors.
    }
    toast.info('Cleared recent tools', {
      id: 'clear-recents',
      actionLabel: 'Undo',
      onAction: () => {
        setRecentIds(backup);
        try {
          localStorage.setItem('razwebtools-recent-tools', JSON.stringify(backup));
        } catch {
          // Ignore storage errors.
        }
      },
    });
  };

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
    [localCount]
  );

  const renderToolCard = (tool: MediaToolItem, showCategoryTag: boolean) => {
    const isFav = favorites.includes(tool.id);
    const isLive = tool.status === 'available';
    const shouldPop = lastPoppedFav === tool.id && isFav;
    return (
      <article
        key={tool.id}
        className="relative group bg-card border border-border-subtle hover:border-border-strong rounded-lg p-4 sm:p-5 shadow-[var(--shadow-bench)] space-y-1.5 transition-colors duration-[var(--duration-fast)]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            {showCategoryTag && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${CATEGORY_DOTS[tool.category]}`}
                />
                <span className="truncate">{getCategoryLabel(tool.category)}</span>
              </span>
            )}
            <h3 className="font-display text-base font-bold text-foreground group-hover:text-primary-ink transition-colors leading-snug">
              <Link
                to={`/tools/${tool.slug}`}
                className="after:absolute after:inset-0 rounded-sm"
              >
                {tool.name}
              </Link>
            </h3>
          </div>
          <div className="flex items-center gap-1 shrink-0 -mr-2 -mt-1.5">
            {!isLive && <Badge variant="secondary">Soon</Badge>}
            <button
              type="button"
              aria-label={isFav ? `Remove ${tool.name} from favorites` : `Save ${tool.name}`}
              aria-pressed={isFav}
              onClick={() => toggleFavorite(tool.id, tool.name)}
              className="relative z-10 w-9 h-9 inline-flex items-center justify-center rounded-md hover:bg-surface-subtle text-muted-foreground hover:text-foreground transition-colors"
            >
              <Star
                className={`w-4 h-4 transition-colors ${
                  isFav ? 'fill-warning text-warning' : ''
                } ${shouldPop ? 'animate-rb-pop' : ''}`}
              />
            </button>
          </div>
        </div>

        <p className="text-xs sm:text-[13px] text-foreground-secondary leading-relaxed line-clamp-2">
          {tool.description}
        </p>
      </article>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-7 space-y-5">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      {/* Compact single-row header — tools start immediately above the fold */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
            Tools
          </h1>
          <Badge variant="secondary" className="text-xs px-2 py-0.5 tabular-nums">
            {filteredTools.length}
          </Badge>
        </div>

        {recentTools.length > 0 && !onlyFavorites && (
          <div className="hidden md:flex items-center gap-1.5 min-w-0">
            <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            {recentTools.slice(0, 3).map((tool) => (
              <Link
                key={tool.id}
                to={`/tools/${tool.slug}`}
                className="px-2 py-1 rounded-[5px] bg-surface-subtle hover:bg-primary-soft hover:text-primary-ink text-xs font-medium text-foreground-secondary transition-colors truncate max-w-[160px]"
              >
                {tool.name}
              </Link>
            ))}
            <ActionTooltip label="Clear recent">
              <button
                type="button"
                aria-label="Clear recent tools"
                onClick={clearRecentTools}
                className="w-8 h-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-surface-subtle transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </ActionTooltip>
          </div>
        )}
      </header>

      {/* Search & filter bar (Navbar search hidden on /tools) */}
      <section id="directory-search" className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search tools"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search tools or formats..."
              className="w-full h-11 md:h-10 pl-9 pr-9 text-base md:text-sm bg-card border border-border-control rounded-md outline-none hover:border-border-strong focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/20 transition-colors"
            />
            {searchDraft && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchDraft('');
                  setSearch('');
                }}
                className="w-8 h-8 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <AppSelect
              ariaLabel="Filter by format"
              value={formatFilter}
              onValueChange={handleFormatChange}
              options={FORMAT_SELECT_OPTIONS}
              placeholder="All formats"
              mono
              align="right"
              className="flex-1 sm:flex-none sm:min-w-[144px]"
              menuClassName="min-w-[180px]"
            />

            <ActionTooltip label={onlyFavorites ? 'Showing favorites' : 'Favorites'}>
              <button
                type="button"
                aria-label={onlyFavorites ? `Showing ${favorites.length} favorite tools` : `Show ${favorites.length} favorite tools`}
                aria-pressed={onlyFavorites}
                onClick={() => setOnlyFavorites((prev) => !prev)}
                className={`relative h-11 md:h-10 px-3 rounded-md border inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 ${
                  onlyFavorites
                    ? 'bg-primary-soft text-primary-ink border-primary font-semibold'
                    : 'bg-card text-muted-foreground border-border-control hover:border-border-strong hover:text-foreground'
                }`}
              >
                <Star className={`w-4 h-4 shrink-0 ${onlyFavorites ? 'fill-current' : ''}`} />
                <Badge
                  variant={onlyFavorites ? 'default' : 'secondary'}
                  className="px-1.5 py-0 text-[10px] min-w-[20px] justify-center tabular-nums"
                >
                  {favorites.length}
                </Badge>
              </button>
            </ActionTooltip>
          </div>
        </div>

        {/* Category horizontal rail with right scroll-fade cue on narrow screens */}
        <div className="relative border-b border-border-subtle">
          <div className="flex items-center gap-1 overflow-x-auto pb-2 pr-8">
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleCategoryChange(tab.id)}
                  className={`shrink-0 min-h-[38px] px-3 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors duration-[var(--duration-fast)] ${
                    active
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-surface-subtle'
                  }`}
                >
                  {tab.id !== 'all' && !active && (
                    <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${CATEGORY_DOTS[tab.id]}`} />
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
          <span
            aria-hidden="true"
            className="pointer-events-none sm:hidden absolute right-0 top-0 bottom-2 w-8 bg-gradient-to-l from-background to-transparent"
          />
        </div>

        {/* Compact mobile-only recent scroller */}
        {recentTools.length > 0 && !onlyFavorites && (
          <div className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
            <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            {recentTools.map((tool) => (
              <Link
                key={tool.id}
                to={`/tools/${tool.slug}`}
                className="shrink-0 px-2.5 py-1 rounded-[5px] bg-surface-subtle text-xs text-foreground-secondary whitespace-nowrap"
              >
                {tool.name}
              </Link>
            ))}
          </div>
        )}

        {/* Tool cards: grouped by category on default view, flat grid when filtering */}
        {filteredTools.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <SearchX className="w-7 h-7 text-muted-foreground mx-auto" />
            <p className="font-display text-lg font-bold text-foreground">No matching tools</p>
            <p className="text-sm text-foreground-secondary">
              Clear your filters to view all {MEDIA_TOOLS.length} tools.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchDraft('');
                setSearch('');
                setFormatFilter('ALL');
                setOnlyFavorites(false);
                setSearchParams({}, { replace: true });
                setCategory('all');
              }}
              className="min-h-[42px] px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-md hover:bg-primary-hover transition-colors"
            >
              Reset filters
            </button>
          </div>
        ) : showGrouped ? (
          <div className="space-y-8 pt-2">
            {groupedTools.map(({ cat, items }) => (
              <section key={cat} className="space-y-3" aria-labelledby={`cat-heading-${cat}`}>
                <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
                  <span aria-hidden="true" className={`w-2 h-2 rounded-full ${CATEGORY_DOTS[cat]}`} />
                  <h2
                    id={`cat-heading-${cat}`}
                    className="font-display text-lg font-bold text-foreground"
                  >
                    {getCategoryLabel(cat)}
                  </h2>
                  <Badge variant="secondary" className="tabular-nums text-[11px] px-1.5 py-0">
                    {items.length}
                  </Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {items.map((tool) => renderToolCard(tool, false))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-1">
            {filteredTools.map((tool) => renderToolCard(tool, category === 'all'))}
          </div>
        )}
      </section>
    </div>
  );
}

export default MediaToolsPage;
