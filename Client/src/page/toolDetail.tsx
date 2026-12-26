import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, Clock, ShieldCheck } from 'lucide-react';
import {
  MEDIA_TOOLS,
  getCategoryLabel,
  getExecutionLabel,
  getRelatedTools,
  getToolBySlug,
} from '@/data/toolsCatalog';
import { buildRouteMeta, SITE_URL, withTrailingSlash } from '@/lib/seo';
import FAQSection from '@/components/FAQSection';
import NotFoundPage from '@/page/notFound';

export function meta({ params }: { params: { slug?: string } }) {
  const tool = getToolBySlug(params.slug);
  if (!tool) {
    return buildRouteMeta({
      title: 'Tool Not Found — RazTool',
      description: 'The requested media tool could not be found on RazTool.',
      path: `/tools/${params.slug ?? ''}`,
      noIndex: true,
    });
  }
  return buildRouteMeta({
    title: tool.seoTitle || `${tool.name} — Free Online Tool | RazTool`,
    description: tool.seoDescription || tool.description,
    keywords: tool.keywords,
    path: `/tools/${tool.slug}`,
  });
}

const TOOL_COMPONENTS: Record<string, React.LazyExoticComponent<ComponentType>> = {
  'mp3-cutter': lazy(() => import('@/components/tools/AudioCutterTool')),
  'audio-extractor': lazy(() => import('@/components/tools/AudioExtractorTool')),
  'mute-video': lazy(() => import('@/components/tools/MuteVideoTool')),
  'audio-converter': lazy(() => import('@/components/tools/AudioConverterTool')),
  'audio-merger': lazy(() => import('@/components/tools/AudioMergerTool')),
  'audio-speed': lazy(() => import('@/components/tools/AudioSpeedTool')),
  'audio-volume': lazy(() => import('@/components/tools/AudioVolumeTool')),
  'audio-fade': lazy(() => import('@/components/tools/AudioFadeTool')),
  'silence-sections': lazy(() => import('@/components/tools/SilenceSectionsTool')),
  'audio-normalizer': lazy(() => import('@/components/tools/AudioNormalizerTool')),
  'audio-denoise': lazy(() => import('@/components/tools/AudioDenoiseTool')),
  'audio-reverse': lazy(() => import('@/components/tools/AudioReverseTool')),
  'video-speed': lazy(() => import('@/components/tools/VideoSpeedTool')),
  'video-cutter': lazy(() => import('@/components/tools/VideoCutterTool')),
  'video-converter': lazy(() => import('@/components/tools/VideoConverterTool')),
  'video-resizer': lazy(() => import('@/components/tools/VideoResizerTool')),
  'video-cropper': lazy(() => import('@/components/tools/VideoCropperTool')),
  'video-compressor': lazy(() => import('@/components/tools/VideoCompressorTool')),
  'video-merger': lazy(() => import('@/components/tools/VideoMergerTool')),
  'video-to-gif': lazy(() => import('@/components/tools/VideoToGifTool')),
  'gif-to-mp4': lazy(() => import('@/components/tools/GifToMp4Tool')),
  'video-loop-reverse': lazy(() => import('@/components/tools/VideoLoopReverseTool')),
  'video-thumbnail': lazy(() => import('@/components/tools/VideoThumbnailTool')),
  'image-to-pdf': lazy(() => import('@/components/tools/ImageToPdfTool')),
  'compress-pdf': lazy(() => import('@/components/tools/PdfCompressorTool')),
  'pdf-to-image': lazy(() => import('@/components/tools/PdfToImageTool')),
  'merge-pdf': lazy(() => import('@/components/tools/MergePdfTool')),
  'split-pdf': lazy(() => import('@/components/tools/SplitPdfTool')),
  'reorder-pdf': lazy(() => import('@/components/tools/ReorderPdfTool')),
  'watermark-pdf': lazy(() => import('@/components/tools/WatermarkPdfTool')),
  'pdf-page-numbers': lazy(() => import('@/components/tools/PdfPageNumbersTool')),
  'crop-pdf': lazy(() => import('@/components/tools/CropPdfTool')),
  'pdf-to-text': lazy(() => import('@/components/tools/PdfTextExtractorTool')),
  'ocr': lazy(() => import('@/components/tools/OcrTool')),
  'pdf-metadata': lazy(() => import('@/components/tools/PdfMetadataTool')),
  'unlock-pdf': lazy(() => import('@/components/tools/UnlockPdfTool')),
  'protect-pdf': lazy(() => import('@/components/tools/ProtectPdfTool')),
  'redact-pdf': lazy(() => import('@/components/tools/RedactPdfTool')),
  'compare-pdf': lazy(() => import('@/components/tools/ComparePdfTool')),
  'sign-pdf': lazy(() => import('@/components/tools/SignPdfTool')),
  'resize-pdf': lazy(() => import('@/components/tools/ResizePdfTool')),
  'pdf-grayscale': lazy(() => import('@/components/tools/GrayscalePdfTool')),
  'flatten-pdf': lazy(() => import('@/components/tools/FlattenPdfTool')),
  'pdf-extract-images': lazy(() => import('@/components/tools/ExtractPdfImagesTool')),
  'word-to-pdf': lazy(() => import('@/components/tools/WordToPdfTool')),
  'pdf-to-word': lazy(() => import('@/components/tools/PdfToWordTool')),
  'video-metadata': lazy(() => import('@/components/tools/VideoMetadataTool')),
  'audio-metadata': lazy(() => import('@/components/tools/AudioMetadataTool')),
  'image-compressor': lazy(() => import('@/components/tools/ImageCompressorTool')),
  'image-resizer': lazy(() => import('@/components/tools/ImageResizerTool')),
  'image-cropper': lazy(() => import('@/components/tools/ImageCropperTool')),
  'image-background': lazy(() => import('@/components/tools/ImageBackgroundTool')),
  'image-converter': lazy(() => import('@/components/tools/ImageConverterTool')),
  'image-watermark': lazy(() => import('@/components/tools/ImageWatermarkTool')),
  'image-filters': lazy(() => import('@/components/tools/ImageFiltersTool')),
  'image-transform': lazy(() => import('@/components/tools/ImageTransformTool')),
  'image-frames': lazy(() => import('@/components/tools/ImageFramesTool')),
  'app-icon-generator': lazy(() => import('@/components/tools/AppIconGeneratorTool')),
  'image-enhancer': lazy(() => import('@/components/tools/ImageEnhancerTool')),
  'image-upscaler': lazy(() => import('@/components/tools/ImageUpscalerTool')),
  'image-combine-split': lazy(() => import('@/components/tools/ImageCombineSplitTool')),
  'image-metadata': lazy(() => import('@/components/tools/ImageMetadataTool')),
  'qr-code': lazy(() => import('@/components/tools/QrCodeTool')),
  'csv-to-json': lazy(() => import('@/components/tools/CsvJsonTool').then((m) => ({ default: m.CsvToJsonTool }))),
  'json-to-csv': lazy(() => import('@/components/tools/CsvJsonTool').then((m) => ({ default: m.JsonToCsvTool }))),
  'excel-to-csv': lazy(() => import('@/components/tools/ExcelConverterTool')),
};

function renderWorkspace(slug: string) {
  const ToolComponent = TOOL_COMPONENTS[slug];
  if (!ToolComponent) return null;
  return (
    <Suspense
      fallback={
        <div className="p-8 rounded-lg border border-border bg-card text-sm text-muted-foreground">
          Loading tool workspace...
        </div>
      }
    >
      <ToolComponent />
    </Suspense>
  );
}

function ToolDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const tool = getToolBySlug(slug);

  useEffect(() => {
    if (!tool || tool.status !== 'available') return;
    try {
      const raw = localStorage.getItem('raztool-recent-tools');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      const prev = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
      const next = [tool.id, ...prev.filter((id) => id !== tool.id)].slice(0, 6);
      localStorage.setItem('raztool-recent-tools', JSON.stringify(next));
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }, [tool]);

  if (!tool) {
    return <NotFoundPage />;
  }

  const workspace = renderWorkspace(tool.slug);
  const relatedTools = getRelatedTools(tool, 3);
  const toolUrl = `${SITE_URL}${withTrailingSlash(`/tools/${tool.slug}`)}`;
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: tool.name,
        description: tool.seoDescription || tool.directAnswer || tool.description,
        url: toolUrl,
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Any',
        ...(tool.keywords && tool.keywords.length > 0 ? { keywords: tool.keywords.join(', ') } : {}),
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'Tools', item: `${SITE_URL}/tools/` },
          { '@type': 'ListItem', position: 3, name: tool.name, item: toolUrl },
        ],
      },
      ...(tool.faqs.length > 0
        ? [
            {
              '@type': 'FAQPage',
              mainEntity: tool.faqs.map((faq) => ({
                '@type': 'Question',
                name: faq.question,
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: faq.answer,
                },
              })),
            },
          ]
        : []),
    ],
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      {/* 1. Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center justify-center sm:justify-start gap-1.5 text-xs font-mono text-muted-foreground whitespace-nowrap overflow-hidden min-w-0">
        <Link to="/" className="hover:text-foreground shrink-0 min-h-[44px] inline-flex items-center">Home</Link>
        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        <Link to="/tools" className="hover:text-foreground shrink-0 min-h-[44px] inline-flex items-center">Tools</Link>
        <span className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          <Link to={`/tools?category=${tool.category}`} className="hover:text-foreground min-h-[44px] inline-flex items-center">
            {getCategoryLabel(tool.category)}
          </Link>
        </span>
        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        <span className="text-foreground font-semibold truncate min-w-0">{tool.name}</span>
      </nav>

      {/* 2. H1 & one-sentence direct answer */}
      <header className="space-y-3 border-b border-border pb-6 text-center sm:text-left">
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 min-h-[28px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded bg-accent text-accent-foreground border border-foreground/15 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            {getExecutionLabel(tool.processingMode)}
          </span>
          <span className="px-2.5 py-1 text-xs font-mono rounded bg-secondary text-secondary-foreground border border-border whitespace-nowrap">
            Limit: {tool.maxSize}
          </span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground text-balance">
          {tool.name}
        </h1>
        <p className="text-base text-muted-foreground max-w-2xl mx-auto sm:mx-0 text-pretty leading-relaxed">
          {tool.directAnswer}
        </p>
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
              This tool is planned for a future release and is not yet active in the workspace. Try one of the live browser tools below in the meantime.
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

      {/* 4 & 5. How to use + Supported formats & limits */}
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
          <h2 className="font-display text-lg font-bold text-foreground">Formats &amp; limits</h2>
          <div className="space-y-2 text-xs font-mono">
            <div>
              <span className="text-muted-foreground">Inputs: </span>
              <span className="text-foreground font-semibold">{tool.inputs.join(', ')}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Outputs: </span>
              <span className="text-foreground font-semibold">{tool.outputs.join(', ')}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Limit: </span>
              <span className="text-foreground font-semibold">{tool.maxSize}</span>
            </div>
          </div>
          <ul className="space-y-1.5 text-sm text-muted-foreground list-disc pl-4">
            {tool.limitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* 6. FAQ */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-foreground">Frequently asked questions</h2>
        <FAQSection items={tool.faqs} compact />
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
                className="min-h-[44px] border border-border rounded-lg bg-card p-4 hover:border-foreground/45 transition-colors flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-display font-bold text-foreground">{rel.name}</div>
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{rel.description}</p>
                </div>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {rel.status === 'available' ? getExecutionLabel(rel.processingMode) : 'Upcoming'}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default ToolDetailPage;
