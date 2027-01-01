import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search, SearchX, X } from 'lucide-react';
import {
  MEDIA_TOOLS,
  getCategoryLabel,
  matchesToolQuery,
  type MediaToolItem,
  type ToolCategory,
} from '@/data/toolsCatalog';
import { captureEvent } from '@/lib/posthog';
import { AppDialog } from '@/components/ui/dialog';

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

const CATEGORY_DOTS: Record<ToolCategory, string> = {
  audio: 'bg-cat-audio',
  video: 'bg-cat-video',
  image: 'bg-cat-image',
  pdf: 'bg-cat-pdf',
  utilities: 'bg-cat-utilities',
};

const SearchModal = ({ open, onClose }: SearchModalProps) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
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
    if (!open) {
      setQuery('');
      return;
    }
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 16);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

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
    <AppDialog
      open={open}
      onClose={onClose}
      ariaLabel="Search RazWebTools utilities"
      placement="top"
      maxWidthClassName="max-w-xl"
      instant
    >
      <div className="flex items-center gap-2.5 px-3.5 sm:px-4 py-2 border-b border-border-subtle shrink-0">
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
          placeholder="Search tools, tasks, or formats (MP3, PDF, GIF)..."
          className="flex-1 min-w-0 min-h-[44px] bg-transparent text-base md:text-sm outline-none placeholder:text-muted-foreground"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search query"
            className="text-xs font-mono px-2.5 min-h-[36px] rounded-md hover:bg-surface-subtle text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            Clear
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close search"
          className="w-10 h-10 inline-flex items-center justify-center rounded-md hover:bg-surface-subtle text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label="Tool search results"
        className="overflow-y-auto divide-y divide-border-subtle"
      >
        {results.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-2">
            <SearchX className="w-6 h-6 text-muted-foreground mx-auto" />
            <p className="text-sm font-semibold text-foreground">No tools match &ldquo;{query}&rdquo;</p>
            <p className="text-xs text-muted-foreground">Try &ldquo;compress&rdquo;, &ldquo;audio&rdquo;, &ldquo;pdf&rdquo;, or &ldquo;webp&rdquo;</p>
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
                className={`relative w-full text-left px-4 py-3 transition-colors duration-[var(--duration-instant)] flex items-center justify-between gap-3 ${
                  isSelected ? 'bg-primary-soft/75 text-foreground' : 'hover:bg-surface-subtle'
                }`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-0 bottom-0 w-[2.5px] bg-primary"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${CATEGORY_DOTS[item.tool.category]}`}
                    />
                    <p className="text-sm font-semibold truncate">{item.title}</p>
                    <span className="text-[11px] font-mono text-muted-foreground shrink-0 hidden sm:inline">
                      {item.badge}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate pl-3.5">{item.subtitle}</p>
                </div>
                <ArrowRight
                  className={`w-4 h-4 shrink-0 transition-transform duration-[var(--duration-fast)] ${
                    isSelected ? 'text-primary-ink translate-x-0.5' : 'text-muted-foreground/60'
                  }`}
                />
              </button>
            );
          })
        )}
      </div>

      <div className="px-4 py-2 border-t border-border-subtle bg-surface-subtle/60 flex items-center justify-between text-[11px] font-mono text-muted-foreground shrink-0 tabular-nums">
        <span>
          {results.length} {results.length === 1 ? 'result' : 'results'}
          {!query.trim() ? ' (popular)' : ''}
        </span>
        <span className="hidden sm:inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded-[3px] bg-card border border-border-subtle text-[10px] leading-none">↑↓</kbd>
            Navigate
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded-[3px] bg-card border border-border-subtle text-[10px] leading-none">↵</kbd>
            Open
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded-[3px] bg-card border border-border-subtle text-[10px] leading-none">Esc</kbd>
            Close
          </span>
        </span>
      </div>
    </AppDialog>
  );
};

export default SearchModal;
