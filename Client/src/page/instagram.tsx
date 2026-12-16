import InstagramVideoDownloader from '@/components/InstaVideoDownload';
import FeaturesSection from '@/components/FeaturesSection';
import FAQSection from '@/components/FAQSection';
import { buildRouteMeta } from '@/lib/seo';

export function meta() {
  return buildRouteMeta({
    title: 'Instagram Media Tool — RazTool',
    description:
      'Preview and save public Instagram Reels, posts, and videos with clear rights and compliance guidance.',
    path: '/instagram',
  });
}

function Instagram() {
  const faqItems = [
    {
      question: 'Which Instagram links are supported?',
      answer: 'Public Instagram Reels, posts, and videos (/p/, /reel/, /reels/, /tv/). Private accounts or login-gated media are not accessible.',
    },
    {
      question: 'Why does the preview match the Reel aspect ratio?',
      answer: 'The video preview sizes dynamically to portrait 9:16 for Reels or square/landscape for posts and proxies media inline through the backend.',
    },
    {
      question: 'Should I use official Instagram save options where available?',
      answer: 'Yes. Respect creator rights and platform terms, and only download media you own or have permission to save.',
    },
  ];

  return (
    <>
      <InstagramVideoDownloader />
      <FeaturesSection>
        <div className="border-t border-border pt-8 text-sm text-muted-foreground leading-relaxed">
          <p>
            Preview public Instagram Reels and posts before saving MP4 videos or high-resolution images to your device.
          </p>
        </div>
      </FeaturesSection>
      <FAQSection title="Instagram Utility FAQ" items={faqItems} />
    </>
  );
}

export default Instagram;
