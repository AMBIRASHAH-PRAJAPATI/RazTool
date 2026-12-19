import React, { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardPaste, CloudCog, Info, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

interface DownloaderLayoutProps {
  title?: string;
  subtitle?: string;
  placeholder?: string;
  initialUrl?: string;
  complianceNote?: string;
  loading: boolean;
  /** Optional client-side validator returning an error message before calling onSearch. */
  validateUrl?: (url: string) => string | null;
  onSearch?: (url: string) => void;
  children?: React.ReactNode;
}

const DownloaderLayout: React.FC<DownloaderLayoutProps> = ({
  title = 'Media URL Utility',
  subtitle = 'Analyze public links and choose your output format.',
  placeholder = 'Paste your link here...',
  initialUrl = '',
  complianceNote = 'Use official platform download or subscription options (such as YouTube Premium or creator exports) where available. Only save content you own or have permission to download.',
  loading,
  validateUrl,
  onSearch,
  children,
}) => {
  const [searchValue, setSearchValue] = useState<string>(initialUrl);
  const [validationError, setValidationError] = useState('');
  const errorId = useId();

  useEffect(() => {
    if (initialUrl) setSearchValue(initialUrl);
  }, [initialUrl]);

  const handleSearch = (): void => {
    const trimmed = searchValue.trim();
    if (!trimmed) {
      setValidationError('Paste a valid URL first.');
      return;
    }
    const err = validateUrl?.(trimmed);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError('');
    onSearch?.(trimmed);
  };

  const handlePaste = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setSearchValue(text.trim());
        setValidationError('');
      }
    } catch {
      setValidationError('Clipboard access blocked by browser. Paste directly into the field.');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') handleSearch();
  };

  return (
    <div className="py-8 sm:py-10 px-4 sm:px-6 lg:px-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="space-y-3 border-b border-border pb-6 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-secondary border border-border text-xs font-mono text-foreground">
            <CloudCog className="w-3.5 h-3.5 shrink-0" />
            <span>Server-assisted URL lookup</span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-foreground text-balance">
            {title}
          </h1>
          <p className="text-base text-muted-foreground max-w-2xl mx-auto sm:mx-0 text-pretty">
            {subtitle}
          </p>
        </div>

        <div className="bg-card border border-foreground/20 rounded-lg p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1 relative min-w-0">
              <Input
                type="url"
                aria-label="Media URL"
                aria-invalid={Boolean(validationError)}
                aria-describedby={validationError ? errorId : undefined}
                placeholder={placeholder}
                value={searchValue}
                onChange={(e) => {
                  setSearchValue(e.target.value);
                  if (validationError) setValidationError('');
                }}
                onKeyDown={handleKeyDown}
                className="pr-11 h-11 text-sm bg-background border-border"
              />
              {searchValue && (
                <button
                  type="button"
                  aria-label="Clear URL"
                  onClick={() => {
                    setSearchValue('');
                    setValidationError('');
                  }}
                  disabled={loading}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={handlePaste}
                disabled={loading}
                className="h-11 px-4 font-semibold"
              >
                <ClipboardPaste className="w-4 h-4 mr-1.5 shrink-0" />
                Paste
              </Button>
              <Button
                type="button"
                onClick={handleSearch}
                disabled={!searchValue.trim() || loading}
                className="h-11 px-5 bg-primary text-primary-foreground border border-foreground/20 font-semibold hover:brightness-95 sm:min-w-[130px]"
              >
                <Search className="w-4 h-4 mr-1.5 shrink-0" />
                {loading ? 'Analyzing...' : 'Analyze'}
              </Button>
            </div>
          </div>

          {validationError && (
            <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
              {validationError}
            </p>
          )}

          <div className="flex items-start gap-2.5 p-3 rounded-md bg-secondary/70 border border-border text-xs text-muted-foreground leading-relaxed">
            <Info className="w-4 h-4 text-foreground shrink-0 mt-0.5" />
            <p>
              {complianceNote}{' '}
              <Link to="/legal#copyright" className="underline font-medium text-foreground">
                Rights &amp; reporting policy
              </Link>
              .
            </p>
          </div>
        </div>

        {children}
      </div>
    </div>
  );
};

export default DownloaderLayout;
