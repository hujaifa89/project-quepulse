import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';
import { cn } from './utils';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  printableContent?: boolean;
  topAccent?: boolean;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  printableContent = false,
  topAccent = true,
}: DialogProps) {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-on-surface/50 backdrop-blur-xs p-4',
        printableContent &&
          'print:static print:inset-auto print:block print:bg-transparent print:backdrop-blur-none print:p-0',
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={cn(
          'relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl border border-outline-variant/30 bg-surface-container-lowest shadow-2xl',
          printableContent &&
            'print:max-h-none print:overflow-visible print:max-w-none print:w-auto print:border-0 print:shadow-none print:p-0 print:bg-transparent',
          className,
        )}
      >
        {topAccent ? (
          <div
            aria-hidden="true"
            className={cn(
              'h-1.5 w-full bg-primary-container',
              printableContent && 'print:hidden',
            )}
          />
        ) : null}

        <div
          className={cn(
            'p-6 space-y-5',
            printableContent && 'print:p-0 print:space-y-0',
          )}
        >
          <div
            className={cn(
              'flex items-start justify-between gap-4',
              printableContent && 'print:hidden',
            )}
          >
            <div className="space-y-1">
              <h2
                id={titleId}
                className="font-display text-lg font-bold text-on-surface"
              >
                {title}
              </h2>
              {description ? (
                <p id={descId} className="text-sm text-on-surface-variant">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div>{children}</div>

          {footer ? (
            <div
              className={cn(
                'flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant/25 pt-4',
                printableContent && 'print:hidden',
              )}
            >
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
