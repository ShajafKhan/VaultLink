import { type ButtonHTMLAttributes, forwardRef } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'btn-transition inline-flex items-center justify-center gap-2 whitespace-nowrap radius-token text-sm font-medium shrink-0 disabled:pointer-events-none disabled:opacity-55 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--accent-primary)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] active:bg-[var(--accent-active)]',
        secondary:
          'bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:border-[var(--text-muted)]',
        outline:
          'bg-transparent text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] hover:border-[var(--text-muted)]',
        ghost:
          'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
        destructive:
          'bg-[var(--status-danger)] text-[oklch(0.98_0.005_25)] hover:opacity-92',
        link: 'bg-transparent text-[var(--accent-primary)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2',
        sm: 'min-h-[44px] px-3 text-xs',
        lg: 'min-h-[48px] px-6 text-sm font-semibold',
        icon: 'min-w-[44px] min-h-[44px] p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
);
Button.displayName = 'Button';

export { buttonVariants };
