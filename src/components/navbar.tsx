import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  AudioLines,
  ChevronDown,
  FileImage,
  FileText,
  Film,
  Menu,
  Moon,
  Search,
  Sun,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  MEDIA_TOOLS,
  NAV_CATEGORY_IDS,
  getCategoryLabel,
  type ToolCategory,
} from '@/data/toolsCatalog';
import { Badge } from '@/components/ui/badge';
import { ActionTooltip } from '@/components/ui/tooltip';
import SearchModal from './SearchModal';

const CATEGORY_ICONS: Record<ToolCategory, LucideIcon> = {
  audio: AudioLines,
  video: Film,
  image: FileImage,
  pdf: FileText,
  utilities: Wrench,
};

const CATEGORY_DOTS: Record<ToolCategory, string> = {
  audio: 'bg-cat-audio',
  video: 'bg-cat-video',
  image: 'bg-cat-image',
  pdf: 'bg-cat-pdf',
  utilities: 'bg-cat-utilities',
};

const NAV_ITEMS = [
  { to: '/tools', label: 'Tools', icon: Wrench, cat: null as ToolCategory | null },
  ...NAV_CATEGORY_IDS.map((cat) => ({
    to: `/tools?category=${cat}`,
    label: getCategoryLabel(cat),
    icon: CATEGORY_ICONS[cat],
    cat,
  })),
];

const Navbar = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [hoveredCat, setHoveredCat] = useState<ToolCategory | null>(null);
  const [isDark, setIsDark] = useState(false);
  const themeInitialized = useRef(false);
  const hoverCloseTimer = useRef<number | null>(null);
  const location = useLocation();

  // Hide the duplicate navbar search button when already on /tools where the inline filter input lives.
  const isToolsDirectory = location.pathname === '/tools' || location.pathname === '/tools/';

  const toolsByCat = useMemo(() => {
    const map: Record<ToolCategory, typeof MEDIA_TOOLS> = {
      audio: [],
      video: [],
      image: [],
      pdf: [],
      utilities: [],
    };
    for (const tool of MEDIA_TOOLS) {
      map[tool.category].push(tool);
    }
    return map;
  }, []);

  useEffect(() => {
    if (!themeInitialized.current) {
      themeInitialized.current = true;
      setIsDark(document.documentElement.classList.contains('dark'));
      return;
    }
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('razwebtools-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors.
    }
  }, [isDark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (hoveredCat) setHoveredCat(null);
        if (mobileOpen) setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, hoveredCat]);

  useEffect(() => {
    setMobileOpen(false);
    setHoveredCat(null);
  }, [location.pathname, location.search]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimer.current !== null) window.clearTimeout(hoverCloseTimer.current);
    };
  }, []);

  const applyTheme = (nextDark: boolean) => {
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      localStorage.setItem('razwebtools-theme', nextDark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors.
    }
  };

  /** Circular wave theme transition radiating from the toggle button (explicit user request). */
  const handleToggleTheme = (e: React.MouseEvent<HTMLButtonElement>) => {
    const nextDark = !isDark;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startVT = (
      document as Document & {
        startViewTransition?: (cb: () => void) => { ready: Promise<void> };
      }
    ).startViewTransition;

    if (!startVT || prefersReduced) {
      applyTheme(nextDark);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = startVT.call(document, () => {
      flushSync(() => applyTheme(nextDark));
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${maxRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 520,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {
        // Fallback already applied inside transition callback.
      });
  };

  const openMenu = (cat: ToolCategory) => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
    setHoveredCat(cat);
  };

  const scheduleCloseMenu = () => {
    if (hoverCloseTimer.current !== null) window.clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = window.setTimeout(() => setHoveredCat(null), 130);
  };

  const isNavActive = (to: string) => {
    const current = `${location.pathname}${location.search}`;
    if (to.includes('?')) return current === to;
    if (to === '/tools') return location.pathname.startsWith('/tools') && !location.search.includes('category=');
    return location.pathname === to;
  };

  return (
    <>
      <header className="sticky top-0 z-[var(--z-header)] w-full bg-background/92 backdrop-blur-md border-b border-border-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 font-display text-lg sm:text-[19px] font-bold tracking-tight text-foreground hover:opacity-85 transition-opacity shrink-0"
          >
            <span
              className="relative w-3.5 h-3.5 rounded-[4px] bg-primary inline-flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-primary-foreground" />
            </span>
            <span>RazWebTools</span>
          </Link>

          {/* Desktop nav with hover category tool lists */}
          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.to);
              const cat = item.cat;
              const isOpen = cat !== null && hoveredCat === cat;
              const menuTools = cat ? toolsByCat[cat] : [];
              const alignRight = cat === 'pdf' || cat === 'utilities';

              if (!cat) {
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onMouseEnter={() => setHoveredCat(null)}
                    className={`relative px-3 py-2 text-sm font-medium rounded-md transition-colors duration-[var(--duration-fast)] ${
                      active
                        ? 'text-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground hover:bg-surface-subtle'
                    }`}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full bg-primary"
                      />
                    )}
                  </NavLink>
                );
              }

              return (
                <div
                  key={item.to}
                  className="relative"
                  onMouseEnter={() => openMenu(cat)}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <NavLink
                    to={item.to}
                    onFocus={() => openMenu(cat)}
                    aria-expanded={isOpen}
                    aria-haspopup="menu"
                    className={`relative inline-flex items-center gap-1 px-3 py-2 text-sm font-medium rounded-md transition-colors duration-[var(--duration-fast)] ${
                      active || isOpen
                        ? 'text-foreground font-semibold bg-surface-subtle/70'
                        : 'text-muted-foreground hover:text-foreground hover:bg-surface-subtle'
                    }`}
                  >
                    <span>{item.label}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-muted-foreground transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-foreground' : ''
                      }`}
                    />
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full bg-primary"
                      />
                    )}
                  </NavLink>

                  {isOpen && (
                    <div
                      role="menu"
                      aria-label={`${item.label} tools`}
                      className={`absolute top-full pt-2 z-[var(--z-popover)] ${
                        menuTools.length > 14 ? 'w-[540px]' : 'w-[440px]'
                      } max-w-[calc(100vw-2rem)] ${alignRight ? 'right-0' : 'left-0'}`}
                    >
                      <div
                        className="rounded-lg border border-border-control/45 bg-surface-elevated shadow-[var(--shadow-floating)] overflow-hidden animate-rb-popover-in"
                        style={{ transformOrigin: alignRight ? 'top right' : 'top left' }}
                      >
                        <div className="p-2 grid grid-cols-2 gap-0.5 max-h-[420px] overflow-y-auto">
                          {menuTools.map((tool) => (
                            <Link
                              key={tool.slug}
                              role="menuitem"
                              to={`/tools/${tool.slug}`}
                              onClick={() => setHoveredCat(null)}
                              className="px-3 py-2 rounded-md text-xs font-medium text-foreground leading-snug hover:bg-primary-soft hover:text-primary-ink transition-colors"
                            >
                              {tool.name}
                            </Link>
                          ))}
                        </div>
                        <div className="px-3 py-2 border-t border-border-subtle bg-surface-subtle/55 flex items-center justify-between">
                          <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                            {menuTools.length} {item.label.toLowerCase()} {menuTools.length === 1 ? 'tool' : 'tools'}
                          </span>
                          <Link
                            to={item.to}
                            onClick={() => setHoveredCat(null)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary-ink hover:underline underline-offset-2"
                          >
                            View all
                            <ArrowRight className="w-3 h-3" />
                          </Link>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {!isToolsDirectory && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search tools"
                className="inline-flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] lg:min-h-[38px] lg:min-w-0 px-2.5 sm:px-3 text-xs font-medium text-muted-foreground bg-card border border-border-control rounded-md hover:border-border-strong hover:text-foreground transition-colors duration-[var(--duration-fast)]"
              >
                <Search className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
                <span className="hidden sm:inline">Search</span>
                <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] font-mono bg-surface-subtle text-muted-foreground rounded-[4px] border border-border-subtle leading-none">
                  ⌘K
                </kbd>
              </button>
            )}

            <ActionTooltip label={isDark ? 'Light theme' : 'Dark theme'}>
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                className="w-11 h-11 lg:w-[38px] lg:h-[38px] inline-flex items-center justify-center rounded-md bg-card border border-border-control text-muted-foreground hover:text-foreground hover:border-border-strong transition-colors duration-[var(--duration-fast)] active:scale-[0.96]"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </ActionTooltip>

            <button
              type="button"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-sheet"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="lg:hidden w-11 h-11 inline-flex items-center justify-center rounded-md border border-border-control bg-card text-foreground hover:border-border-strong transition-colors active:scale-[0.96]"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Clean single-column mobile & tablet drawer with balanced counts */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 top-16 z-[var(--z-drawer)] backdrop-blur-[3px] animate-rb-fade-in"
          style={{ backgroundColor: 'var(--scrim)' }}
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        >
          <nav
            id="mobile-nav-sheet"
            aria-label="Mobile navigation"
            onClick={(e) => e.stopPropagation()}
            className="bg-surface-elevated border-b border-border shadow-[var(--shadow-floating)] px-3 py-2 max-h-[calc(100dvh-4rem)] overflow-y-auto animate-rb-sheet-in"
          >
            <div className="divide-y divide-border-subtle">
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(item.to);
                const Icon = item.icon;
                const count = item.cat ? toolsByCat[item.cat].length : MEDIA_TOOLS.length;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`flex items-center justify-between gap-3 min-h-[48px] px-3 text-sm rounded-md transition-colors ${
                      active
                        ? 'bg-primary-soft text-primary-ink font-semibold'
                        : 'text-foreground hover:bg-surface-subtle'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0 text-muted-foreground" />
                      <span>{item.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      {item.cat && (
                        <span
                          aria-hidden="true"
                          className={`w-1.5 h-1.5 rounded-full ${CATEGORY_DOTS[item.cat]}`}
                        />
                      )}
                      <Badge variant="secondary" className="min-w-[28px] justify-center">
                        {count}
                      </Badge>
                    </span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      )}

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
};

export default Navbar;
