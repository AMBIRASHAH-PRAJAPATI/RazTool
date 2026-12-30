import { buildRouteMeta, SITE_URL } from '@/lib/seo';
import { getCatalogSeoKeywords, getRegistrySummary } from '@/data/toolsCatalog';
import homeData from '@/data/homeData.json';
import HomeHero from '@/components/home/HomeHero';
import HomeToolsOverview from '@/components/home/HomeToolsOverview';
import HomeWorkflowAndFaq from '@/components/home/HomeWorkflowAndFaq';

export function meta() {
  const { localCount } = getRegistrySummary();
  return buildRouteMeta({
    title: 'RazWebTools — Free Browser PDF Editor, Image, Audio & Video Tools',
    description: `${localCount} local browser tools including a private PDF editor (sign, compress, merge, split, redact, compare), PDF to Word, Word & Excel converters, OCR, Background Remover, Passport Crop & Audio/Video editors.`,
    keywords: getCatalogSeoKeywords([
      'online media tools',
      'pdf editor',
      'free pdf editor',
      'qr',
      'qr code',
      'pdf se word',
      'word se pdf',
      'image se pdf',
      'pdf size kam',
      'photo ka size kam',
      'background hatao',
      'video se mp3',
    ]),
    path: '/',
  });
}

export default function HomePage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'RazWebTools',
        url: `${SITE_URL}/`,
        logo: `${SITE_URL}/icon-512.png`,
      },
      {
        '@type': 'WebSite',
        name: 'RazWebTools',
        alternateName: ['Raz Web Tools', 'razwebtools.pages.dev'],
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
