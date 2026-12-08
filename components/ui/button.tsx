import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from './utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:scale-[0.99]',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-on-primary shadow-sm hover:bg-primary-container',
        secondary:
          'bg-surface-container-high text-on-surface hover:bg-surface-container-highest',
        outline:
          'border border-outline-variant/60 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low',
        ghost:
          'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
        destructive:
          'bg-error text-on-error shadow-sm hover:bg-[#93000a]',
      },
      size: {
        xs: 'min-h-[36px] px-3 py-1.5 text-xs rounded-lg',
        compact: 'min-h-[40px] px-3.5 py-2 text-xs rounded-xl',
        nav: 'min-h-[44px] px-4 py-2.5 text-[13px] rounded-xl',
        default: 'min-h-[48px] px-5 py-2.5 text-sm rounded-xl',
        sm: 'min-h-[48px] px-4 py-2 text-xs rounded-xl',
        lg: 'min-h-[52px] px-6 py-3 text-base rounded-xl',
        icon: 'h-10 w-10 p-0 rounded-xl',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      type = 'button',
      loading = false,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={Boolean(disabled || loading)}
        aria-busy={loading || undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
        ) : null}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
