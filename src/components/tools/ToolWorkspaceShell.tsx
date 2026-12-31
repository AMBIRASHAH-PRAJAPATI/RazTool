import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  Cpu,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  RotateCcw,
  SlidersHorizontal,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { captureEvent } from '@/lib/posthog';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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

const KIND_ICON_CLS: Record<DropzoneProps['kind'], string> = {
  audio: 'text-cat-audio',
  video: 'text-cat-video',
  image: 'text-cat-image',
  pdf: 'text-cat-pdf',
};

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

  const KindIcon =
    kind === 'audio' ? FileAudio : kind === 'image' ? FileImage : kind === 'pdf' ? FileText : FileVideo;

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
      className={`group flex flex-col items-center justify-center rounded-lg border-[1.5px] p-8 sm:p-10 text-center transition-[background-color,border-color,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
        disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
      } ${
        dragActive
          ? 'border-solid border-primary bg-primary-soft/65 shadow-[inset_0_0_0_1px_var(--primary)]'
          : 'border-dashed border-border bg-surface-subtle/55 hover:border-border-strong hover:bg-surface-subtle'
      }`}
    >
      <div
        className={`w-12 h-12 rounded-lg bg-card border border-border-subtle shadow-[var(--shadow-bench)] flex items-center justify-center mb-3.5 transition-transform duration-[var(--duration-base)] ease-[var(--ease-spring)] ${
          dragActive ? '-translate-y-1 scale-105 border-primary/40' : 'group-hover:-translate-y-0.5'
        } ${KIND_ICON_CLS[kind]}`}
      >
        <KindIcon className="w-5 h-5" />
      </div>
      <p className="text-sm sm:text-[15px] font-semibold text-foreground">{title}</p>
      <p className="text-xs sm:text-sm text-muted-foreground mt-1.5">
        {dragActive ? (
          <span className="font-semibold text-primary-ink">Release to open locally</span>
        ) : (
          <>
            Drop here or <span className="font-semibold text-primary-ink underline underline-offset-2">choose file</span> · {formatsLabel}
          </>
        )}
      </p>
      <p className="text-[11px] font-mono text-muted-foreground mt-3 tabular-nums">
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
  const isEngineStage = /download|loading.*engine|ffmpeg|mediapipe|tesseract|initializ/i.test(status);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isEngineStage]);

  return (
    <div
      className="py-3.5 border-y border-border-subtle space-y-2.5 animate-rb-fade-in"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm font-medium text-foreground min-w-0">
          {isEngineStage ? (
            <Cpu className="w-4 h-4 shrink-0 text-info-ink" />
          ) : (
            <Spinner size="sm" className="text-primary-ink" />
          )}
          <span className="truncate">{status}</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono text-muted-foreground tabular-nums">
            {isDeterminate ? `${progress}%` : formatElapsed(elapsedSec)}
          </span>
          {onCancel && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onCancel}
              className="text-destructive-ink hover:bg-destructive-soft hover:text-destructive-ink min-h-[44px] sm:min-h-[36px]"
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              Cancel
            </Button>
          )}
        </div>
      </div>

      <div className="relative w-full h-1.5 rounded-full bg-surface-sunken overflow-hidden">
        {isDeterminate ? (
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-150 ease-[var(--ease-out)]"
            style={{ width: `${Math.min(100, Math.max(2, progress))}%` }}
          />
        ) : (
          <div className="rb-indeterminate-bar" />
        )}
      </div>

      {isEngineStage && (
        <p className="text-[11px] font-mono text-muted-foreground">
          First run caches the local engine in your browser. Your files stay on this device.
        </p>
      )}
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
}) => {
  const [showDetail, setShowDetail] = useState(false);
  const parenMatch = message.match(/^(.{20,}?)\s*\(([^()]{25,})\)\.?$/);
  const summary = parenMatch ? `${parenMatch[1].trim()}.` : message;
  const detail = parenMatch ? parenMatch[2].trim() : null;

  return (
    <div
      className="border-l-2 border-destructive bg-destructive-soft/55 px-4 py-3 flex flex-wrap items-center justify-between gap-3 animate-rb-shake"
      role="alert"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-2 text-sm text-destructive-ink font-medium min-w-0">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{summary}</span>
        </div>
        {detail && (
          <div className="pl-6">
            <button
              type="button"
              onClick={() => setShowDetail((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-mono text-destructive-ink/80 hover:text-destructive-ink underline underline-offset-2"
            >
              <span>{showDetail ? 'Hide details' : 'Technical details'}</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-150 ${showDetail ? 'rotate-180' : ''}`}
              />
            </button>
            {showDetail && (
              <p className="mt-1.5 text-xs font-mono text-destructive-ink/90 break-words leading-relaxed">
                {detail}
              </p>
            )}
          </div>
        )}
      </div>
      {onRetry && (
        <Button type="button" size="sm" variant="outline" onClick={onRetry} className="min-h-[44px] sm:min-h-[36px] shrink-0">
          <RotateCcw className="w-3.5 h-3.5" />
          {retryLabel}
        </Button>
      )}
    </div>
  );
};

export const StaleResultNotice: React.FC<{ message?: string }> = ({
  message = 'Settings changed. Process again to generate an updated file.',
}) => (
  <div
    className="flex items-start gap-2 text-xs font-medium text-warning-ink py-1 animate-rb-fade-in"
    role="status"
    aria-live="polite"
  >
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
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
  <div className="py-3 border-y border-border-subtle space-y-2 text-xs font-mono tabular-nums">
    <span className="text-[11px] uppercase tracking-[0.06em] text-muted-foreground block">
      {title}
    </span>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
    className={`border-l-2 border-warning bg-warning-soft/50 px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium text-warning-ink ${className}`}
    role="status"
    aria-live="polite"
  >
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
    <div className="min-w-0 flex-1 leading-relaxed">{message}</div>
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
  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle animate-rb-fade-in">
    <div className="flex flex-wrap items-center gap-2.5 text-sm font-semibold text-foreground min-w-0">
      <svg
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        className="w-4.5 h-4.5 shrink-0 text-success-ink"
      >
        <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.3" />
        <path
          d="M6.2 10.2l2.6 2.6 5-5.4"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="rb-check-path"
        />
      </svg>
      <span>Ready to export</span>
      <span className="font-mono text-[11px] px-2 py-0.5 rounded-[5px] bg-success-soft text-success-ink tabular-nums">
        {formatLabel} · {formatBytes(sizeBytes)}
        {durationLabel ? ` · ${durationLabel}` : ''}
      </span>
    </div>
    <Button type="button" size="sm" variant="outline" onClick={onReset} className="min-h-[44px] sm:min-h-[36px] shrink-0">
      <RotateCcw className="w-3.5 h-3.5" />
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
          ? 'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-border-subtle'
          : 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pb-3 border-b border-border-subtle'
      }
    >
      <div className="min-w-0">
        <p className="text-sm font-mono font-semibold text-foreground line-clamp-2 break-all ph-mask" title={fileName}>
          {fileName}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">{metaText}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {onResetSettings && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onResetSettings}
            className="min-h-[44px] sm:min-h-[36px] text-muted-foreground hover:text-foreground"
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
              className="min-h-[44px] sm:min-h-[36px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Change file
            </Button>
          </div>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={onReset} className="min-h-[44px] sm:min-h-[36px]">
            <RotateCcw className="w-3.5 h-3.5" />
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
 * Compact top-right icon button that opens an animated floating precision popover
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
          className="absolute right-0 top-full mt-2 z-[var(--z-popover)] w-[280px] sm:w-[320px] rounded-lg border border-border bg-surface-elevated shadow-[var(--shadow-floating)] p-4 space-y-3 text-left animate-rb-popover-in"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border-subtle">
            <span className="text-xs font-mono font-semibold text-foreground">
              {title || label}
            </span>
            <ActionTooltip label="Close">
              <button
                type="button"
                aria-label="Close precision menu"
                onClick={() => setOpen(false)}
                className="min-h-[36px] min-w-[36px] -my-1.5 -mr-1.5 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-surface-subtle transition-colors"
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
          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground tabular-nums">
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
          <div className="inline-flex rounded-md bg-surface-subtle p-1 gap-0.5 shadow-[var(--shadow-recessed)]">
            {([
              { id: 'processed', label: 'Processed' },
              { id: 'original', label: 'Original' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={activeSource === opt.id}
                onClick={() => handleSwitch(opt.id)}
                className={`min-h-[38px] sm:min-h-[34px] px-3 text-xs font-mono rounded-[5px] transition-[background-color,color,box-shadow] duration-[var(--duration-fast)] ${
                  activeSource === opt.id
                    ? 'bg-card text-foreground font-semibold shadow-[var(--shadow-bench)]'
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
        <div className="flex justify-center bg-surface-sunken rounded-md overflow-hidden p-1">
          <video
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            controls
            playsInline
            src={activeUrl}
            onLoadedMetadata={handleLoadedMetadata}
            className="w-auto max-w-full max-h-[340px] rounded-[4px]"
          />
        </div>
      )}
    </div>
  );
};
