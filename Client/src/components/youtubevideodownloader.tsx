import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Film, Headphones, Layers, Music, Smartphone, Video } from 'lucide-react';
import DownloaderLayout from './layout/downloaderLayout';
import { fetchYoutubeVideoInfo, getYoutubeDownloadUrl } from '@/api';
import YouTubeVideoResults from './YoutTubeVideoResult';
import { YOUTUBE_TOOL_CARDS, type YouTubeMode } from '@/data/toolsCatalog';

interface Format {
  itag: number;
  quality: string;
  filesize?: number;
  ext: string;
  mimeType: string;
  url: string;
  type: string;
}

interface VideoInfo {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  viewCount: number;
  formats: {
    combined: Format[];
    videoOnly: Format[];
    audioOnly: Format[];
  };
  thumbnail: string;
}

const CARD_ICONS: Record<YouTubeMode, typeof Video> = {
  'to-mp3': Music,
  'video-audio': Layers,
  'to-mp4': Video,
  shorts: Smartphone,
  all: Headphones,
  'video-only': Film,
};

function validateYoutubeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isYt =
      host === 'youtu.be' ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com');
    if (!isYt || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      return 'Enter a valid YouTube link (youtube.com or youtu.be).';
    }
    return null;
  } catch {
    return 'Enter a full YouTube URL starting with https://';
  }
}

function YouTubeVideoDownloader() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialToolParam = (searchParams.get('tool') as YouTubeMode) || 'all';
  const initialUrlParam = searchParams.get('url') || '';

  const [activeMode, setActiveMode] = useState<YouTubeMode>(
    YOUTUBE_TOOL_CARDS.some((c) => c.id === initialToolParam) ? initialToolParam : 'all'
  );
  const [url, setUrl] = useState(initialUrlParam);
  const [loading, setLoading] = useState(false);
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const [error, setError] = useState('');

  const activeCard = YOUTUBE_TOOL_CARDS.find((c) => c.id === activeMode) ?? YOUTUBE_TOOL_CARDS[4];

  const getContent = useCallback(async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setUrl(trimmed);
    setError('');
    setVideo(null);
    setLoading(true);
    try {
      const info: VideoInfo = await fetchYoutubeVideoInfo(trimmed);
      setVideo(info);
    } catch (err) {
      setError('Could not analyze video: ' + (err as Error).message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const paramTool = searchParams.get('tool') as YouTubeMode | null;
    if (paramTool && YOUTUBE_TOOL_CARDS.some((c) => c.id === paramTool)) {
      setActiveMode(paramTool);
    }
  }, [searchParams]);

  useEffect(() => {
    if (initialUrlParam) {
      getContent(initialUrlParam);
    }
  }, [initialUrlParam, getContent]);

  const handleSelectCard = (mode: YouTubeMode) => {
    setActiveMode(mode);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tool', mode);
    setSearchParams(nextParams, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDownload = (format: Format) => {
    const downloadUrl = getYoutubeDownloadUrl({ url, itag: format.itag });
    window.open(downloadUrl, '_blank');
  };

  return (
    <div>
      <DownloaderLayout
        title={activeCard.title}
        subtitle={activeCard.description}
        placeholder={activeCard.placeholder}
        initialUrl={initialUrlParam}
        complianceNote="Consider using official YouTube downloads or YouTube Premium subscriptions where available. Only download videos or audio you own or are authorized to save."
        validateUrl={validateYoutubeUrl}
        onSearch={getContent}
        loading={loading}
      >
        <YouTubeVideoResults
          video={video}
          loading={loading}
          error={error}
          defaultTab={activeCard.defaultTab}
          formatFilter={activeCard.formatFilter}
          onDownload={handleDownload}
        />
      </DownloaderLayout>

      {/* Separate Cards Under /youtube */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-8 space-y-6">
        <div className="space-y-1">
          <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
            YouTube Tools
          </span>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground">
            Dedicated Download Modes
          </h2>
          <p className="text-sm text-muted-foreground">
            Select any card to filter output formats between MP3, combined MP4, Shorts, and raw video-only streams.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {YOUTUBE_TOOL_CARDS.map((card) => {
            const Icon = CARD_ICONS[card.id];
            const isSelected = card.id === activeMode;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleSelectCard(card.id)}
                className={`text-left p-5 rounded-lg border transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-4 ${
                  isSelected
                    ? 'bg-accent/50 border-foreground ring-1 ring-foreground'
                    : 'bg-card border-border hover:border-foreground/45'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`w-9 h-9 rounded-md border flex items-center justify-center ${
                        isSelected
                          ? 'bg-primary text-primary-foreground border-foreground/20'
                          : 'bg-secondary text-foreground border-border'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-secondary text-foreground border border-border">
                      {card.badge}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-foreground">{card.title}</h3>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{card.description}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default YouTubeVideoDownloader;
