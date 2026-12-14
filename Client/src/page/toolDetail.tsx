import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, Clock, ShieldCheck } from 'lucide-react';
import { MEDIA_TOOLS } from '@/data/toolsCatalog';
import AudioCutterTool from '@/components/tools/AudioCutterTool';
import AudioExtractorTool from '@/components/tools/AudioExtractorTool';
import MuteVideoTool from '@/components/tools/MuteVideoTool';
import AudioConverterTool from '@/components/tools/AudioConverterTool';
import AudioMergerTool from '@/components/tools/AudioMergerTool';
import AudioSpeedTool from '@/components/tools/AudioSpeedTool';
import AudioVolumeTool from '@/components/tools/AudioVolumeTool';
import AudioFadeTool from '@/components/tools/AudioFadeTool';
import SilenceSectionsTool from '@/components/tools/SilenceSectionsTool';
import VideoCutterTool from '@/components/tools/VideoCutterTool';
import VideoConverterTool from '@/components/tools/VideoConverterTool';
import VideoResizerTool from '@/components/tools/VideoResizerTool';
import VideoCropperTool from '@/components/tools/VideoCropperTool';
import VideoCompressorTool from '@/components/tools/VideoCompressorTool';
import VideoMergerTool from '@/components/tools/VideoMergerTool';
import VideoToGifTool from '@/components/tools/VideoToGifTool';
import GifToMp4Tool from '@/components/tools/GifToMp4Tool';
import VideoThumbnailTool from '@/components/tools/VideoThumbnailTool';
import ImageToPdfTool from '@/components/tools/ImageToPdfTool';
import VideoMetadataTool from '@/components/tools/VideoMetadataTool';
import AudioMetadataTool from '@/components/tools/AudioMetadataTool';
import ImageCompressorTool from '@/components/tools/ImageCompressorTool';
import ImageResizerTool from '@/components/tools/ImageResizerTool';
import ImageCropperTool from '@/components/tools/ImageCropperTool';
import ImageConverterTool from '@/components/tools/ImageConverterTool';
import ImageWatermarkTool from '@/components/tools/ImageWatermarkTool';
import ImageFiltersTool from '@/components/tools/ImageFiltersTool';
import ImageTransformTool from '@/components/tools/ImageTransformTool';
import ImageCombineSplitTool from '@/components/tools/ImageCombineSplitTool';
import ImageMetadataTool from '@/components/tools/ImageMetadataTool';
import FAQSection from '@/components/FAQSection';

function renderWorkspace(slug: string) {
  switch (slug) {
    case 'mp3-cutter':
      return <AudioCutterTool />;
    case 'audio-extractor':
      return <AudioExtractorTool />;
    case 'mute-video':
      return <MuteVideoTool />;
    case 'audio-converter':
      return <AudioConverterTool />;
    case 'audio-merger':
      return <AudioMergerTool />;
    case 'audio-speed':
      return <AudioSpeedTool />;
    case 'audio-volume':
      return <AudioVolumeTool />;
    case 'audio-fade':
      return <AudioFadeTool />;
    case 'silence-sections':
      return <SilenceSectionsTool />;
    case 'video-cutter':
      return <VideoCutterTool />;
    case 'video-converter':
      return <VideoConverterTool />;
    case 'video-resizer':
      return <VideoResizerTool />;
    case 'video-cropper':
      return <VideoCropperTool />;
    case 'video-compressor':
      return <VideoCompressorTool />;
    case 'video-merger':
      return <VideoMergerTool />;
    case 'video-to-gif':
      return <VideoToGifTool />;
    case 'gif-to-mp4':
      return <GifToMp4Tool />;
    case 'video-thumbnail':
      return <VideoThumbnailTool />;
    case 'image-to-pdf':
      return <ImageToPdfTool />;
    case 'video-metadata':
      return <VideoMetadataTool />;
    case 'audio-metadata':
      return <AudioMetadataTool />;
    case 'image-compressor':
      return <ImageCompressorTool />;
    case 'image-resizer':
      return <ImageResizerTool />;
    case 'image-cropper':
      return <ImageCropperTool />;
    case 'image-converter':
      return <ImageConverterTool />;
    case 'image-watermark':
      return <ImageWatermarkTool />;
    case 'image-filters':
      return <ImageFiltersTool />;
    case 'image-transform':
      return <ImageTransformTool />;
    case 'image-combine-split':
      return <ImageCombineSplitTool />;
    case 'image-metadata':
      return <ImageMetadataTool />;
    default:
      return null;
  }
}

function ToolDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const tool = MEDIA_TOOLS.find((t) => t.slug === slug);

  if (!tool) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold text-foreground">Tool not found</h1>
        <p className="text-sm text-muted-foreground">
          The requested tool route does not exist in the directory.
        </p>
        <Link
          to="/tools"
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20"
        >
          Back to Tool Directory
        </Link>
      </div>
    );
  }

  const workspace = renderWorkspace(tool.slug);
  const relatedTools = MEDIA_TOOLS.filter((t) => t.category === tool.category && t.slug !== tool.slug).slice(0, 3);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      {/* 1. Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground flex-wrap">
        <Link to="/" className="hover:text-foreground">Home</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link to="/tools" className="hover:text-foreground">Tools</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link to={`/tools?category=${tool.category}`} className="hover:text-foreground capitalize">
          {tool.category}
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-foreground font-semibold">{tool.name}</span>
      </nav>

      {/* 2. Title + 3. Processing label */}
      <header className="space-y-3 border-b border-border pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded bg-accent text-accent-foreground border border-foreground/15">
            <ShieldCheck className="w-3.5 h-3.5" />
            {tool.processingMode === 'browser' ? 'Runs in your browser' : 'Requires upload'}
          </span>
          <span className="px-2.5 py-1 text-xs font-mono rounded bg-secondary text-secondary-foreground border border-border">
            Engine: {tool.engine}
          </span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
          {tool.name}
        </h1>
        <p className="text-base text-muted-foreground max-w-2xl">{tool.description}</p>
      </header>

      {/* 4. Main Workspace */}
      <section aria-label="Tool workspace">
        {workspace ? (
          workspace
        ) : (
          <div className="border border-border rounded-lg bg-card p-8 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-mono px-2.5 py-1 rounded bg-secondary border border-border text-foreground">
              <Clock className="w-3.5 h-3.5" />
              <span>Scheduled for {tool.phaseLabel}</span>
            </div>
            <h2 className="font-display text-xl font-bold text-foreground">Coming soon in {tool.phaseLabel}</h2>
            <p className="text-sm text-muted-foreground max-w-xl leading-relaxed">
              This tool is part of our phased roadmap in scope.md and is not yet active in the workspace. Try one of the live Phase 1 browser tools below in the meantime.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {MEDIA_TOOLS.filter((t) => t.status === 'available').map((live) => (
                <Link
                  key={live.slug}
                  to={`/tools/${live.slug}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20"
                >
                  <span>Open {live.name}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 5 & 6. Supported Formats, Limitations & How To */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="border border-border rounded-lg bg-card p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-foreground">How to use</h2>
          <ol className="space-y-2.5 text-sm text-muted-foreground">
            {tool.steps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15 shrink-0">
                  {idx + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="border border-border rounded-lg bg-card p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-foreground">Supported formats &amp; limitations</h2>
          <div className="space-y-2 text-xs font-mono">
            <div>
              <span className="text-muted-foreground">Inputs: </span>
              <span className="text-foreground font-semibold">{tool.inputs.join(', ')}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Outputs: </span>
              <span className="text-foreground font-semibold">{tool.outputs.join(', ')}</span>
            </div>
          </div>
          <ul className="space-y-1.5 text-sm text-muted-foreground list-disc pl-4">
            {tool.limitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* 7. Related Tools */}
      {relatedTools.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-bold text-foreground">Related tools</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {relatedTools.map((rel) => (
              <Link
                key={rel.slug}
                to={`/tools/${rel.slug}`}
                className="border border-border rounded-lg bg-card p-4 hover:border-foreground/45 transition-colors flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-display font-bold text-foreground">{rel.name}</div>
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{rel.description}</p>
                </div>
                <span className="text-[11px] font-mono text-muted-foreground">{rel.phaseLabel}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 8. Focused FAQ */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-foreground">Tool FAQ</h2>
        <FAQSection items={tool.faqs} compact />
      </section>
    </div>
  );
}

export default ToolDetailPage;
