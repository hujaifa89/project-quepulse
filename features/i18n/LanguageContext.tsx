import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { toBanglaDigits, type EstimateLocale } from '../../lib/domain';

export type AppLocale = EstimateLocale;

const STORAGE_KEY = 'qp_locale';

export interface LanguageContextValue {
  locale: AppLocale;
  isBn: boolean;
  hasProvider: boolean;
  setLocale: (next: AppLocale) => void;
  toggleLocale: () => void;
  t: (en: string, bn: string) => string;
  n: (value: number | string) => string;
}

const defaultTranslate = (en: string, _bn: string) => en;
const defaultNum = (value: number | string) => String(value);

const LanguageContext = createContext<LanguageContextValue>({
  locale: 'en',
  isBn: false,
  hasProvider: false,
  setLocale: () => undefined,
  toggleLocale: () => undefined,
  t: defaultTranslate,
  n: defaultNum,
});

function readStoredLocale(): AppLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'bn' || raw === 'en') return raw;
  } catch {
    // Ignore storage access restrictions
  }
  return 'en';
}

export interface LanguageProviderProps {
  children: React.ReactNode;
  initialLocale?: AppLocale;
}

export function LanguageProvider({
  children,
  initialLocale,
}: LanguageProviderProps) {
  const [locale, setLocaleState] = useState<AppLocale>(
    () => initialLocale ?? readStoredLocale(),
  );

  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: AppLocale = prev === 'en' ? 'bn' : 'en';
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Ignore storage write errors
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = locale;
    document.documentElement.classList.toggle('font-bengali', locale === 'bn');
  }, [locale]);

  const value = useMemo<LanguageContextValue>(() => {
    const isBn = locale === 'bn';
    return {
      locale,
      isBn,
      hasProvider: true,
      setLocale,
      toggleLocale,
      t: (en: string, bn: string) => (isBn ? bn : en),
      n: (val: number | string) => (isBn ? toBanglaDigits(val) : String(val)),
    };
  }, [locale, setLocale, toggleLocale]);

  return (
    <LanguageContext.Provider value={value}>
      <div className={locale === 'bn' ? 'font-bengali' : undefined}>
        {children}
      </div>
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
