import React from 'react';
import { useLanguage } from '../../features/i18n/LanguageContext';
import { cn } from '../ui/utils';

export interface QueuePulseLogoProps {
  subtitle?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Clinical Clarity brand mark for QueuePulse (inline SVG — zero external image dependencies).
 * Displays subtitle strictly in the currently selected language (EN or বাংলা).
 */
export function QueuePulseLogo({
  subtitle,
  compact = false,
  className,
}: QueuePulseLogoProps) {
  const { isBn, t } = useLanguage();
  const resolvedSubtitle =
    subtitle ?? t('Chamber Queue System', 'চেম্বার কিউ সিস্টেম');

  return (
    <div className={cn('inline-flex items-center gap-2.5 min-w-0', className)}>
      <div
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-on-primary shadow-sm"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="h-5 w-5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 12h3.5l2.2-5.5 3.6 11 2.4-5.5H21" />
        </svg>
      </div>
      <div className="min-w-0 leading-tight">
        <span className="block font-display text-lg font-extrabold tracking-tight text-primary truncate">
          QueuePulse
        </span>
        {!compact && resolvedSubtitle ? (
          <span
            className={cn(
              'block text-[11px] font-semibold text-on-surface-variant truncate',
              isBn && 'font-bengali',
            )}
          >
            {resolvedSubtitle}
          </span>
        ) : null}
      </div>
    </div>
  );
}
