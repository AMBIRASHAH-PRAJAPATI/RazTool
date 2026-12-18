import FeatureTile from './FeatureTile';
import {
  Settings,
  FileText,
  Download,
  Gauge,
  Monitor,
  Smartphone
} from 'lucide-react';
import type { PropsWithChildren } from 'react';

export interface FeatureItem {
  icon: typeof Settings;
  title: string;
  subtitle: string;
}

const DEFAULT_YOUTUBE_FEATURES: FeatureItem[] = [
  {
    icon: Settings,
    title: 'Format Flexibility',
    subtitle: 'Save public media as H.264 + AAC MP4, WebM, raw video-only, or 192kbps MP3 audio.',
  },
  {
    icon: FileText,
    title: 'Resolution Options',
    subtitle: 'Inspect available video resolutions from 144p up to 1080p60+ alongside audio bitrates.',
  },
  {
    icon: Download,
    title: 'Direct & Stateless',
    subtitle: 'Temporary muxing files are removed immediately after download completes or aborts.',
  },
  {
    icon: Gauge,
    title: 'Cached Lookups',
    subtitle: 'In-memory VideoInfo caching cuts duplicate lookups so downloads start faster.',
  },
  {
    icon: Monitor,
    title: 'No Sign-Up Required',
    subtitle: 'Use any supported tool directly in your browser without creating an account.',
  },
  {
    icon: Smartphone,
    title: 'Responsive Workspace',
    subtitle: 'Consistent layouts across desktop, tablet, and mobile browsers.',
  },
];

interface FeaturesSectionProps extends PropsWithChildren {
  items?: FeatureItem[];
}

const FeaturesSection = ({ children, items = DEFAULT_YOUTUBE_FEATURES }: FeaturesSectionProps) => {
  return (
    <section className="py-12 px-4 sm:px-6 lg:px-10" id="about">
      <div className="max-w-5xl mx-auto">
        {children}
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground my-8">
          Key Capabilities
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((feature, index) => (
            <FeatureTile
              key={index}
              icon={feature.icon}
              title={feature.title}
              subtitle={feature.subtitle}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default FeaturesSection;
