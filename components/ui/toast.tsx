import React from 'react';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { cn } from './utils';

export type ToastVariant = 'info' | 'success' | 'your-turn' | 'error';

export interface ToastProps {
  variant?: ToastVariant;
  title: string;
  description?: string;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; icon: React.ComponentType<{ className?: string }> }
> = {
  info: {
    container: 'border-slate-300 bg-white text-slate-900',
    icon: Info,
  },
  success: {
    container: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]',
    icon: CheckCircle2,
  },
  'your-turn': {
    // Amber reserved strictly for serving / your-turn
    container: 'border-[#D97706] bg-[#FFFBEB] text-[#78350F]',
    icon: BellRing,
  },
  error: {
    container: 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]',
    icon: AlertCircle,
  },
};

export function Toast({
  variant = 'info',
  title,
  description,
  onDismiss,
  className,
}: ToastProps) {
  const style = VARIANT_STYLES[variant];
  const Icon = style.icon;

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'flex items-start justify-between gap-3 rounded-xl border p-4',
        style.container,
        className,
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="space-y-0.5 min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          {description ? (
            <p className="text-xs leading-relaxed opacity-90">{description}</p>
          ) : null}
        </div>
      </div>

      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="inline-flex min-h-[48px] min-w-[48px] -my-2 -mr-2 items-center justify-center rounded-xl hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] shrink-0 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
