import { buildRouteMeta, SITE_URL } from '@/lib/seo';
import homeData from '@/data/homeData.json';
import HomeHero from '@/components/home/HomeHero';
import HomeToolsOverview from '@/components/home/HomeToolsOverview';
import HomeWorkflowAndFaq from '@/components/home/HomeWorkflowAndFaq';

export function meta() {
  return buildRouteMeta({
    title: 'RazTool — Useful Media Tools & Browser Utilities',
    description:
      'Privacy-first browser media tools for cutting, converting, compressing, and inspecting audio, video, and images.',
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
