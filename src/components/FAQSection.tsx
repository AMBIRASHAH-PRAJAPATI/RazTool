import React from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

interface FAQItem {
  question: string;
  answer: string;
}

interface FAQSectionProps {
  title?: string;
  items: FAQItem[];
  compact?: boolean;
}

const FAQSection: React.FC<FAQSectionProps> = ({ title, items, compact = false }) => {
  const accordion = (
    <div className="bg-card rounded-lg border border-border overflow-hidden">
      <Accordion type="single" collapsible className="w-full">
        {items.map((item, index) => (
          <AccordionItem
            key={index}
            value={`item-${index}`}
            className="border-b border-border last:border-b-0"
          >
            <AccordionTrigger className="text-left py-4 px-5 hover:bg-secondary/50 transition-colors">
              <span className="font-semibold text-sm sm:text-base text-foreground pr-4">
                {item.question}
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-5 pb-4">
              <p className="text-sm text-muted-foreground leading-relaxed">
                {item.answer}
              </p>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );

  if (compact) return accordion;

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10">
      <div className="max-w-4xl mx-auto">
        {title && (
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground mb-8">
            {title}
          </h2>
        )}
        {accordion}
      </div>
    </section>
  );
};

export default FAQSection;
