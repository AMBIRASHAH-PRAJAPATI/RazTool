import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { captureEvent } from '@/lib/posthog';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

interface DropzoneProps {
  accept: string;
  title: string;
  formatsLabel: string;
  maxSizeLabel?: string;
  kind: 'audio' | 'video' | 'image' | 'pdf';
  disabled?: boolean;
  onFileSelected: (file: File) => void;
  /** When supplied, permits picking or dropping multiple files at once. */
  onFilesSelected?: (files: File[]) => void;
}

export const MediaDropzone: React.FC<DropzoneProps> = ({
  accept,
  title,
  formatsLabel,
  maxSizeLabel = 'Recommended max: 250 MB',
  kind,
  disabled = false,
  onFileSelected,
  onFilesSelected,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (disabled) return;
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length > 0) {
      captureEvent('tool_file_selected', { method: 'drop', file_kind: kind, file_count: dropped.length });
    }
    if (dropped.length > 1 && onFilesSelected) {
      onFilesSelected(dropped);
      return;
    }
    if (dropped[0]) onFileSelected(dropped[0]);
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label={`${title}. Press Enter or Space to choose a file, or drag and drop (${formatsLabel}).`}
      onClick={openPicker}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPicker();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
      className={`flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-7 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
        disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
      } ${
        dragActive
          ? 'border-foreground bg-accent/60'
          : 'border-border bg-background hover:border-foreground/50 hover:bg-secondary/40'
      }`}
    >
      <div className="w-11 h-11 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center mb-3">
        {kind === 'audio' ? (
          <FileAudio className="w-5 h-5" />
        ) : kind === 'image' ? (
          <FileImage className="w-5 h-5" />
        ) : kind === 'pdf' ? (
          <FileText className="w-5 h-5" />
        ) : (
          <FileVideo className="w-5 h-5" />
        )}
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground mt-1">
        Drag &amp; drop or <span className="underline font-medium text-foreground">choose file</span> · {formatsLabel}
      </p>
      <p className="text-[11px] font-mono text-muted-foreground mt-2">
        {maxSizeLabel} · Processed locally on your device
      </p>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={Boolean(onFilesSelected)}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          if (picked.length > 0) {
            captureEvent('tool_file_selected', { method: 'picker', file_kind: kind, file_count: picked.length });
          }
          if (picked.length > 1 && onFilesSelected) {
            onFilesSelected(picked);
          } else if (picked[0]) {
            onFileSelected(picked[0]);
          }
          e.target.value = '';
        }}
        className="sr-only"
      />
    </div>
  );
};

interface ProcessingBarProps {
  status: string;
  progress: number | null;
  onCancel?: () => void;
}

export const ProcessingStatusBar: React.FC<ProcessingBarProps> = ({ status, progress, onCancel }) => {
  const isDeterminate = typeof progress === 'number' && progress > 0;
  return (
    <div className="p-4 rounded-lg border border-border bg-secondary/50 space-y-3" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground min-w-0">
          <Upload className="w-4 h-4 shrink-0 animate-pulse text-lime-700 dark:text-lime-400" />
          <span className="truncate">{status}</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono text-muted-foreground">
            {isDeterminate ? `${progress}%` : 'Working...'}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-md border border-destructive/30 text-xs font-semibold text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              Cancel
            </button>
          )}
        </div>
      </div>
      <div className="w-full h-2 rounded-full bg-border overflow-hidden">
        {isDeterminate ? (
          <div className="h-full bg-primary transition-all duration-150" style={{ width: `${progress}%` }} />
        ) : (
          <div className="h-full w-1/3 bg-primary animate-pulse" />
        )}
      </div>
    </div>
  );
};

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export const ToolErrorBanner: React.FC<ErrorBannerProps> = ({
  message,
  onRetry,
  retryLabel = 'Try again',
}) => (
  <div
    className="p-4 rounded-lg border border-destructive/40 bg-destructive/10 flex flex-wrap items-center justify-between gap-3"
    role="alert"
  >
    <div className="flex items-start gap-2 text-sm text-destructive font-medium min-w-0 flex-1">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      <span className="break-words min-w-0">{message}</span>
    </div>
    {onRetry && (
      <Button type="button" size="sm" variant="outline" onClick={onRetry} className="min-h-[44px] shrink-0">
        <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
        {retryLabel}
      </Button>
    )}
  </div>
);

export const StaleResultNotice: React.FC<{ message?: string }> = ({
  message = 'Settings changed. Process again to generate an updated file.',
}) => (
  <div
    className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 flex items-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200"
    role="status"
    aria-live="polite"
  >
    <AlertTriangle className="w-4 h-4 shrink-0" />
    <span>{message}</span>
  </div>
);

export interface EstimateItem {
  label: string;
  value: string;
}

export const EstimatePanel: React.FC<{
  title?: string;
  items: EstimateItem[];
}> = ({ title = 'Estimated output', items }) => (
  <div className="p-3 rounded-md border border-border bg-secondary/40 space-y-2 text-xs font-mono">
    <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">
      {title}
    </span>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <span className="text-[11px] text-muted-foreground block truncate">{item.label}</span>
          <span className="font-semibold text-foreground block truncate" title={item.value}>
            {item.value}
          </span>
        </div>
      ))}
    </div>
  </div>
);

export const WarningBanner: React.FC<{
  message: React.ReactNode;
  className?: string;
}> = ({ message, className = '' }) => (
  <div
    className={`p-3 rounded-md border border-amber-500/40 bg-amber-500/10 flex items-start gap-2 text-xs font-medium text-amber-900 dark:text-amber-200 ${className}`}
    role="status"
    aria-live="polite"
  >
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
    <div className="min-w-0 flex-1">{message}</div>
  </div>
);

interface ResultHeaderProps {
  formatLabel: string;
  sizeBytes: number;
  durationLabel?: string;
  onReset: () => void;
  resetLabel?: string;
}

export const ToolResultHeader: React.FC<ResultHeaderProps> = ({
  formatLabel,
  sizeBytes,
  durationLabel,
  onReset,
  resetLabel = 'Process another file',
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground min-w-0">
      <CheckCircle2 className="w-4 h-4 shrink-0 text-lime-700 dark:text-lime-400" />
      <span>Ready to export</span>
      <span className="font-mono text-xs px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15">
        {formatLabel} · {formatBytes(sizeBytes)}
        {durationLabel ? ` · ${durationLabel}` : ''}
      </span>
    </div>
    <Button type="button" size="sm" variant="outline" onClick={onReset} className="min-h-[44px] shrink-0">
      <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
      {resetLabel}
    </Button>
  </div>
);

interface FileCardHeaderProps {
  fileName: string;
  metaText: string;
  onReset: () => void;
  /** Optional reset-settings handler that keeps the loaded file intact. */
  onResetSettings?: () => void;
  /** Optional safe replacement handler: opens file picker without wiping workspace first. */
  accept?: string;
  onFileSelected?: (file: File) => void;
}

export const ImageFileHeader: React.FC<FileCardHeaderProps> = ({
  fileName,
  metaText,
  onReset,
  onResetSettings,
  accept,
  onFileSelected,
}) => {
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div
      className={
        onResetSettings
          ? 'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-border'
          : 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pb-3 border-b border-border'
      }
    >
      <div className="min-w-0">
        <p className="text-sm font-mono font-semibold text-foreground line-clamp-2 break-all ph-mask" title={fileName}>
          {fileName}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">{metaText}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {onResetSettings && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onResetSettings}
            className="min-h-[44px] text-muted-foreground hover:text-foreground"
          >
            Reset settings
          </Button>
        )}
        {onFileSelected && accept ? (
          <div>
            <input
              ref={replaceInputRef}
              type="file"
              accept={accept}
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  captureEvent('tool_file_selected', { method: 'replace', file_count: 1 });
                  onFileSelected(file);
                }
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => replaceInputRef.current?.click()}
              className="min-h-[44px]"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={onReset} className="min-h-[44px]">
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Change file
          </Button>
        )}
      </div>
    </div>
  );
};

interface PrecisionControlsMenuProps {
  label: string;
  title?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

/**
 * Compact top-right icon button that opens a floating precision adjustment popover
 * for tools where primary positioning/sizing already works interactively on preview.
 */
export const PrecisionControlsMenu: React.FC<PrecisionControlsMenuProps> = ({
  label,
  title,
  disabled = false,
  children,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <ActionTooltip label={label}>
        <Button
          type="button"
          size="icon"
          variant={open ? 'secondary' : 'outline'}
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          className="min-h-[44px] min-w-[44px]"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </Button>
      </ActionTooltip>

      {open && !disabled && (
        <div
          role="dialog"
          aria-label={title || label}
          className="absolute right-0 top-full mt-2 z-40 w-[280px] sm:w-[320px] rounded-lg border border-border bg-card shadow-xl p-3.5 space-y-3 text-left"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/70">
            <span className="text-xs font-mono font-semibold text-foreground">
              {title || label}
            </span>
            <ActionTooltip label="Close">
              <button
                type="button"
                aria-label="Close precision menu"
                onClick={() => setOpen(false)}
                className="min-h-[44px] min-w-[44px] -my-2 -mr-2 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </ActionTooltip>
          </div>
          <div className="space-y-3">{children}</div>
        </div>
      )}
    </div>
  );
};

interface ResultMediaCompareProps {
  kind: 'audio' | 'video';
  processedUrl: string;
  originalUrl?: string;
  processedMetaText?: string;
  originalMetaText?: string;
}

/**
 * Shared Processed vs Original A/B playback switcher for audio and video tool results.
 * Preserves playback position and active play state when toggling between sources.
 */
export const ResultMediaCompare: React.FC<ResultMediaCompareProps> = ({
  kind,
  processedUrl,
  originalUrl,
  processedMetaText,
  originalMetaText,
}) => {
  const [source, setSource] = useState<'processed' | 'original'>('processed');
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const pendingRestoreRef = useRef<{ time: number; playing: boolean } | null>(null);

  useEffect(() => {
    setSource('processed');
    pendingRestoreRef.current = null;
  }, [processedUrl]);

  const activeSource = originalUrl && source === 'original' ? 'original' : 'processed';
  const activeUrl = activeSource === 'original' && originalUrl ? originalUrl : processedUrl;
  const activeMeta = activeSource === 'original' ? originalMetaText : processedMetaText;

  const handleSwitch = (next: 'processed' | 'original') => {
    if (next === activeSource) return;
    const el = mediaRef.current;
    if (el) {
      pendingRestoreRef.current = {
        time: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        playing: !el.paused,
      };
    }
    setSource(next);
  };

  const handleLoadedMetadata = () => {
    const pending = pendingRestoreRef.current;
    const el = mediaRef.current;
    if (!pending || !el) return;
    pendingRestoreRef.current = null;
    const maxTime =
      Number.isFinite(el.duration) && el.duration > 0
        ? Math.max(0, el.duration - 0.05)
        : pending.time;
    try {
      el.currentTime = Math.min(pending.time, maxTime);
    } catch {
      // Ignore seek restrictions on streams that block immediate seek.
    }
    if (pending.playing) {
      el.play().catch(() => {});
    }
  };

  return (
    <div className="space-y-3">
      {originalUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
            <span>
              Playing:{' '}
              <strong className="text-foreground">
                {activeSource === 'processed' ? 'Processed' : 'Original'}
              </strong>
              {activeMeta ? ` · ${activeMeta}` : ''}
            </span>
            <HelpTooltip
              label="About A/B compare"
              text="Switch between Processed and Original to compare output quality while keeping your current playback timestamp."
            />
          </span>
          <div className="inline-flex rounded-md border border-border bg-background p-1 gap-1">
            {([
              { id: 'processed', label: 'Processed' },
              { id: 'original', label: 'Original' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={activeSource === opt.id}
                onClick={() => handleSwitch(opt.id)}
                className={`min-h-[44px] px-3 text-xs font-mono rounded-sm transition-colors ${
                  activeSource === opt.id
                    ? 'bg-primary text-primary-foreground font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {kind === 'audio' ? (
        <audio
          ref={mediaRef as React.RefObject<HTMLAudioElement>}
          controls
          src={activeUrl}
          onLoadedMetadata={handleLoadedMetadata}
          className="w-full"
        />
      ) : (
        <div className="flex justify-center bg-black rounded-md overflow-hidden">
          <video
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            controls
            playsInline
            src={activeUrl}
            onLoadedMetadata={handleLoadedMetadata}
            className="w-auto max-w-full max-h-[340px]"
          />
        </div>
      )}
    </div>
  );
};
