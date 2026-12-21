import { buildRouteMeta, SITE_URL } from '@/lib/seo';
import homeData from '@/data/homeData.json';
import HomeHero from '@/components/home/HomeHero';
import HomeToolsOverview from '@/components/home/HomeToolsOverview';
import HomeWorkflowAndFaq from '@/components/home/HomeWorkflowAndFaq';

export function meta() {
  return buildRouteMeta({
    title: 'RazTool — Free Online Audio, Video, Image & PDF Tools',
    description:
      '47 local browser media tools: PNG to JPG/WebP, Image to PDF, PDF to Image, Compress/Watermark/Crop/Unlock PDF, Passport Crop, Background Remover, MP3 & Video tools.',
    keywords: [
      'online media tools',
      'png to jpg',
      'jpg to png',
      'image to pdf',
      'jpg to pdf',
      'pdf to image',
      'pdf to jpg',
      'compress pdf',
      'watermark pdf',
      'crop pdf',
      'background remover',
      'passport size photo maker',
      'mp3 cutter',
      'video compressor',
    ],
    path: '/',
  });
}

export default function HomePage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'RazTool',
        url: `${SITE_URL}/`,
        logo: `${SITE_URL}/favicon.svg`,
      },
      {
        '@type': 'WebSite',
        name: 'RazTool',
        url: `${SITE_URL}/`,
      },
      {
        '@type': 'FAQPage',
        mainEntity: homeData.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  return (
    <div className="w-full">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <HomeHero />
      <HomeToolsOverview />
      <HomeWorkflowAndFaq />
    </div>
  );
}
