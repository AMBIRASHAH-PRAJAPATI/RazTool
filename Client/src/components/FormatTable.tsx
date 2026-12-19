import React, { useState } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Download } from 'lucide-react';

interface Format {
  itag: number;
  quality: string;
  filesize?: number;
  ext: string;
  mimeType: string;
  url: string;
  type: string;
}

interface FormatTableProps {
  formats: Format[];
  kind: 'video' | 'audio';
  onDownload: (format: Format) => void;
}

function humanFileSize(bytes?: number) {
  if (!bytes) return '—';
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return Math.round(bytes / Math.pow(1024, i)) + ' ' + sizes[i];
}

const INITIAL_VISIBLE = 6;

const FormatTable: React.FC<FormatTableProps> = ({ formats, kind, onDownload }) => {
  const [showAll, setShowAll] = useState(false);
  const visibleFormats = showAll ? formats : formats.slice(0, INITIAL_VISIBLE);

  if (formats.length === 0) {
    return (
      <div className="border border-border rounded-lg p-6 text-center text-sm text-muted-foreground">
        No matching formats available for this filter. Try &ldquo;YouTube Video Downloader&rdquo; to see all streams.
      </div>
    );
  }

  return (
    <div className="border border-border rounded-lg overflow-hidden bg-card">
      {/* Phone stacked cards: keeps quality, format, size, and Download visible at 320px without horizontal scroll */}
      <div className="sm:hidden divide-y divide-border">
        {visibleFormats.map((format) => (
          <div key={format.itag} className="p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-secondary text-foreground border border-border">
                  {format.quality}
                </span>
                <span className="text-xs font-mono text-muted-foreground uppercase">{format.ext}</span>
                {kind === 'video' && format.type === 'video-only' && (
                  <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">no audio</span>
                )}
                {kind === 'video' && format.type === 'combined' && (
                  <span className="text-[11px] font-mono text-lime-700 dark:text-lime-400">audio+video</span>
                )}
              </div>
              <span className="text-xs font-mono text-muted-foreground shrink-0">
                {humanFileSize(format.filesize)}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => onDownload(format)}
              className="w-full min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95 font-semibold"
            >
              <Download className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              Download {format.ext.toUpperCase()}
            </Button>
          </div>
        ))}
      </div>

      {/* Tablet/desktop table */}
      <div className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-secondary/60">
              <TableHead className="font-mono text-xs uppercase">Quality</TableHead>
              <TableHead className="font-mono text-xs uppercase">Format</TableHead>
              <TableHead className="font-mono text-xs uppercase">Size</TableHead>
              <TableHead className="text-right font-mono text-xs uppercase">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleFormats.map((format) => (
              <TableRow key={format.itag} className="hover:bg-secondary/40">
                <TableCell className="space-x-2">
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-secondary text-foreground border border-border">
                    {format.quality}
                  </span>
                  {kind === 'video' && format.type === 'video-only' && (
                    <span className="text-xs font-mono text-amber-700 dark:text-amber-400">no audio</span>
                  )}
                  {kind === 'video' && format.type === 'combined' && (
                    <span className="text-xs font-mono text-lime-700 dark:text-lime-400">audio+video</span>
                  )}
                </TableCell>
                <TableCell>
                  <span className="text-xs font-mono text-muted-foreground">{format.ext.toUpperCase()}</span>
                </TableCell>
                <TableCell>
                  <span className="text-xs font-mono text-muted-foreground">{humanFileSize(format.filesize)}</span>
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onDownload(format)}
                    className="min-h-[38px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 mr-1.5" />
                    Download
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {formats.length > INITIAL_VISIBLE && (
        <div className="flex justify-center p-3 border-t border-border">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-[40px]"
            onClick={() => setShowAll((prev) => !prev)}
          >
            {showAll ? 'Show less' : `Show all (${formats.length})`}
          </Button>
        </div>
      )}
    </div>
  );
};

export default FormatTable;
