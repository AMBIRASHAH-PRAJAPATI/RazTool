import { buildRouteMeta } from '@/lib/seo';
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
  return (
    <div className="w-full">
      <HomeHero />
      <HomeToolsOverview />
      <HomeWorkflowAndFaq />
    </div>
  );
}
