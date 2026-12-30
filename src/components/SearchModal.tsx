import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { MEDIA_TOOLS, getCategoryLabel, matchesToolQuery, type MediaToolItem } from '@/data/toolsCatalog';
import { captureEvent } from '@/lib/posthog';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

interface SearchEntry {
  id: string;
  tool: MediaToolItem;
  title: string;
  subtitle: string;
  badge: string;
  to: string;
}

const SearchModal = ({ open, onClose }: SearchModalProps) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const listboxId = useId();

  const allEntries = useMemo<SearchEntry[]>(() => {
    return MEDIA_TOOLS.map((t) => ({
      id: `media-${t.slug}`,
      tool: t,
      title: t.name,
      subtitle: t.description,
      badge: getCategoryLabel(t.category),
      to: `/tools/${t.slug}`,
    }));
  }, []);

  const results = useMemo(() => {
    if (!query.trim()) return allEntries.slice(0, 8);
    return allEntries.filter((item) => matchesToolQuery(item.tool, query));
  }, [query, allEntries]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusTimer);
      setQuery('');
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const openEntry = (entry: SearchEntry) => {
    captureEvent('search_result_selected', {
      selected_tool_slug: entry.tool.slug,
      selected_category: entry.tool.category,
      query_length: query.trim().length,
      result_count: results.length,
    });
    navigate(entry.to);
    onClose();
  };

  const activeEntry = results[activeIndex];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-12 sm:pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Search RazWebTools utilities"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-xl max-h-[82dvh] flex flex-col bg-card text-card-foreground border border-foreground/20 rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-border shrink-0">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeEntry ? `${listboxId}-${activeEntry.id}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (results.length > 0) setActiveIndex((prev) => (prev + 1) % results.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (results.length > 0) setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
              } else if (e.key === 'Enter' && activeEntry) {
                e.preventDefault();
                openEntry(activeEntry);
              }
            }}
            placeholder="Search tools (MP3, video, PDF, image)..."
            className="flex-1 min-w-0 min-h-[44px] bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="text-xs font-mono px-2 min-h-[36px] rounded hover:bg-muted text-muted-foreground shrink-0"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="w-11 h-11 inline-flex items-center justify-center rounded hover:bg-muted text-muted-foreground shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-1.5 border-b border-border/60 bg-secondary/40 flex items-center justify-between text-[11px] font-mono text-muted-foreground shrink-0">
          <span>
            {results.length} {results.length === 1 ? 'result' : 'results'}
          </span>
          <span className="hidden sm:inline">↑↓ Navigate · Enter Open · Esc Close</span>
        </div>

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label="Tool search results"
          className="overflow-y-auto divide-y divide-border/60"
        >
          {results.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No tools matched &ldquo;{query}&rdquo;. Try &ldquo;audio&rdquo;, &ldquo;video&rdquo;, or &ldquo;image&rdquo;.
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  id={`${listboxId}-${item.id}`}
                  data-option-index={idx}
                  role="option"
                  aria-selected={isSelected}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => openEntry(item)}
                  className={`w-full text-left px-4 py-3 transition-colors flex items-center justify-between gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                    isSelected ? 'bg-accent/70 text-foreground' : 'hover:bg-muted/70'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold line-clamp-2 leading-snug">{item.title}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground border border-border shrink-0">
                        {item.badge}
                      </span>
                      <span className="text-xs text-muted-foreground truncate min-w-0">{item.subtitle}</span>
                    </div>
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      isSelected ? 'text-foreground translate-x-0.5' : 'text-muted-foreground'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default SearchModal;
