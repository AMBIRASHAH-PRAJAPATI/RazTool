import FAQSection from '@/components/FAQSection';
import FeaturesSection from '@/components/FeaturesSection';
import YouTubeVideoDownloader from '@/components/youtubevideodownloader';
import { buildRouteMeta } from '@/lib/seo';

export function meta() {
  return buildRouteMeta({
    title: 'YouTube Suite — RazTool',
    description:
      'Inspect YouTube video formats, MP3 audio, Shorts, and MP4 streams with clear rights and compliance guidance.',
    path: '/youtube',
  });
}

function YouTube() {
  const faqItems = [
    {
      question: 'Is RazTool free for YouTube link utilities?',
      answer: 'Yes. You can inspect public YouTube links and choose MP4, Video+Audio, Video-Only, or MP3 formats without creating an account.',
    },
    {
      question: 'Should I use official YouTube download options when available?',
      answer: 'Yes. Where YouTube Premium or creator-provided downloads are available, prefer official options and only download content you are authorized to save.',
    },
    {
      question: 'Why do Video+Audio MP4 downloads play cleanly on Mac QuickTime?',
      answer: 'Our server pairs H.264 (avc1) video with default-language AAC audio using FFmpeg -movflags +faststart for compatibility across macOS, iOS, and browsers.',
    },
    {
      question: 'Are my downloaded videos stored on the server?',
      answer: 'No. Temporary muxing files are deleted immediately after streaming completes or cancels.',
    },
  ];

  return (
    <>
      <YouTubeVideoDownloader />
      <FeaturesSection>
        <div className="border-t border-border pt-8 text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Select any mode card above to narrow available formats: MP3 audio extraction, combined H.264 + AAC MP4, vertical Shorts, or raw silent video streams.
          </p>
        </div>
      </FeaturesSection>
      <FAQSection title="YouTube Suite FAQ" items={faqItems} />
    </>
  );
}

export default YouTube;
