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
    <div className="border-y border-border-subtle">
      <Accordion type="single" collapsible className="w-full">
        {items.map((item, index) => (
          <AccordionItem
            key={index}
            value={`item-${index}`}
            className="border-b border-border-subtle last:border-b-0"
          >
            <AccordionTrigger className="py-4 px-1 hover:text-primary-ink transition-colors">
              <span className="font-semibold text-sm sm:text-base text-foreground pr-4">
                {item.question}
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-1 pb-5">
              <p className="text-sm text-foreground-secondary leading-relaxed max-w-2xl">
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
