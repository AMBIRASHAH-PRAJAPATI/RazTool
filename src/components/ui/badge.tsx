import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-[5px] border px-2 py-0.5 text-[11px] font-mono font-medium w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1.5 [&>svg]:pointer-events-none transition-colors overflow-hidden tabular-nums',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary-soft text-primary-ink',
        secondary: 'border-border-subtle bg-surface-subtle text-foreground-secondary',
        success: 'border-transparent bg-success-soft text-success-ink',
        warning: 'border-transparent bg-warning-soft text-warning-ink',
        info: 'border-transparent bg-info-soft text-info-ink',
        destructive: 'border-transparent bg-destructive-soft text-destructive-ink',
        outline: 'border-border bg-card text-foreground-secondary',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  }
);

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'span';

  return (
    <Comp
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
