import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, FileAudio, FileImage, FileVideo, RotateCcw, Upload, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
  kind: 'audio' | 'video' | 'image';
  disabled?: boolean;
  onFileSelected: (file: File) => void;
}

export const MediaDropzone: React.FC<DropzoneProps> = ({
  accept,
  title,
  formatsLabel,
  maxSizeLabel = 'Recommended max: 250 MB',
  kind,
  disabled = false,
  onFileSelected,
}) => {
  const [dragActive, setDragActive] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
      className={`flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-7 text-center transition-colors ${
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
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFileSelected(file);
          e.target.value = '';
        }}
        className="hidden"
      />
    </label>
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
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Upload className="w-4 h-4 animate-pulse text-lime-700 dark:text-lime-400" />
          <span>{status}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-muted-foreground">
            {isDeterminate ? `${progress}%` : 'Working...'}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
            >
              <XCircle className="w-3.5 h-3.5" />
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
}

export const ToolErrorBanner: React.FC<ErrorBannerProps> = ({ message, onRetry }) => (
  <div className="p-4 rounded-lg border border-destructive/40 bg-destructive/10 flex flex-wrap items-center justify-between gap-3" role="alert">
    <div className="flex items-center gap-2 text-sm text-destructive font-medium">
      <AlertCircle className="w-4 h-4 shrink-0" />
      <span>{message}</span>
    </div>
    {onRetry && (
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
        Try again
      </Button>
    )}
  </div>
);

interface ResultHeaderProps {
  formatLabel: string;
  sizeBytes: number;
  durationLabel?: string;
  onReset: () => void;
}

export const ToolResultHeader: React.FC<ResultHeaderProps> = ({
  formatLabel,
  sizeBytes,
  durationLabel,
  onReset,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
      <CheckCircle2 className="w-4 h-4 text-lime-700 dark:text-lime-400" />
      <span>Ready to export</span>
      <span className="font-mono text-xs px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15">
        {formatLabel} · {formatBytes(sizeBytes)}
        {durationLabel ? ` · ${durationLabel}` : ''}
      </span>
    </div>
    <Button type="button" size="sm" variant="outline" onClick={onReset}>
      <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
      Process another file
    </Button>
  </div>
);

interface FileCardHeaderProps {
  fileName: string;
  metaText: string;
  onReset: () => void;
}

export const ImageFileHeader: React.FC<FileCardHeaderProps> = ({ fileName, metaText, onReset }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
    <div>
      <p className="text-sm font-mono font-semibold text-foreground">{fileName}</p>
      <p className="text-xs text-muted-foreground">{metaText}</p>
    </div>
    <Button type="button" size="sm" variant="outline" onClick={onReset}>
      <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
      Change file
    </Button>
  </div>
);
