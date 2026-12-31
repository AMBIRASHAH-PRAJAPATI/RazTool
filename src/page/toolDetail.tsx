import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, Clock } from 'lucide-react';
import {
  MEDIA_TOOLS,
  getCategoryLabel,
  getRelatedTools,
  getToolBySlug,
} from '@/data/toolsCatalog';
import { buildRouteMeta, SITE_URL, withTrailingSlash } from '@/lib/seo';
import { ToolWorkspaceSkeleton } from '@/components/ui/skeleton';
import FAQSection from '@/components/FAQSection';
import NotFoundPage from '@/page/notFound';

export function meta({ params }: { params: { slug?: string } }) {
  const tool = getToolBySlug(params.slug);
  if (!tool) {
    return buildRouteMeta({
      title: 'Tool Not Found — RazWebTools',
      description: 'The requested media tool could not be found on RazWebTools.',
      path: `/tools/${params.slug ?? ''}`,
      noIndex: true,
    });
  }
  return buildRouteMeta({
    title: tool.seoTitle || `${tool.name} — Free Online Tool | RazWebTools`,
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
    <Suspense fallback={<ToolWorkspaceSkeleton />}>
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
      const raw = localStorage.getItem('razwebtools-recent-tools') ?? localStorage.getItem('raztool-recent-tools');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      const prev = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
      const next = [tool.id, ...prev.filter((id) => id !== tool.id)].slice(0, 6);
      localStorage.setItem('razwebtools-recent-tools', JSON.stringify(next));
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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-10 md:pt-7 md:pb-12 space-y-6 md:space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      {/* Compact Breadcrumb + Tool Heading */}
      <div className="space-y-2.5 md:space-y-3 border-b border-border-subtle pb-5 md:pb-6">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1 text-xs font-mono text-muted-foreground whitespace-nowrap overflow-hidden min-w-0"
        >
          <Link to="/" className="hover:text-foreground transition-colors shrink-0 py-1 inline-flex items-center">
            Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
          <Link to="/tools" className="hover:text-foreground transition-colors shrink-0 py-1 inline-flex items-center">
            Tools
          </Link>
          <span className="hidden sm:inline-flex items-center gap-1 shrink-0">
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
            <Link
              to={`/tools?category=${tool.category}`}
              className="hover:text-foreground transition-colors py-1 inline-flex items-center"
            >
              {getCategoryLabel(tool.category)}
            </Link>
          </span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
          <span className="text-foreground font-semibold truncate min-w-0">{tool.name}</span>
        </nav>

        <header className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground text-balance leading-tight">
              {tool.name}
            </h1>
            <span className="text-xs font-mono text-muted-foreground whitespace-nowrap tabular-nums">
              Max {tool.maxSize}
            </span>
          </div>
          <p className="text-sm text-foreground-secondary max-w-2xl text-pretty leading-snug sm:leading-relaxed">
            {tool.directAnswer}
          </p>
        </header>
      </div>

      {/* Main Workspace */}
      <section aria-label="Tool workspace">
        {workspace ? (
          workspace
        ) : (
          <div className="border border-border rounded-lg bg-card p-8 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-mono text-muted-foreground">
              <Clock className="w-3.5 h-3.5" />
              <span>Scheduled for {tool.phaseLabel}</span>
            </div>
            <h2 className="font-display text-xl font-bold text-foreground">
              Coming soon in {tool.phaseLabel}
            </h2>
            <p className="text-sm text-foreground-secondary max-w-xl leading-relaxed">
              This tool is planned for an upcoming release. Try one of the live browser tools below in the meantime.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {MEDIA_TOOLS.filter((t) => t.status === 'available').slice(0, 6).map((live) => (
                <Link
                  key={live.slug}
                  to={`/tools/${live.slug}`}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-md hover:bg-primary-hover transition-colors"
                >
                  <span>{live.name}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Open 2-col How to use & Formats (no heavy double cards) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8 border-t border-border-subtle pt-8 mt-4">
        <div className="space-y-4">
          <h2 className="font-display text-lg font-bold text-foreground">How to use</h2>
          <ol className="space-y-3 text-sm text-foreground-secondary">
            {tool.steps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="font-mono text-xs font-semibold text-primary-ink tabular-nums pt-0.5 shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="space-y-4">
          <h2 className="font-display text-lg font-bold text-foreground">Formats &amp; limits</h2>
          <dl className="divide-y divide-border-subtle border-y border-border-subtle text-xs font-mono">
            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground shrink-0">Inputs</dt>
              <dd className="text-foreground font-semibold text-right">{tool.inputs.join(', ')}</dd>
            </div>
            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground shrink-0">Outputs</dt>
              <dd className="text-foreground font-semibold text-right">{tool.outputs.join(', ')}</dd>
            </div>
            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground shrink-0">Limit</dt>
              <dd className="text-foreground font-semibold text-right tabular-nums">{tool.maxSize}</dd>
            </div>
          </dl>
          <ul className="space-y-1.5 text-sm text-foreground-secondary list-disc pl-4 leading-relaxed">
            {tool.limitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* FAQ */}
      {tool.faqs.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-bold text-foreground">Frequently asked questions</h2>
          <FAQSection items={tool.faqs} compact />
        </section>
      )}

      {/* Related Tools */}
      {relatedTools.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-bold text-foreground">Related tools</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {relatedTools.map((rel) => (
              <Link
                key={rel.slug}
                to={`/tools/${rel.slug}`}
                className="group min-h-[44px] border border-border hover:border-border-strong rounded-lg bg-card p-4 shadow-[var(--shadow-bench)] transition-colors block space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-display font-bold text-foreground group-hover:text-primary-ink transition-colors">
                    {rel.name}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary-ink group-hover:translate-x-0.5 transition-[transform,color] shrink-0" />
                </div>
                <p className="text-xs text-foreground-secondary line-clamp-2 leading-relaxed">
                  {rel.description}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default ToolDetailPage;
