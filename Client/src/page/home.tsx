import { buildRouteMeta, SITE_URL } from '@/lib/seo';
import homeData from '@/data/homeData.json';
import HomeHero from '@/components/home/HomeHero';
import HomeToolsOverview from '@/components/home/HomeToolsOverview';
import HomeWorkflowAndFaq from '@/components/home/HomeWorkflowAndFaq';

export function meta() {
  return buildRouteMeta({
    title: 'RazTool — Private Browser Tools for Photos, PDFs, Audio & Video',
    description:
      '57 local browser tools for photos, PDFs, audio, video, icons, and QR codes: PNG to JPG/WebP, PDF sign/compress/resize/flatten/extract, Passport Crop, Background Remover & Audio/Video editors.',
    keywords: [
      'online media tools',
      'png to jpg',
      'jpg to png',
      'image to pdf',
      'jpg to pdf',
      'pdf to image',
      'pdf to jpg',
      'sign pdf',
      'compress pdf',
      'watermark pdf',
      'crop pdf',
      'background remover',
      'passport size photo maker',
      'qr code generator',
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
