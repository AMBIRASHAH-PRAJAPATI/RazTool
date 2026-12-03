import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudCog, Info, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

interface DownloaderLayoutProps {
  title?: string;
  subtitle?: string;
  placeholder?: string;
  initialUrl?: string;
  complianceNote?: string;
  loading: boolean;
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
  onSearch,
  children,
}) => {
  const [searchValue, setSearchValue] = useState<string>(initialUrl);

  useEffect(() => {
    if (initialUrl) setSearchValue(initialUrl);
  }, [initialUrl]);

  const handleSearch = (): void => {
    if (onSearch && searchValue.trim()) {
      onSearch(searchValue.trim());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') handleSearch();
  };

  return (
    <div className="py-10 px-4 sm:px-6 lg:px-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="space-y-3 border-b border-border pb-6">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-secondary border border-border text-xs font-mono text-foreground">
            <CloudCog className="w-3.5 h-3.5" />
            <span>Server-assisted URL lookup</span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="text-base text-muted-foreground max-w-2xl">{subtitle}</p>
        </div>

        <div className="bg-card border border-foreground/20 rounded-lg p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <Input
                type="url"
                placeholder={placeholder}
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                onKeyDown={handleKeyDown}
                className="pr-10 h-11 text-sm bg-background border-border"
              />
              {searchValue && (
                <button
                  type="button"
                  aria-label="Clear URL"
                  onClick={() => setSearchValue('')}
                  disabled={loading}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-secondary text-muted-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <Button
              type="button"
              onClick={handleSearch}
              disabled={!searchValue.trim() || loading}
              className="h-11 px-6 bg-primary text-primary-foreground border border-foreground/20 font-semibold hover:brightness-95 min-w-[130px]"
            >
              <Search className="w-4 h-4 mr-2" />
              {loading ? 'Analyzing...' : 'Analyze'}
            </Button>
          </div>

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
