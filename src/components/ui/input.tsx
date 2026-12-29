import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, invalid, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      aria-invalid={invalid || undefined}
      className={cn(
        'w-full min-h-[44px] px-3.5 radius-token border text-sm transition-colors duration-150',
        'bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]',
        'hover:border-[var(--text-muted)] disabled:cursor-not-allowed disabled:opacity-60',
        invalid ? 'border-[var(--status-danger)]' : 'border-[var(--border-hairline)]',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';
