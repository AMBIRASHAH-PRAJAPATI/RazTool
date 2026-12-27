import { buildRouteMeta, SITE_URL } from '@/lib/seo';
import { getRegistrySummary } from '@/data/toolsCatalog';
import homeData from '@/data/homeData.json';
import HomeHero from '@/components/home/HomeHero';
import HomeToolsOverview from '@/components/home/HomeToolsOverview';
import HomeWorkflowAndFaq from '@/components/home/HomeWorkflowAndFaq';

export function meta() {
  const { localCount } = getRegistrySummary();
  return buildRouteMeta({
    title: 'RazTool — Private Browser Tools for PDF, Office, Image, Audio & Video',
    description: `${localCount} local browser tools for PDF sign/compress/redact/compare, Word & Excel converters, OCR, Background Remover, Passport Crop, App Icons, QR & Audio/Video editors.`,
    keywords: [
      'online media tools',
      'png to jpg',
      'jpg to png',
      'image to pdf',
      'word to pdf',
      'pdf to word',
      'excel to csv',
      'csv to json',
      'ocr online',
      'pdf to image',
      'sign pdf',
      'redact pdf',
      'compare pdf',
      'protect pdf',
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
