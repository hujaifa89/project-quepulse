import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BellOff,
  Building2,
  CheckCircle2,
  Clock,
  Coffee,
  Footprints,
  Hourglass,
  Info,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Ticket,
  Users,
  WifiOff,
} from 'lucide-react';
import { LanguageSwitcher } from '../../components/layout/LanguageSwitcher';
import { ConnectionBadge } from '../../components/queue/ConnectionBadge';
import { WaitRangeReadout } from '../../components/queue/WaitRangeReadout';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import {
  apiClient,
  ApiClientError,
  type QueuePulseApiClient,
} from '../../lib/api-client';
import {
  PUBLIC_PROJECTION_KEYS,
  PublicCodeParamSchema,
  PublicTokenStatusFoundSchema,
  type PublicTokenStatusFound,
} from '../../lib/contracts/public';
import {
  ESTIMATE_MESSAGES,
  toBanglaDigits,
  type EstimateLocale,
} from '../../lib/domain';
import { useLanguage } from '../i18n/LanguageContext';
import { extractPublicCodeInput } from '../navigation/router';
import { useQueueLive } from '../queue/useQueueLive';

export interface PublicTokenScreenProps {
  code?: string;
  onNavigate: (path: string) => void;
  initialData?: PublicTokenStatusFound | null;
  initialNotFound?: boolean;
  client?: Pick<QueuePulseApiClient, 'getPublicTokenStatus'>;
  realtimeDisabled?: boolean;
  loadSupabaseClient?: () => Promise<SupabaseClient>;
}

const SESSION_LABELS: Record<
  EstimateLocale,
  Record<PublicTokenStatusFound['session_status'], string>
> = {
  en: { open: 'Queue Open', paused: 'Paused', closed: 'Closed' },
  bn: { open: 'সিরিয়াল চালু', paused: 'বিরতি চলছে', closed: 'সেশন শেষ' },
};

const TOKEN_LABELS: Record<
  EstimateLocale,
  Record<PublicTokenStatusFound['token_status'], string>
> = {
  en: {
    waiting: 'Waiting',
    serving: 'Now Serving',
    completed: 'Completed',
    skipped: 'Skipped',
    cancelled: 'Cancelled',
  },
  bn: {
    waiting: 'অপেক্ষমাণ',
    serving: 'এখন চলছে',
    completed: 'সম্পন্ন',
    skipped: 'ডাকা হয়েছিল',
    cancelled: 'বাতিল',
  },
};

function formatNum(value: number, locale: EstimateLocale): string {
  return locale === 'bn' ? toBanglaDigits(value) : String(value);
}

/**
 * Deterministic timestamp formatting across SSR (Node) and browser hydration.
 */
function formatSnapshotTime(
  isoTime: string,
  locale: EstimateLocale,
): string | null {
  const ms = Date.parse(isoTime);
  if (!Number.isFinite(ms)) return null;
  try {
    return new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: 'Asia/Dhaka',
    }).format(new Date(ms));
  } catch {
    return isoTime;
  }
}

function triggerNearTurnFeedback(): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      navigator.vibrate([180, 90, 180]);
    } catch {
      // Ignore browser vibration restrictions
    }
  }
  if (typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 660;
        gain.gain.value = 0.08;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.18);
      } catch {
        // Ignore audio autoplay restrictions
      }
    }
  }
}

/**
 * Defense-in-depth client projection whitelist: strips any unapproved fields
 * so only the 16 PUBLIC_PROJECTION_KEYS ever enter React state or DOM.
 */
export function sanitizePublicProjection(
  raw: PublicTokenStatusFound | Record<string, unknown> | null | undefined,
): PublicTokenStatusFound | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const picked: Record<string, unknown> = {};
  for (const key of PUBLIC_PROJECTION_KEYS) {
    if (key in raw) {
      picked[key] = (raw as Record<string, unknown>)[key];
    }
  }
  const parsed = PublicTokenStatusFoundSchema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

export function PublicTokenScreen({
  code,
  onNavigate,
  initialData = null,
  initialNotFound = false,
  client = apiClient,
  realtimeDisabled = false,
  loadSupabaseClient,
}: PublicTokenScreenProps) {
  const safeInitialData = useMemo(
    () => sanitizePublicProjection(initialData),
    [initialData],
  );
  const parsedCode = useMemo(
    () => (code ? PublicCodeParamSchema.safeParse({ code }) : null),
    [code],
  );
  const validCode = parsedCode?.success ? parsedCode.data.code : null;
  const syntaxInvalidNotFound =
    Boolean(code) && parsedCode !== null && !parsedCode.success;

  const langCtx = useLanguage();
  const [localLocale, setLocalLocale] = useState<EstimateLocale>('en');
  const locale: EstimateLocale = langCtx.hasProvider
    ? langCtx.locale
    : localLocale;
  const setLocale = langCtx.hasProvider ? langCtx.setLocale : setLocalLocale;

  useEffect(() => {
    if (langCtx.hasProvider || typeof document === 'undefined') return;
    document.documentElement.lang = locale;
    document.documentElement.classList.toggle('font-bengali', locale === 'bn');
  }, [langCtx.hasProvider, locale]);

  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [lookupValue, setLookupValue] = useState(code ?? '');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | undefined>(undefined);
  const [refreshSpin, setRefreshSpin] = useState(false);
  const notifiedKeyRef = useRef<string | null>(null);

  // Enforce <meta name="robots" content="noindex, nofollow" /> on /q/*
  useEffect(() => {
    if (!code || typeof document === 'undefined') return;
    const existing = document.querySelector('meta[name="robots"]');
    const prevContent = existing?.getAttribute('content') ?? null;
    const meta = existing ?? document.createElement('meta');
    meta.setAttribute('name', 'robots');
    meta.setAttribute('content', 'noindex, nofollow');
    if (!existing) {
      document.head.appendChild(meta);
    }
    return () => {
      if (!existing && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      } else if (existing && prevContent !== null) {
        existing.setAttribute('content', prevContent);
      } else if (existing) {
        existing.removeAttribute('content');
      }
    };
  }, [code]);

  const fetchPublicProjection = useCallback(
    async (targetCode: string): Promise<PublicTokenStatusFound> => {
      const res = await client.getPublicTokenStatus(targetCode);
      const sanitized = sanitizePublicProjection(res);
      if (!sanitized) {
        throw new Error('Unexpected response format.');
      }
      return sanitized;
    },
    [client],
  );

  const isPublicNotFound = useCallback(
    (err: unknown) => err instanceof ApiClientError && err.code === 'NOT_FOUND',
    [],
  );

  const getProjectionVersion = useCallback(
    (projection: PublicTokenStatusFound) => projection.session_version,
    [],
  );

  const getProjectionUpdatedIso = useCallback(
    (projection: PublicTokenStatusFound) => projection.server_time,
    [],
  );

  const getProjectionChannel = useCallback(
    (projection: PublicTokenStatusFound) => projection.channel,
    [],
  );

  const isProjectionClosed = useCallback(
    (projection: PublicTokenStatusFound) =>
      projection.session_status === 'closed' ||
      projection.token_status === 'completed' ||
      projection.token_status === 'cancelled',
    [],
  );

  const live = useQueueLive<PublicTokenStatusFound>({
    resourceKey: validCode,
    fetcher: fetchPublicProjection,
    getVersion: getProjectionVersion,
    getChannel: getProjectionChannel,
    getUpdatedIso: getProjectionUpdatedIso,
    isClosed: isProjectionClosed,
    isNotFoundError: isPublicNotFound,
    initialData: safeInitialData,
    initialNotFound: initialNotFound || syntaxInvalidNotFound,
    realtimeDisabled,
    loadSupabaseClient,
  });

  const {
    data,
    loading,
    notFound,
    error: fetchError,
    connection,
    isOffline,
    isStale,
    lastUpdatedIso,
  } = live.state;

  // Keep client-side elapsed adjustment ticking smoothly when online & open
  useEffect(() => {
    if (
      !data ||
      isOffline ||
      isStale ||
      data.session_status !== 'open' ||
      data.token_status !== 'waiting'
    ) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [data, isOffline, isStale]);

  const isSessionPaused = data?.session_status === 'paused';
  const isServingMe =
    data?.token_status === 'serving' && data.session_status === 'open';
  const isYouAreNext =
    data !== null &&
    data.token_status === 'waiting' &&
    data.session_status === 'open' &&
    data.people_ahead === 0;
  const isNearTurn =
    data !== null &&
    data.token_status === 'waiting' &&
    data.session_status === 'open' &&
    data.people_ahead > 0 &&
    data.people_ahead <= data.near_turn_threshold;

  // Fire opt-in sound/vibration alert strictly ONCE per near-turn/serving state transition
  useEffect(() => {
    if (!alertsEnabled || !data) return;
    if (!isServingMe && !isYouAreNext && !isNearTurn) return;
    const alertKey = `${data.token_number}:${data.token_status}:${data.people_ahead}:${data.session_version}`;
    if (notifiedKeyRef.current === alertKey) {
      return;
    }
    notifiedKeyRef.current = alertKey;
    triggerNearTurnFeedback();
  }, [alertsEnabled, data, isServingMe, isYouAreNext, isNearTurn]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractPublicCodeInput(lookupValue);
    const parsed = PublicCodeParamSchema.safeParse({ code: extracted });
    if (!parsed.success) {
      setLookupError(
        locale === 'bn'
          ? 'সঠিক ৩২-অক্ষরের টোকেন কোড বা QR লিংক দিন।'
          : 'Enter a valid 32-character token code or /q/ link.',
      );
      return;
    }
    setLookupError(null);
    onNavigate(`/q/${parsed.data.code}`);
  };

  const handleManualRefresh = () => {
    setRefreshSpin(true);
    void live.refetch({ force: true }).finally(() => {
      window.setTimeout(() => setRefreshSpin(false), 450);
    });
  };

  // Code lookup landing page (/q without a token code)
  if (!code) {
    return (
      <main
        lang={locale}
        className={`min-h-[calc(100vh-64px)] bg-surface px-4 py-10 sm:px-6 ${
          locale === 'bn' ? 'font-bengali' : ''
        }`}
      >
        <div className="mx-auto max-w-xl space-y-4">
          {!langCtx.hasProvider ? (
            <div className="flex justify-end">
              <LanguageSwitcher
                compact
                locale={locale}
                onChangeLocale={setLocale}
              />
            </div>
          ) : null}
          <Card className="qp-clinical-shadow">
            <CardHeader className="border-b border-outline-variant/20">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-fixed/60 text-primary">
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <CardTitle>
                    {locale === 'bn'
                      ? 'লাইভ সিরিয়াল স্ট্যাটাস দেখুন'
                      : 'Check Live Token Status'}
                  </CardTitle>
                  <p className="text-xs font-semibold text-primary">
                    {locale === 'bn'
                      ? 'আপনার লাইভ সিরিয়াল ও আনুমানিক অপেক্ষার সময়'
                      : 'Live serial tracker & honest wait range'}
                  </p>
                </div>
              </div>
              <CardDescription className="pt-2">
                {locale === 'bn'
                  ? 'আপনার প্রিন্ট করা স্লিপের QR কোড স্ক্যান করুন অথবা নিচে ৩২-অক্ষরের কোড পেস্ট করুন।'
                  : 'Scan the QR code on your printed slip, or paste your 32-character slip code below.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <form onSubmit={handleLookupSubmit} className="space-y-4">
                <Input
                  id="public-code-input"
                  label={
                    locale === 'bn' ? 'স্লিপ কোড বা লিংক' : 'Slip Code or Link'
                  }
                  value={lookupValue}
                  onChange={(e) => setLookupValue(e.target.value)}
                  placeholder={
                    locale === 'bn'
                      ? 'যেমন: a1b2c3d4... অথবা /q/a1b2...'
                      : 'e.g. a1b2c3d4... or https://.../q/a1b2...'
                  }
                  autoComplete="off"
                  error={lookupError}
                />
                <Button type="submit" size="lg" className="w-full font-bold">
                  {locale === 'bn' ? 'আমার সিরিয়াল দেখুন' : 'View My Serial'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  }

  const badgeLabel = isOffline
    ? locale === 'bn'
      ? 'অফলাইন'
      : 'Offline'
    : connection === 'live'
      ? locale === 'bn'
        ? 'লাইভ'
        : 'Live'
      : connection === 'reconnecting'
        ? locale === 'bn'
          ? 'পুনরায় সংযোগ হচ্ছে'
          : 'Reconnecting'
        : locale === 'bn'
          ? 'স্বয়ংক্রিয় আপডেট'
          : 'Auto-refresh';

  const lastUpdatedLabel = lastUpdatedIso
    ? formatSnapshotTime(lastUpdatedIso, locale)
    : null;

  const showStaleBanner = Boolean(data) && (isOffline || isStale);
  const showPausedBanner =
    Boolean(data) &&
    isSessionPaused &&
    data!.token_status !== 'completed' &&
    data!.token_status !== 'cancelled';

  const elapsedServingMins =
    data?.serving_elapsed_seconds != null
      ? Math.max(1, Math.round(data.serving_elapsed_seconds / 60))
      : null;

  const avgConsultMins = data
    ? Math.max(
        1,
        Math.round(
          (data.avg_service_seconds ?? data.default_service_seconds) / 60,
        ),
      )
    : 7;

  const progressPct = (() => {
    if (!data || data.token_number <= 0) return 0;
    if (data.token_status === 'serving' || data.token_status === 'completed') {
      return 100;
    }
    const served = Math.max(0, data.serving_number ?? 0);
    return Math.min(96, Math.max(8, Math.round((served / data.token_number) * 100)));
  })();

  const heroStatusPill = (() => {
    if (!data) return null;
    if (showPausedBanner) {
      return {
        classes: 'bg-primary-container text-on-primary',
        dot: 'bg-white',
        text: locale === 'bn' ? 'ডাক্তার বিরতিতে আছেন' : 'Chamber on Break',
      };
    }
    if (isServingMe) {
      return {
        classes: 'bg-primary-container text-on-primary',
        dot: 'bg-white',
        text: locale === 'bn' ? 'আপনার ডাক পড়েছে' : 'Doctor Ready!',
      };
    }
    if (isYouAreNext || isNearTurn) {
      return {
        classes: 'bg-secondary-container text-on-secondary-fixed',
        dot: 'bg-on-secondary-fixed',
        text: locale === 'bn' ? 'আপনিই পরবর্তী' : 'Next in Line',
      };
    }
    if (data.token_status === 'completed') {
      return {
        classes: 'bg-primary/15 text-primary',
        dot: 'bg-primary',
        text: locale === 'bn' ? 'পরামর্শ সম্পন্ন' : 'Completed',
      };
    }
    if (data.token_status === 'skipped') {
      return {
        classes: 'bg-error-container text-on-error-container',
        dot: 'bg-error',
        text: locale === 'bn' ? 'সিরিয়াল স্কিপ হয়েছে' : 'Serial Skipped',
      };
    }
    if (data.token_status === 'cancelled') {
      return {
        classes: 'bg-error-container text-on-error-container',
        dot: 'bg-error',
        text: locale === 'bn' ? 'টোকেন বাতিল' : 'Token Cancelled',
      };
    }
    return {
      classes: 'bg-surface-container text-primary',
      dot: 'bg-primary',
      text: locale === 'bn' ? 'অপেক্ষমান' : 'Waiting in Queue',
    };
  })();

  return (
    <main
      lang={locale}
      className={`min-h-screen w-full bg-surface px-4 py-6 sm:px-6 md:py-10 ${
        locale === 'bn' ? 'font-bengali' : ''
      }`}
    >
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        {/* TOP HEADER / CLINIC META & LIVE PULSE */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary-container text-on-primary flex items-center justify-center shadow-sm shrink-0">
              <Stethoscope className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-on-surface tracking-tight leading-snug truncate">
                {data
                  ? data.org_name
                  : locale === 'bn'
                    ? 'কিউপালস লাইভ সিরিয়াল'
                    : 'QueuePulse Live Serial'}
              </h1>
              <p className="text-[11px] text-on-surface-variant truncate">
                {locale === 'bn'
                  ? 'লাইভ সিরিয়াল ট্র্যাকার • কোনো অ্যাপ প্রয়োজন নেই'
                  : 'QR Live Serial Tracker • Zero App Needed'}
              </p>
            </div>
          </div>

          {/* Live Connection Badge + Bilingual Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center px-2.5 py-1 rounded-full bg-surface-container-low shadow-2xs">
              <ConnectionBadge state={connection} label={badgeLabel} />
            </div>
            <LanguageSwitcher
              compact
              locale={locale}
              onChangeLocale={setLocale}
            />
          </div>
        </header>

        {/* Offline / Stale Data Banner */}
        {showStaleBanner ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-3 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-[#991B1B]"
          >
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-bold">
                {isOffline
                  ? locale === 'bn'
                    ? 'আপনি অফলাইনে আছেন — পুরনো তথ্য দেখানো হচ্ছে (স্টেল ডেটা)'
                    : 'Offline — showing last known queue data (stale)'
                  : locale === 'bn'
                    ? 'সর্বশেষ আপডেট পাওয়া যায়নি — পূর্বের সংরক্ষিত তথ্য দেখানো হচ্ছে'
                    : 'Connection interrupted — showing last known data (may be stale)'}
              </p>
              <p className="text-xs text-[#7F1D1D]">
                {locale === 'bn'
                  ? 'ইন্টারনেট সংযোগ ফিরে এলে স্বয়ংক্রিয়ভাবে লাইভ তথ্য আপডেট হবে।'
                  : 'Live updates will resume automatically as soon as your connection returns.'}
              </p>
            </div>
          </div>
        ) : null}

        {loading ? (
          <Card
            aria-label={
              locale === 'bn'
                ? 'লাইভ কিউ স্ট্যাটাস লোড হচ্ছে'
                : 'Loading live queue status'
            }
            aria-busy="true"
            role="status"
          >
            <CardHeader className="border-b border-outline-variant/20 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-7 w-24" />
              </div>
              <Skeleton className="h-6 w-32" />
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 border-b border-outline-variant/20 pb-6">
                <div className="col-span-2 sm:col-span-1 space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-10 w-24" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-9 w-20" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-9 w-16" />
                </div>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-4 w-full max-w-md" />
              </div>
              <span className="sr-only">
                {locale === 'bn'
                  ? 'সিরিয়াল তথ্য লোড হচ্ছে...'
                  : 'Loading live queue status...'}
              </span>
            </CardContent>
          </Card>
        ) : notFound ? (
          <Card className="qp-clinical-shadow">
            <CardHeader>
              <CardTitle>
                {locale === 'bn'
                  ? 'টোকেন লিংকটি পাওয়া যায়নি বা মেয়াদ শেষ'
                  : 'Queue Link Not Found or Expired'}
              </CardTitle>
              <CardDescription>
                {locale === 'bn'
                  ? 'আপনার স্লিপের QR কোডটি আবার স্ক্যান করুন অথবা রিসেপশনে যোগাযোগ করুন।'
                  : 'Please scan the QR code on your printed slip again or check with reception. Links expire 12 hours after a session closes.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" onClick={() => onNavigate('/q')}>
                {locale === 'bn' ? 'অন্য কোড দেখুন' : 'Enter Another Slip Code'}
              </Button>
            </CardContent>
          </Card>
        ) : data ? (
          <>
            {/* DYNAMIC LIVE ALERT BANNER (Matches S9 4-state screenshots) */}
            {showPausedBanner ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl p-4 bg-surface-container-highest text-on-surface shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-outline text-white flex items-center justify-center shrink-0">
                  <Coffee className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold text-on-surface">
                    {locale === 'bn'
                      ? 'সিরিয়াল সাময়িকভাবে বিরতিতে (ডাক্তার বিরতিতে আছেন)'
                      : 'Queue is paused (Doctor on a short break)'}
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    {ESTIMATE_MESSAGES[locale].session_paused}
                  </p>
                </div>
              </div>
            ) : isServingMe ? (
              <div
                role="status"
                aria-live="assertive"
                className="rounded-2xl p-5 bg-secondary-container text-on-secondary-fixed shadow-md flex items-start gap-4"
              >
                <div className="w-12 h-12 rounded-xl bg-on-secondary-fixed text-secondary-container flex items-center justify-center shrink-0">
                  <Megaphone className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-on-secondary-fixed text-secondary-container font-mono text-xs font-bold">
                      {locale === 'bn' ? 'এখন ডাকা হচ্ছে' : 'NOW CALLING'}
                    </span>
                    <span className="text-xs font-semibold text-on-secondary-fixed">
                      {locale === 'bn'
                        ? 'চেম্বারে প্রবেশ করুন'
                        : 'Proceed to consultation room'}
                    </span>
                  </div>
                  <h2 className="font-display text-lg sm:text-xl font-bold mt-1 text-on-secondary-fixed">
                    {locale === 'bn'
                      ? 'এখন আপনার পালা — অনুগ্রহ করে চেম্বারে প্রবেশ করুন।'
                      : 'Your turn now — please enter the chamber.'}
                  </h2>
                  <p className="text-xs sm:text-sm mt-1 text-on-secondary-fixed/90">
                    {ESTIMATE_MESSAGES[locale].serving_now}
                  </p>
                </div>
              </div>
            ) : isYouAreNext ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl p-4 bg-surface-container-high text-on-surface shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-secondary text-on-secondary flex items-center justify-center shrink-0">
                  <Footprints className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold text-on-surface">
                    {locale === 'bn'
                      ? 'এরপরই আপনার পালা! চেম্বারের সামনে প্রস্তুত থাকুন'
                      : "You're next! Get ready near Chamber Door"}
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    {ESTIMATE_MESSAGES[locale].near_turn_alert(0)}
                  </p>
                </div>
              </div>
            ) : isNearTurn ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl p-4 bg-surface-container-high text-on-surface shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-secondary text-on-secondary flex items-center justify-center shrink-0">
                  <Footprints className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold text-on-surface">
                    {locale === 'bn'
                      ? 'আপনার পালা প্রায় চলে এসেছে'
                      : 'Your turn is coming up soon'}
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    {ESTIMATE_MESSAGES[locale].near_turn_alert(data.people_ahead)}
                  </p>
                </div>
              </div>
            ) : data.token_status === 'waiting' &&
              data.session_status === 'closed' ? (
              <div
                role="status"
                className="rounded-2xl p-4 bg-error-container text-on-error-container shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-error text-on-error flex items-center justify-center shrink-0">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold">
                    {locale === 'bn' ? 'সেশন শেষ হয়েছে' : 'Queue session closed'}
                  </h2>
                  <p className="text-xs mt-0.5">
                    {ESTIMATE_MESSAGES[locale].session_closed}
                  </p>
                </div>
              </div>
            ) : data.token_status === 'skipped' ? (
              <div
                role="status"
                className="rounded-2xl p-4 bg-error-container text-on-error-container shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-error text-on-error flex items-center justify-center shrink-0">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold">
                    {locale === 'bn'
                      ? 'আপনার সিরিয়াল স্কিপ হয়েছে'
                      : 'Serial skipped'}
                  </h2>
                  <p className="text-xs mt-0.5">
                    {ESTIMATE_MESSAGES[locale].skipped}
                  </p>
                </div>
              </div>
            ) : data.token_status === 'cancelled' ? (
              <div
                role="status"
                className="rounded-2xl p-4 bg-error-container text-on-error-container shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-error text-on-error flex items-center justify-center shrink-0">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold">
                    {locale === 'bn' ? 'টোকেন বাতিল হয়েছে' : 'Token cancelled'}
                  </h2>
                  <p className="text-xs mt-0.5">
                    {ESTIMATE_MESSAGES[locale].cancelled}
                  </p>
                </div>
              </div>
            ) : data.token_status === 'completed' ? (
              <div
                role="status"
                className="rounded-2xl p-4 bg-primary-fixed/40 text-on-primary-fixed shadow-xs flex items-center gap-3.5"
              >
                <div className="w-11 h-11 rounded-xl bg-primary text-on-primary flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-bold">
                    {locale === 'bn'
                      ? 'দেখা সম্পন্ন হয়েছে'
                      : 'Consultation completed'}
                  </h2>
                  <p className="text-xs mt-0.5">
                    {ESTIMATE_MESSAGES[locale].completed}
                  </p>
                </div>
              </div>
            ) : null}

            {/* MAIN HERO CARD: PATIENT TOKEN DISPLAY */}
            <section className="rounded-2xl bg-surface-container-lowest p-6 md:p-8 shadow-sm border border-outline-variant/15 flex flex-col items-center text-center relative overflow-hidden">
              <div
                className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-surface-container-low pointer-events-none opacity-70"
                aria-hidden="true"
              />
              <div
                className="absolute -bottom-16 -left-16 w-44 h-44 rounded-full bg-primary-container opacity-5 pointer-events-none"
                aria-hidden="true"
              />

              <div className="relative z-10 flex flex-col items-center w-full">
                {/* Status Pill */}
                {heroStatusPill ? (
                  <div
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold shadow-2xs mb-3 ${heroStatusPill.classes}`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${heroStatusPill.dot}`}
                      aria-hidden="true"
                    />
                    <span>{heroStatusPill.text}</span>
                  </div>
                ) : null}

                <div className="text-xs sm:text-sm text-on-surface-variant tracking-wider uppercase flex items-center gap-1.5 font-medium">
                  <Ticket className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>
                    {locale === 'bn' ? 'আপনার সিরিয়াল নম্বর' : 'Your Token'}
                  </span>
                </div>

                {/* Giant Token Number */}
                <div className="my-2 py-1 flex items-baseline justify-center">
                  <span className="font-mono text-6xl sm:text-[64px] text-primary font-extrabold tracking-tight leading-none tabular-nums select-all">
                    {`#${formatNum(data.token_number, locale)}`}
                  </span>
                </div>

                {/* Privacy-Safe Session Micro-strip (Zero PII) */}
                <div className="w-full max-w-sm flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-surface-container-low text-on-surface-variant text-xs mt-1">
                  <span className="flex items-center gap-1.5 text-on-surface font-medium truncate">
                    <ShieldCheck
                      className="h-4 w-4 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {SESSION_LABELS[locale][data.session_status]}
                    </span>
                  </span>
                  <span className="font-mono text-xs tabular-nums shrink-0">
                    {TOKEN_LABELS[locale][data.token_status]} • v
                    {formatNum(data.session_version, locale)}
                  </span>
                </div>
              </div>
            </section>

            {/* DUAL PROMINENT GLANCEABLE METRICS */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Metric 1: NOW SERVING (Amber Focus Card) */}
              <div className="rounded-2xl p-5 bg-surface-container-lowest shadow-sm border border-outline-variant/15 flex flex-col justify-between relative overflow-hidden">
                <div
                  className="absolute top-0 right-0 w-24 h-24 bg-secondary-container/10 rounded-bl-full pointer-events-none"
                  aria-hidden="true"
                />

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-secondary-container text-on-secondary-fixed flex items-center justify-center shrink-0">
                      <Stethoscope className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-xs text-[#7C3F00] font-bold uppercase tracking-wider">
                        {locale === 'bn' ? 'এখন চলছে' : 'Now Serving'}
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        {locale === 'bn'
                          ? 'বর্তমানে ভেতরে আছেন'
                          : 'Inside consultation room'}
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-fixed font-mono text-[11px] font-bold shrink-0">
                    {locale === 'bn' ? 'চেম্বার' : 'In Room'}
                  </span>
                </div>

                <div className="my-4 flex items-center justify-between gap-2">
                  <div className="font-mono text-5xl text-[#7C3F00] font-bold tracking-tight tabular-nums leading-none">
                    {data.serving_number !== null
                      ? `#${formatNum(data.serving_number, locale)}`
                      : '—'}
                  </div>
                  {elapsedServingMins !== null ? (
                    <div className="text-right">
                      <div className="font-mono text-base text-on-surface font-semibold tabular-nums">
                        {formatNum(elapsedServingMins, locale)}{' '}
                        {locale === 'bn' ? 'মিনিট' : 'min'}
                      </div>
                      <span className="text-[11px] text-on-surface-variant">
                        {locale === 'bn' ? 'বর্তমান সময়কাল' : 'In room duration'}
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className="pt-2 flex items-center gap-1.5 text-on-surface-variant text-xs">
                  <ArrowRight
                    className="h-3.5 w-3.5 text-[#7C3F00] shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {locale === 'bn'
                      ? 'ক্রমানুসারে রোগী ডাকা হচ্ছে'
                      : 'Calling patients sequentially'}
                  </span>
                </div>
              </div>

              {/* Metric 2: PATIENTS AHEAD */}
              <div className="rounded-2xl p-5 bg-surface-container-lowest shadow-sm border border-outline-variant/15 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-surface-container-high text-primary flex items-center justify-center shrink-0">
                      <Users className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-xs text-on-surface font-bold uppercase tracking-wider">
                        {locale === 'bn' ? 'সামনে আছেন' : 'Patients Ahead'}
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        {locale === 'bn'
                          ? 'আপনার আগের রোগী সংখ্যা'
                          : 'Waiting ahead of you'}
                      </p>
                    </div>
                  </div>
                  <span
                    className="w-3 h-3 rounded-full bg-primary-fixed-dim shrink-0"
                    aria-hidden="true"
                  />
                </div>

                <div className="my-4 flex items-baseline gap-3">
                  <div className="font-mono text-5xl text-on-surface font-bold tracking-tight tabular-nums leading-none">
                    {formatNum(data.people_ahead, locale)}
                  </div>
                  <div className="text-sm text-on-surface-variant leading-snug">
                    <span className="font-semibold text-on-surface block">
                      {ESTIMATE_MESSAGES[locale].people_ahead(data.people_ahead)}
                    </span>
                    <span className="text-xs text-on-surface-variant">
                      {locale === 'bn'
                        ? 'আপনার সিরিয়ালের আগে'
                        : 'Ahead of your serial'}
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex items-center gap-1.5 text-on-surface-variant text-xs">
                  <Clock
                    className="h-3.5 w-3.5 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">
                    {locale === 'bn'
                      ? `প্রতি রোগী গড়ে ~${formatNum(avgConsultMins, locale)} মিনিট`
                      : `Avg. ~${avgConsultMins} mins per consultation`}
                  </span>
                </div>
              </div>
            </section>

            {/* LIVE DYNAMIC WAIT ESTIMATE CARD */}
            <section className="rounded-2xl bg-surface-container-lowest p-5 sm:p-6 shadow-sm border border-outline-variant/15 flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary-container text-on-primary flex items-center justify-center shrink-0 mt-0.5">
                    <Hourglass className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs text-primary uppercase font-bold tracking-wider block">
                      {locale === 'bn'
                        ? 'আনুমানিক অপেক্ষার সময়'
                        : 'Dynamic Wait Estimate'}
                    </span>
                    <div className="mt-1">
                      <WaitRangeReadout
                        projection={data}
                        locale={locale}
                        nowMs={nowMs}
                      />
                    </div>
                  </div>
                </div>

                {/* Turn Progress Mini-Bar */}
                <div className="sm:text-right flex flex-col sm:items-end shrink-0">
                  <span className="font-mono text-xs text-on-surface font-semibold">
                    {locale === 'bn' ? 'সিরিয়ালের অগ্রগতি' : 'Queue Progress'}
                  </span>
                  <div className="w-full sm:w-36 h-2 rounded-full bg-surface-container-high mt-1.5 overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-500"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-on-surface-variant mt-1 tabular-nums">
                    {formatNum(Math.max(0, data.serving_number ?? 0), locale)}{' '}
                    {locale === 'bn' ? '/' : 'of'}{' '}
                    {formatNum(data.token_number, locale)} (
                    {formatNum(progressPct, locale)}%)
                  </span>
                </div>
              </div>

              {fetchError && !isOffline ? (
                <p className="text-sm font-semibold text-error" role="alert">
                  {fetchError}
                </p>
              ) : null}

              {/* Chamber Advisory Box */}
              <div className="p-3.5 rounded-xl bg-surface-container-low flex items-start gap-2.5 text-on-surface-variant">
                <Info
                  className="h-4 w-4 text-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <p className="text-xs leading-relaxed">
                  <span className="font-semibold text-on-surface">
                    {locale === 'bn' ? 'সতর্কতা: ' : 'Advisory: '}
                  </span>
                  {locale === 'bn'
                    ? 'রোগীর অবস্থার জটিলতার উপর নির্ভর করে সময় পরিবর্তিত হতে পারে। আপনার সিরিয়াল আসার অন্তত ১৫ মিনিট পূর্বে ওয়েটিং রুমে উপস্থিত থাকার পরামর্শ দেওয়া যাচ্ছে।'
                    : 'Consultation length varies with medical complexity. We recommend being seated in the waiting lobby at least 15 minutes before your turn window.'}
                </p>
              </div>
            </section>

            {/* QUICK ACTION SHORTCUTS (ACCESSIBLE 48PX TARGETS) */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                aria-pressed={alertsEnabled}
                onClick={() => setAlertsEnabled((prev) => !prev)}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap cursor-pointer border ${
                  alertsEnabled
                    ? 'border-primary bg-primary-fixed/50 text-on-primary-fixed'
                    : 'border-outline-variant/20 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
                }`}
              >
                {alertsEnabled ? (
                  <Bell
                    className="h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <BellOff
                    className="h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {locale === 'bn'
                    ? `শব্দ ও কম্পন: ${alertsEnabled ? 'চালু' : 'বন্ধ'}`
                    : `Sound & Vibrate: ${alertsEnabled ? 'On' : 'Off'}`}
                </span>
              </button>

              <button
                type="button"
                disabled={isOffline}
                onClick={handleManualRefresh}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-surface-container-lowest text-on-surface shadow-xs border border-outline-variant/20 hover:bg-surface-container-low transition-colors flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 text-primary transition-transform ${
                    refreshSpin ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {locale === 'bn' ? 'এখনই রিফ্রেশ করুন' : 'Refresh'}
                </span>
              </button>
            </section>

            {/* CHAMBER LOCATION & FACILITY PHOTO CARD */}
            <section className="rounded-2xl overflow-hidden shadow-sm border border-outline-variant/15 bg-surface-container-lowest p-4">
              <div className="flex items-center justify-between mb-3 px-0.5">
                <div className="flex items-center gap-2">
                  <Building2
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-xs sm:text-[13px] font-bold text-on-surface">
                    {locale === 'bn'
                      ? 'চেম্বার ও ওয়েটিং লাউঞ্জ'
                      : 'Chamber Location & Facility'}
                  </span>
                </div>
                <span className="text-[11px] text-on-surface-variant">
                  {locale === 'bn' ? 'ডিজিটাল সিরিয়াল' : 'Digital Waiting Board'}
                </span>
              </div>
              <div className="relative w-full h-40 rounded-xl overflow-hidden bg-surface-container">
                <img
                  src="/assets/clinic-waiting-lounge.jpg"
                  alt={
                    locale === 'bn'
                      ? 'আধুনিক শান্ত ক্লিনিক ওয়েটিং লাউঞ্জ এবং ডিজিটাল সিরিয়াল স্ক্রিন'
                      : 'Modern calm clinic waiting lounge with organized seating and digital serial screen'
                  }
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-inverse-surface/85 via-inverse-surface/20 to-transparent flex items-end p-3.5">
                  <div className="text-white">
                    <p className="text-xs sm:text-sm font-semibold">
                      {data.org_name}
                    </p>
                    <p className="text-[11px] text-white/85">
                      {locale === 'bn'
                        ? 'সরাসরি লাইভ সিরিয়াল ও শান্ত অপেক্ষাকক্ষ'
                        : 'Live Serial Display & Organized Waiting Lounge'}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* FOOTER & REAL-TIME REFRESH METADATA */}
            <footer className="pt-2 pb-6 flex flex-col items-center text-center gap-2.5">
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-on-surface-variant">
                <span
                  className="inline-block w-2 h-2 rounded-full bg-primary animate-pulse"
                  aria-hidden="true"
                />
                {lastUpdatedLabel ? (
                  <span className="tabular-nums">
                    {locale === 'bn' ? 'সর্বশেষ আপডেট' : 'Last updated'}{' '}
                    {lastUpdatedLabel}
                    {showStaleBanner
                      ? locale === 'bn'
                        ? ' (পুরনো তথ্য)'
                        : ' (Stale)'
                      : ''}
                  </span>
                ) : (
                  <span>
                    {locale === 'bn' ? 'কিউপালস লাইভ' : 'QueuePulse Live'}
                  </span>
                )}
                <span aria-hidden="true">•</span>
                <span className="font-mono tabular-nums">
                  {`v${formatNum(data.session_version, locale)}`}
                </span>
              </div>

              <div className="text-on-surface-variant text-xs space-y-0.5">
                <p className="font-semibold text-on-surface">{data.org_name}</p>
                <p className="text-[11px]">
                  {locale === 'bn'
                    ? 'স্বয়ংক্রিয়ভাবে লাইভ আপডেট হয় • কোনো অ্যাপ লাগবে না'
                    : 'Auto-synced live via QR • Low-bandwidth optimized mobile tracker'}
                </p>
              </div>
            </footer>
          </>
        ) : (
          <Card>
            <CardContent className="py-8 space-y-4">
              <p className="text-sm font-semibold text-error" role="alert">
                {fetchError ??
                  (isOffline
                    ? locale === 'bn'
                      ? 'আপনি অফলাইনে আছেন। আপনার লাইভ সিরিয়াল দেখতে ইন্টারনেট সংযোগ চালু করুন।'
                      : 'You appear to be offline. Connect to the internet to load your live serial.'
                    : locale === 'bn'
                      ? 'কিউ স্ট্যাটাস লোড করা যায়নি।'
                      : 'Unable to load queue status.')}
              </p>
              <Button
                variant="outline"
                onClick={() => void live.refetch({ force: true })}
              >
                {locale === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
