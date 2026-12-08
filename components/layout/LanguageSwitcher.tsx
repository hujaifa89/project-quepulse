import React from 'react';
import { Globe } from 'lucide-react';
import { cn } from '../ui/utils';
import { useLanguage, type AppLocale } from '../../features/i18n/LanguageContext';

export interface LanguageSwitcherProps {
  /**
   * Optional controlled overrides (used when a screen like PublicTokenScreen
   * is mounted standalone outside LanguageProvider in unit tests).
   */
  locale?: AppLocale;
  onChangeLocale?: (next: AppLocale) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Clean EN / বাংলা top-bar language toggle.
 * Clicking EN displays the entire interface strictly in English;
 * clicking বাংলা displays the entire interface strictly in Bangla.
 */
export function LanguageSwitcher({
  locale: controlledLocale,
  onChangeLocale,
  compact = false,
  className,
}: LanguageSwitcherProps) {
  const ctx = useLanguage();
  const activeLocale = controlledLocale ?? ctx.locale;
  const handleSelect = onChangeLocale ?? ctx.setLocale;

  return (
    <div
      role="group"
      aria-label="Language toggle"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-outline-variant/45 bg-surface-container-low p-1 shrink-0',
        compact ? 'h-10' : 'h-11',
        className,
      )}
    >
      {!compact ? (
        <Globe
          className="ml-2 mr-1 hidden sm:block h-3.5 w-3.5 text-primary shrink-0"
          aria-hidden="true"
        />
      ) : null}
      <button
        type="button"
        aria-pressed={activeLocale === 'en'}
        onClick={() => handleSelect('en')}
        className={cn(
          'inline-flex h-full items-center justify-center rounded-lg text-xs font-bold leading-none whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          compact ? 'px-2.5 sm:px-3' : 'px-3 sm:px-3.5',
          activeLocale === 'en'
            ? 'bg-primary text-on-primary shadow-xs'
            : 'text-on-surface-variant hover:text-on-surface',
        )}
      >
        EN
      </button>
      <button
        type="button"
        aria-pressed={activeLocale === 'bn'}
        onClick={() => handleSelect('bn')}
        className={cn(
          'inline-flex h-full items-center justify-center rounded-lg font-bengali text-xs font-bold leading-none whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          compact ? 'px-2.5 sm:px-3' : 'px-3 sm:px-3.5',
          activeLocale === 'bn'
            ? 'bg-primary text-on-primary shadow-xs'
            : 'text-on-surface-variant hover:text-on-surface',
        )}
      >
        বাংলা
      </button>
    </div>
  );
}
