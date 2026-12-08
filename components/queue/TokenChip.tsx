import React from 'react';
import { toBanglaDigits, type EstimateLocale } from '../../lib/domain';
import { cn } from '../ui/utils';
import { useLanguage } from '../../features/i18n/LanguageContext';

export interface TokenChipProps {
  tokenNumber: number;
  variant?: 'default' | 'primary' | 'serving' | 'your-turn';
  locale?: EstimateLocale;
  className?: string;
}

const VARIANT_CLASSES: Record<NonNullable<TokenChipProps['variant']>, string> = {
  default: 'border-slate-300 bg-slate-100 text-slate-900',
  primary: 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]',
  // Amber reserved exclusively for serving / your-turn
  serving: 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]',
  'your-turn': 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]',
};

export function TokenChip({
  tokenNumber,
  variant = 'default',
  locale,
  className,
}: TokenChipProps) {
  const { locale: ctxLocale } = useLanguage();
  const activeLocale = locale ?? ctxLocale;
  const formatted =
    activeLocale === 'bn' ? `#${toBanglaDigits(tokenNumber)}` : `#${tokenNumber}`;

  return (
    <span
      className={cn(
        'inline-flex min-w-[3.25rem] items-center justify-center rounded-xl border px-3 py-1.5 font-mono text-base font-bold tabular-nums whitespace-nowrap shrink-0',
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {formatted}
    </span>
  );
}
