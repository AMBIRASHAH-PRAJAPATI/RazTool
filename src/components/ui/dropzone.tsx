import * as React from 'react';
import { AudioLines, FileImage, FileText, Film, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

export type DropzoneKind = 'audio' | 'video' | 'image' | 'pdf' | 'data';

export interface FileDropzoneProps {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title?: string;
  formatsHint?: string;
  limitHint?: string;
  kind?: DropzoneKind;
  compact?: boolean;
  disabled?: boolean;
  enablePaste?: boolean;
  className?: string;
  id?: string;
}

const KIND_ICONS: Record<DropzoneKind, React.ComponentType<{ className?: string }>> = {
  audio: AudioLines,
  video: Film,
  image: FileImage,
  pdf: FileText,
  data: FileText,
};

/**
 * Reusable accessible drop-or-paste file zone living in `components/ui/`.
 * Uses `hidden` on `<input type="file">` (eliminating `1x1 sr-only` audit flags).
 */
function FileDropzone({
  accept,
  multiple = false,
  onFiles,
  title = 'Choose a file or drop it here',
  formatsHint,
  limitHint,
  kind = 'pdf',
  compact = false,
  disabled = false,
  enablePaste = true,
  className,
  id,
}: FileDropzoneProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = React.useState(false);
  const Icon = KIND_ICONS[kind];

  const emit = React.useCallback(
    (list: FileList | File[] | null | undefined) => {
      if (!list || disabled) return;
      const arr = Array.from(list);
      if (arr.length === 0) return;
      onFiles(multiple ? arr : [arr[0]]);
    },
    [disabled, multiple, onFiles]
  );

  React.useEffect(() => {
    if (!enablePaste || disabled) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        emit(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [disabled, emit, enablePaste]);

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled) setDragActive(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    emit(e.dataTransfer.files);
  };

  if (compact) {
    return (
      <>
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="hidden"
          onChange={(e) => {
            emit(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={openPicker}
          onDragOver={handleDragOver}
          onDragEnter={handleDragOver}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={cn(
            'group w-full flex flex-col items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed px-4 py-8 text-center transition-[border-color,background-color,transform] duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50',
            dragActive
              ? 'border-solid border-primary bg-primary-soft/50 text-primary-ink scale-[0.99]'
              : 'border-border-control bg-transparent text-muted-foreground hover:border-primary hover:bg-primary-soft/25 hover:text-foreground',
            className
          )}
        >
          <Plus className="size-5 transition-transform duration-150 group-hover:scale-110" />
          <span className="text-sm font-semibold">{title}</span>
          {formatsHint && <span className="font-mono text-[11px] text-muted-foreground">{formatsHint}</span>}
        </button>
      </>
    );
  }

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        className="hidden"
        onChange={(e) => {
          emit(e.target.files);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={cn(
          'group w-full flex flex-col items-center justify-center gap-3 rounded-lg border-[1.5px] border-dashed px-6 py-12 sm:py-16 text-center transition-[border-color,background-color] duration-[var(--duration-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50',
          dragActive
            ? 'border-solid border-primary bg-primary-soft/55'
            : 'border-border-control bg-surface-sunken/45 hover:border-primary hover:bg-primary-soft/20',
          className
        )}
      >
        <span
          className={cn(
            'inline-flex size-12 items-center justify-center rounded-lg border border-border-subtle bg-card text-muted-foreground shadow-[var(--shadow-bench)] transition-[transform,color,border-color] duration-[var(--duration-fast)]',
            dragActive ? '-translate-y-1 text-primary-ink border-primary/40' : 'group-hover:-translate-y-0.5 group-hover:text-primary-ink'
          )}
          aria-hidden="true"
        >
          <Icon className="size-6 stroke-[1.6]" />
        </span>
        <div className="space-y-1">
          <p className="font-display text-base sm:text-lg font-semibold text-foreground">{title}</p>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Your files stay in your browser{enablePaste ? ' · Paste with ⌘V / Ctrl+V' : ''}
          </p>
        </div>
        {(formatsHint || limitHint) && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
            {formatsHint && <span>{formatsHint}</span>}
            {formatsHint && limitHint && <span aria-hidden="true">·</span>}
            {limitHint && <span>{limitHint}</span>}
          </div>
        )}
      </button>
    </>
  );
}

export { FileDropzone };
