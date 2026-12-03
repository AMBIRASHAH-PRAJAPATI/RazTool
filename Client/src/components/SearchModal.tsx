import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { MEDIA_TOOLS, YOUTUBE_TOOL_CARDS } from '@/data/toolsCatalog';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

interface SearchEntry {
  title: string;
  subtitle: string;
  badge: string;
  to: string;
}

const SearchModal = ({ open, onClose }: SearchModalProps) => {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  const allEntries = useMemo<SearchEntry[]>(() => {
    const media: SearchEntry[] = MEDIA_TOOLS.map((t) => ({
      title: t.name,
      subtitle: t.description,
      badge: t.status === 'available' ? 'Browser · Live' : t.phaseLabel,
      to: `/tools/${t.slug}`,
    }));
    const yt: SearchEntry[] = YOUTUBE_TOOL_CARDS.map((c) => ({
      title: c.title,
      subtitle: c.description,
      badge: `YouTube · ${c.badge}`,
      to: `/youtube?tool=${c.id}`,
    }));
    const extra: SearchEntry[] = [
      {
        title: 'Instagram Reels & Posts Downloader',
        subtitle: 'Preview and save public Instagram reels, videos, and photos.',
        badge: 'Instagram',
        to: '/instagram',
      },
      {
        title: 'Browser Extension',
        subtitle: 'Companion Manifest V3 extension for quick RazTool workflows.',
        badge: 'Extension',
        to: '/extension',
      },
    ];
    return [...media, ...yt, ...extra];
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries.slice(0, 8);
    return allEntries.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.badge.toLowerCase().includes(q)
    );
  }, [query, allEntries]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Search RazTool utilities"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-card text-card-foreground border border-foreground/20 rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools (e.g., MP3 cutter, mute video, YouTube, GIF)..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1 rounded hover:bg-muted text-muted-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
          {results.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No tools matched &ldquo;{query}&rdquo;. Try &ldquo;audio&rdquo;, &ldquo;video&rdquo;, or &ldquo;mp3&rdquo;.
            </div>
          ) : (
            results.map((item) => (
              <button
                key={`${item.to}-${item.title}`}
                type="button"
                onClick={() => {
                  navigate(item.to);
                  onClose();
                }}
                className="w-full text-left px-4 py-3 hover:bg-muted/70 transition-colors flex items-center justify-between gap-4 group"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold truncate">{item.title}</span>
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground shrink-0">
                      {item.badge}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">{item.subtitle}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default SearchModal;
