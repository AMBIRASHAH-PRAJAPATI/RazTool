import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface FeatureTileProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
}

const FeatureTile: React.FC<FeatureTileProps> = ({ icon: Icon, title, subtitle }) => {
  return (
    <div className="bg-card border border-border rounded-lg p-6 space-y-3">
      <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="font-display text-lg font-bold text-foreground">
        {title}
      </h3>
      <p className="text-sm text-muted-foreground leading-relaxed">
        {subtitle}
      </p>
    </div>
  );
};

export default FeatureTile;
