import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  AudioLines,
  FileImage,
  FileText,
  Film,
  Instagram,
  Menu,
  Moon,
  Puzzle,
  Search,
  Sun,
  Wrench,
  X,
  Youtube,
} from 'lucide-react';
import SearchModal from './SearchModal';

const NAV_ITEMS = [
  { to: '/tools', label: 'Tools', icon: Wrench },
  { to: '/tools?category=audio', label: 'Audio', icon: AudioLines },
  { to: '/tools?category=video', label: 'Video', icon: Film },
  { to: '/tools?category=image', label: 'Image', icon: FileImage },
  { to: '/tools?category=pdf', label: 'PDF', icon: FileText },
  { to: '/youtube', label: 'YouTube', icon: Youtube },
  { to: '/instagram', label: 'Instagram', icon: Instagram },
  { to: '/extension', label: 'Extension', icon: Puzzle },
];

const Navbar = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const themeInitialized = useRef(false);
  const location = useLocation();

  useEffect(() => {
    if (!themeInitialized.current) {
      themeInitialized.current = true;
      const savedDark = localStorage.getItem('raztool-theme') === 'dark';
      if (savedDark) {
        setIsDark(true);
        document.documentElement.classList.add('dark');
      }
      return;
    }
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('raztool-theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape' && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  const isNavActive = (to: string) => {
    const current = `${location.pathname}${location.search}`;
    if (to.includes('?')) return current === to;
    if (to === '/tools') return location.pathname.startsWith('/tools') && !location.search.includes('category=');
    return location.pathname === to;
  };

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-background/95 backdrop-blur-md border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight text-foreground hover:opacity-85 transition-opacity shrink-0"
          >
            <span className="w-3 h-3 bg-primary border border-foreground/30 inline-block" aria-hidden="true" />
            <span>RazTool</span>
          </Link>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.to);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={`px-3 py-1.5 text-sm rounded-md transition-colors ${
                    active
                      ? 'bg-accent text-accent-foreground font-semibold border border-foreground/15'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                  }`}
                >
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search tools"
              className="inline-flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] lg:min-h-[38px] lg:min-w-0 px-2.5 text-xs text-muted-foreground bg-card border border-border rounded-md hover:border-foreground/40 hover:text-foreground transition-colors"
            >
              <Search className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] font-mono bg-secondary rounded border border-border">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="w-11 h-11 lg:w-9 lg:h-9 inline-flex items-center justify-center rounded-md bg-card border border-border text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-sheet"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="lg:hidden w-11 h-11 inline-flex items-center justify-center rounded-md border border-border bg-card text-foreground"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Overlay mobile navigation sheet (does not push page content down) */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 top-16 z-30 bg-black/45 backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        >
          <nav
            id="mobile-nav-sheet"
            aria-label="Mobile navigation"
            onClick={(e) => e.stopPropagation()}
            className="bg-card border-b border-border shadow-xl px-4 py-3 max-h-[calc(100dvh-4rem)] overflow-y-auto"
          >
            <div className="grid grid-cols-1 landscape:grid-cols-2 divide-y landscape:divide-y-0 landscape:gap-2 divide-border/60">
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(item.to);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`flex items-center gap-3 min-h-[48px] px-3 text-sm rounded-md transition-colors ${
                      active
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'text-foreground hover:bg-secondary'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 text-muted-foreground" />
                    <span>{item.label}</span>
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
