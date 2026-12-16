import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import SearchModal from './SearchModal';

const NAV_ITEMS = [
  { to: '/tools', label: 'Tools' },
  { to: '/tools?category=audio', label: 'Audio' },
  { to: '/tools?category=video', label: 'Video' },
  { to: '/tools?category=image-pdf', label: 'Image & PDF' },
  { to: '/youtube', label: 'YouTube' },
  { to: '/instagram', label: 'Instagram' },
  { to: '/extension', label: 'Extension' },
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
      <header className="sticky top-0 z-40 w-full bg-background/90 backdrop-blur-md border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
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
              className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-muted-foreground bg-card border border-border rounded-md hover:border-foreground/40 hover:text-foreground transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] font-mono bg-secondary rounded border border-border">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-md bg-card border border-border text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <Link
              to="/tools"
              className="hidden sm:inline-flex items-center px-3.5 py-1.5 text-xs font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20 hover:brightness-95 transition-all"
            >
              Explore tools
            </Link>

            <button
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-md border border-border bg-card text-foreground"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-border bg-card px-4 py-4 space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`block px-3 py-2 text-sm rounded-md ${
                    active
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <div className="pt-2">
              <Link
                to="/tools"
                className="block text-center px-3 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20"
              >
                Explore all tools
              </Link>
            </div>
          </div>
        )}
      </header>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
};

export default Navbar;
