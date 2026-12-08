import * as React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from './utils';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', id, label, hint, error, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;
    const describedBy =
      [errorId, hintId].filter(Boolean).join(' ') || undefined;

    const inputElement = (
      <input
        ref={ref}
        id={inputId}
        type={type}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'flex min-h-[48px] w-full rounded-xl border bg-surface-container-highest/60 px-4 py-2.5 text-sm text-on-surface placeholder:text-outline transition-all focus-visible:bg-surface-container-lowest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-surface-container disabled:text-on-surface-variant',
          error
            ? 'border-error bg-error-container/30 focus-visible:ring-error'
            : 'border-outline-variant/40 focus-visible:border-primary',
          className,
        )}
        {...props}
      />
    );

    if (!label && !hint && !error) {
      return inputElement;
    }

    return (
      <div className="space-y-1.5">
        {label ? (
          <label
            htmlFor={inputId}
            className="block text-sm font-semibold text-on-surface"
          >
            {label}
          </label>
        ) : null}
        {inputElement}
        {hint && !error ? (
          <p id={hintId} className="text-xs text-on-surface-variant">
            {hint}
          </p>
        ) : null}
        {error ? (
          <p
            id={errorId}
            role="alert"
            className="flex items-center gap-1.5 text-xs font-semibold text-error"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    );
  },
);
Input.displayName = 'Input';
