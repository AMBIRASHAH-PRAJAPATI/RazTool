import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-semibold transition-[background-color,border-color,color,transform,opacity] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg:not([class*="size-"])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 aria-invalid:border-destructive',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground border border-transparent hover:bg-primary-hover',
        destructive:
          'bg-destructive text-destructive-foreground border border-transparent hover:brightness-95 focus-visible:outline-destructive',
        outline:
          'border border-border-control bg-card text-foreground hover:border-border-strong hover:bg-surface-subtle',
        secondary:
          'bg-secondary text-secondary-foreground border border-transparent hover:bg-border-subtle',
        ghost:
          'text-foreground-secondary hover:bg-secondary hover:text-foreground',
        link: 'text-primary-ink underline-offset-4 hover:underline active:scale-100',
      },
      size: {
        default: 'min-h-[44px] md:min-h-[40px] md:h-10 px-4 py-2 has-[>svg]:px-3.5',
        sm: 'min-h-[44px] md:min-h-[36px] md:h-9 rounded-md gap-1.5 px-3 text-xs has-[>svg]:px-2.5',
        lg: 'min-h-[48px] h-12 rounded-md px-6 text-sm has-[>svg]:px-5',
        icon: 'min-h-[44px] min-w-[44px] md:min-h-[40px] md:min-w-[40px] md:size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ComponentProps<'button'>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {children}
      </Slot>
    );
  }

  return (
    <button
      data-slot="button"
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {loading && <Spinner size="sm" />}
      {children}
    </button>
  );
}

export { Button, buttonVariants };
