import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import {
  resolvePdfPageScope,
  type PdfPageScopeMode,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';

interface PdfPageNavigatorProps {
  page: number;
  pageCount: number;
  loading?: boolean;
  onChangePage: (nextPage: number) => void;
}

/** Compact Prev / Next page switcher shared across multi-page PDF tool previews. */
export function PdfPageNavigator({
  page,
  pageCount,
  loading = false,
  onChangePage,
}: PdfPageNavigatorProps) {
  if (pageCount <= 1) {
    return (
      <span className="text-xs font-mono text-muted-foreground">
        Page 1 of 1
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={loading || page <= 1}
        onClick={() => onChangePage(Math.max(1, page - 1))}
        aria-label="Previous PDF page"
        className="h-9 w-9 p-0"
      >
        <ChevronLeft className="w-4 h-4" />
      </Button>
      <span className="text-xs font-mono text-foreground min-w-[82px] text-center">
        Page {page} / {pageCount}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={loading || page >= pageCount}
        onClick={() => onChangePage(Math.min(pageCount, page + 1))}
        aria-label="Next PDF page"
        className="h-9 w-9 p-0"
      >
        <ChevronRight className="w-4 h-4" />
      </Button>
    </div>
  );
}

interface PdfPageScopeSelectorProps {
  pageCount: number;
  scope: PdfPageScopeState;
  onChange: (next: PdfPageScopeState) => void;
  onClearError?: () => void;
}

/** Shared 3-mode page target selector: All, Custom (individual page toggles), and Page Range (`1-4, 6`). */
export function PdfPageScopeSelector({
  pageCount,
  scope,
  onChange,
  onClearError,
}: PdfPageScopeSelectorProps) {
  const togglePage = (p: number) => {
    const exists = scope.selectedPages.includes(p);
    const nextPages = exists
      ? scope.selectedPages.filter((x) => x !== p)
      : [...scope.selectedPages, p].sort((a, b) => a - b);
    onChange({ ...scope, selectedPages: nextPages });
    onClearError?.();
  };

  const switchMode = (nextMode: PdfPageScopeMode) => {
    if (nextMode === scope.mode) return;
    onChange({
      mode: nextMode,
      selectedPages: nextMode === 'selected' ? [] : scope.selectedPages,
      customText: `1-${pageCount}`,
    });
    onClearError?.();
  };

  const resolved = resolvePdfPageScope(scope, pageCount);

  return (
    <div className="space-y-2.5 pt-2 border-t border-border/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-mono text-muted-foreground">Target pages</span>
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold border ${
            resolved.error
              ? 'bg-destructive/15 text-destructive border-destructive/40'
              : 'bg-primary text-primary-foreground border-foreground/20'
          }`}
        >
          {resolved.error
            ? `${resolved.pages.length} of ${pageCount} selected`
            : `${resolved.pages.length} of ${pageCount} pages selected`}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-card p-1">
        {([
          { id: 'all', label: `All (${pageCount})` },
          { id: 'selected', label: 'Custom' },
          { id: 'custom', label: 'Page range' },
        ] as { id: PdfPageScopeMode; label: string }[]).map((opt) => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={scope.mode === opt.id}
            onClick={() => switchMode(opt.id)}
            className={`min-h-[36px] px-2 text-xs font-mono rounded-sm transition-colors ${
              scope.mode === opt.id
                ? 'bg-accent text-accent-foreground font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {scope.mode === 'selected' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-muted-foreground">
              Click page numbers to include:
            </span>
            {scope.selectedPages.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onChange({ ...scope, selectedPages: [] });
                  onClearError?.();
                }}
                className="h-8 text-xs font-mono"
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded border border-border bg-card">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
              const active = scope.selectedPages.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => togglePage(p)}
                  className={`min-w-[36px] h-9 px-2 text-xs font-mono rounded border transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {scope.mode === 'custom' && (
        <div className="space-y-1.5">
          <span className="text-[11px] font-mono text-muted-foreground block">
            Enter page numbers or ranges (e.g. 1-3 or 1, 3, {pageCount}):
          </span>
          <input
            type="text"
            value={scope.customText}
            onChange={(e) => {
              onChange({ ...scope, customText: e.target.value });
              onClearError?.();
            }}
            placeholder={`e.g. 1-4 or 1, 3, ${pageCount}`}
            aria-invalid={Boolean(resolved.error)}
            className={`w-full h-10 px-3 text-xs font-mono bg-card border rounded-md ${
              resolved.error ? 'border-destructive focus-visible:outline-destructive' : 'border-border'
            }`}
          />
        </div>
      )}

      {resolved.error && (
        <p role="alert" className="text-xs font-mono font-medium text-destructive bg-destructive/10 border border-destructive/30 rounded px-2.5 py-1.5">
          {resolved.error}
        </p>
      )}
    </div>
  );
}

interface PdfOutputPreviewProps {
  blob: Blob;
  label?: string;
}

/** Renders an inspectable page-by-page preview of an exported PDF Blob inside the result card. */
export function PdfOutputPreview({ blob, label = 'Output preview' }: PdfOutputPreviewProps) {
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [pageDims, setPageDims] = useState({ w: 0, h: 0 });
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const preview = useObjectUrl();

  useEffect(() => {
    setPage(1);
  }, [blob]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPreviewError(false);

    const file = new File([blob], 'output.pdf', { type: 'application/pdf' });
    renderSinglePdfPagePreview(file, page, 560)
      .then((info) => {
        if (cancelled) {
          if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
          return;
        }
        setPageCount(info.pageCount);
        setPageDims({ w: info.widthPt, h: info.heightPt });
        if (info.thumbUrl) preview.setUrl(info.thumbUrl);
        else preview.clear();
      })
      .catch(() => {
        if (!cancelled) setPreviewError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [blob, page]);

  if (previewError) return null;

  return (
    <div className="space-y-2 rounded-md border border-border bg-secondary/35 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
          <span>{label}</span>
          {pageDims.w > 0 && (
            <span>
              · {pageDims.w}×{pageDims.h} pt
            </span>
          )}
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-foreground" />}
        </div>
        {pageCount > 0 && (
          <PdfPageNavigator
            page={page}
            pageCount={pageCount}
            loading={loading}
            onChangePage={setPage}
          />
        )}
      </div>

      {preview.url ? (
        <div className="flex justify-center">
          <img
            src={preview.url}
            alt={`Exported PDF page ${page}`}
            className="max-h-[320px] max-w-full w-auto rounded border border-border bg-white shadow-sm block"
          />
        </div>
      ) : (
        <div className="h-36 flex items-center justify-center text-xs font-mono text-muted-foreground">
          Rendering exported preview...
        </div>
      )}
    </div>
  );
}
