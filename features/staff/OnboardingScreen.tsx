import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  MapPin,
  MessageSquareDot,
  MessageSquareText,
  Printer,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { LanguageSwitcher } from '../../components/layout/LanguageSwitcher';
import { Button } from '../../components/ui/button';
import { Toast } from '../../components/ui/toast';
import { CreateOrgInputSchema } from '../../lib/contracts/orgs';
import { RequireStaffAuth } from '../auth/RequireStaffAuth';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CHAMBER_TIMEZONE_OPTIONS,
  loadStaffWorkspace,
  saveStaffWorkspace,
} from './workspaceStorage';

export interface OnboardingScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

const SPECIALTY_OPTIONS = [
  { id: 'Medicine', labelEn: 'Medicine', labelBn: 'মেডিসিন', pace: 7 },
  { id: 'Cardiology', labelEn: 'Cardiology', labelBn: 'হৃদরোগ', pace: 10 },
  { id: 'Pediatrics', labelEn: 'Pediatrics', labelBn: 'শিশু রোগ', pace: 7 },
  {
    id: 'General Practice',
    labelEn: 'General Practice',
    labelBn: 'জেনারেল প্র্যাকটিস',
    pace: 7,
  },
  { id: 'Other', labelEn: '+ Other', labelBn: '+ অন্যান্য', pace: 10 },
] as const;

const PACE_PRESETS = [
  {
    min: 5,
    subtitleEn: 'Quick Follow-up',
    subtitleBn: 'দ্রুত ফলো-আপ',
  },
  {
    min: 7,
    subtitleEn: 'Recommended',
    subtitleBn: 'সুপারিশকৃত',
  },
  {
    min: 10,
    subtitleEn: 'Specialist OPD',
    subtitleBn: 'বিশেষজ্ঞ ওপিডি',
  },
  {
    min: 15,
    subtitleEn: 'Detailed / Procedural',
    subtitleBn: 'বিস্তারিত / প্রসিডিউর',
  },
] as const;

function formatEstimatedDhakaEntry(
  waitMinutes: number,
  isBn: boolean,
  n: (val: number | string) => string,
): string {
  const baseMinutes = 17 * 60 + waitMinutes; // 05:00 PM + waitMinutes (e.g. 42m -> 05:42 PM)
  const totalDayMins = ((baseMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour24 = Math.floor(totalDayMins / 60);
  const minute = totalDayMins % 60;
  const suffix = isBn
    ? hour24 >= 12
      ? 'অপরাহ্ণ'
      : 'পূর্বাহ্ণ'
    : hour24 >= 12
      ? 'PM'
      : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const hh = String(hour12).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return isBn
    ? `${n(hh)}:${n(mm)} ${suffix} (GMT+৬)`
    : `${hh}:${mm} ${suffix} (GMT+6)`;
}

export function OnboardingScreen({ auth, onNavigate }: OnboardingScreenProps) {
  const { isBn, t, n } = useLanguage();
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [specialtyId, setSpecialtyId] = useState<string>('Medicine');
  const [customSpecialty, setCustomSpecialty] = useState('');
  const [timezone, setTimezone] = useState('Asia/Dhaka');
  const [defaultMinutes, setDefaultMinutes] = useState(7);
  const [nearTurnThreshold, setNearTurnThreshold] = useState(3);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    timezone?: string;
    defaultServiceMinutes?: string;
    nearTurnThreshold?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const parsedPace = Math.max(1, Math.min(120, defaultMinutes || 7));
  const totalWaitMinutes = 6 * parsedPace;
  const estimatedEntryLabel = useMemo(
    () => formatEstimatedDhakaEntry(totalWaitMinutes, isBn, n),
    [totalWaitMinutes, isBn, n],
  );

  const previewChamberName =
    name.trim() ||
    t(
      "Dr. Karim's Specialised Consultation Chamber",
      'ডা. করিম স্পেশালাইজড কনসাল্টেশন চেম্বার',
    );
  const previewAddress =
    location.trim() ||
    t(
      'Plot 12, Block C, Mirpur-10 Circle, Dhaka',
      'প্লট ১২, ব্লক সি, মিরপুর-১০ সার্কেল, ঢাকা',
    );

  const adjustPace = (delta: number) => {
    setDefaultMinutes((prev) => Math.max(2, Math.min(45, prev + delta)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setSubmitError(null);

    const parsed = CreateOrgInputSchema.safeParse({
      name,
      timezone,
      defaultServiceMinutes: parsedPace,
      nearTurnThreshold,
    });

    if (!parsed.success) {
      const nextErrors: typeof fieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'name' && !nextErrors.name) nextErrors.name = issue.message;
        if (key === 'timezone' && !nextErrors.timezone)
          nextErrors.timezone = issue.message;
        if (
          key === 'defaultServiceMinutes' &&
          !nextErrors.defaultServiceMinutes
        ) {
          nextErrors.defaultServiceMinutes = issue.message;
        }
        if (key === 'nearTurnThreshold' && !nextErrors.nearTurnThreshold) {
          nextErrors.nearTurnThreshold = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await auth.apiClient.createOrg(parsed.data);
      if (auth.user) {
        const current = loadStaffWorkspace(auth.user.id);
        const resolvedSpecialty =
          specialtyId === 'Other' && customSpecialty.trim()
            ? customSpecialty.trim()
            : specialtyId;
        saveStaffWorkspace(auth.user.id, {
          org: {
            id: res.org.id,
            name: res.org.name,
            timezone: res.org.timezone,
            default_service_minutes: res.org.default_service_minutes,
            near_turn_threshold: res.org.near_turn_threshold,
            location: location.trim() || undefined,
            specialty: resolvedSpecialty,
          },
          activeSessionId: current.activeSessionId,
        });
      }
      onNavigate('/dashboard');
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t(
              'Unable to create chamber organization right now.',
              'এই মুহূর্তে চেম্বার তৈরি করা যায়নি।',
            ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <RequireStaffAuth auth={auth} fromPath="/onboarding" onNavigate={onNavigate}>
      <main className="min-h-[calc(100vh-64px)] bg-surface px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col">
          {/* Stepper Indicator */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-fixed text-on-primary-fixed shrink-0">
                <Check className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-on-surface-variant">
                  {t('Step 1', 'ধাপ ১')}
                </p>
                <p className="text-[13px] font-medium text-on-surface">
                  {t('Account Created', 'অ্যাকাউন্ট তৈরি সম্পন্ন')}
                </p>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="hidden md:block h-0.5 flex-1 mx-4 bg-primary-fixed"
            />

            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-container text-on-primary text-[13px] font-semibold shrink-0">
                {n(2)}
              </div>
              <div>
                <p className="text-xs text-primary font-medium">
                  {t('Step 2 of 2', 'ধাপ ২ / ২')}
                </p>
                <p className="text-[13px] font-semibold text-on-surface">
                  {t('Chamber & Pace', 'চেম্বার ও পরামর্শের সময়')}
                </p>
              </div>
            </div>

            <div className="hidden sm:flex items-center gap-2 ml-2 px-3 py-1.5 bg-surface-container-low rounded-full">
              <span
                className="w-2 h-2 rounded-full bg-primary shrink-0"
                aria-hidden="true"
              />
              <span className="text-xs text-on-surface font-medium">
                {t('Auto-saved', 'ড্রাফট স্বয়ংক্রিয়ভাবে সংরক্ষিত')}
              </span>
            </div>
          </div>

          {/* Header Section */}
          <div className="mb-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1.5">
              <h1 className="font-display text-2xl sm:text-[32px] leading-tight font-bold text-on-surface tracking-tight">
                {t('Configure Your Chamber', 'আপনার চেম্বার সেটআপ করুন')}
              </h1>
              <LanguageSwitcher compact />
            </div>

            <p className="text-sm sm:text-[15px] text-on-surface-variant max-w-3xl leading-relaxed">
              {t(
                'Set your clinic details and initial consultation pace. We’ll calibrate wait times automatically as your session proceeds.',
                'আপনার চেম্বারের বিবরণ ও গড় পরামর্শের সময় দিন। সেশন চলাকালীন সিস্টেম স্বয়ংক্রিয়ভাবে অপেক্ষার সময় সমন্বয় করবে।',
              )}
            </p>
          </div>

          {/* Main Form wrapping 12-Col Grid + Primary Action Bar */}
          <form onSubmit={handleSubmit} noValidate>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Chamber Setup Form (7 cols) */}
              <div className="lg:col-span-7 flex flex-col gap-6 bg-surface-container-lowest p-6 sm:p-7 rounded-2xl shadow-sm border border-outline-variant/15">
                {/* Chamber or Clinic Name + Specialty */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="onboarding-org-name"
                      className="text-[15px] font-semibold text-on-surface"
                    >
                      {t('Chamber or Clinic Name', 'চেম্বার বা ক্লিনিকের নাম')}{' '}
                      <span className="text-[#B91C1C]" aria-hidden="true">
                        *
                      </span>
                    </label>
                  </div>
                  <input
                    id="onboarding-org-name"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    placeholder={t(
                      "e.g. Dr. Karim's Specialised Consultation Chamber",
                      'যেমন: ডা. করিম স্পেশালাইজড কনসাল্টেশন চেম্বার',
                    )}
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.name)}
                    className={`w-full h-12 px-3.5 rounded-lg text-sm text-on-surface placeholder:text-outline transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                      fieldErrors.name
                        ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                        : 'bg-surface-container-lowest border border-outline-variant/25 focus:bg-surface-container-low focus:border-primary'
                    }`}
                  />
                  {fieldErrors.name ? (
                    <p
                      role="alert"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
                    >
                      <AlertCircle
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{fieldErrors.name}</span>
                    </p>
                  ) : null}
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Appears on patient live SMS trackers, thermal printed slips, and TV display counters.',
                      'রোগীর লাইভ এসএমএস ট্র্যাকার, থার্মাল প্রিন্ট স্লিপ এবং অপেক্ষা কক্ষের স্ক্রিনে প্রদর্শিত হবে।',
                    )}
                  </p>

                  {/* Specialty / Department Pills */}
                  <div className="mt-2 flex flex-col gap-2">
                    <div className="flex items-center justify-between text-[13px] text-on-surface-variant">
                      <span className="font-medium">
                        {t('Specialty / Department', 'বিভাগ / বিশেষত্ব')}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {SPECIALTY_OPTIONS.map((item) => {
                        const active = specialtyId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={submitting}
                            aria-pressed={active}
                            onClick={() => {
                              setSpecialtyId(item.id);
                              if (item.id !== 'Other') {
                                setDefaultMinutes(item.pace);
                              }
                            }}
                            className={`inline-flex items-center justify-center min-h-[36px] px-3.5 py-1.5 rounded-full text-xs sm:text-[13px] font-medium whitespace-nowrap transition cursor-pointer ${
                              active
                                ? 'bg-primary-container text-on-primary shadow-xs'
                                : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                            }`}
                          >
                            {isBn ? item.labelBn : item.labelEn}
                          </button>
                        );
                      })}
                    </div>
                    {specialtyId === 'Other' ? (
                      <input
                        id="onboarding-custom-specialty"
                        type="text"
                        value={customSpecialty}
                        onChange={(e) => setCustomSpecialty(e.target.value)}
                        placeholder={t(
                          'Enter department or specialty (e.g. Dermatology, ENT)',
                          'বিভাগের নাম লিখুন (যেমন: চর্ম ও যৌন, নাক-কান-গলা)',
                        )}
                        disabled={submitting}
                        className="mt-1 w-full h-10 px-3 rounded-lg border border-outline-variant/30 bg-surface-container-lowest text-xs text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/40"
                      />
                    ) : null}
                  </div>
                </div>

                {/* Chamber Location & Branch */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="onboarding-org-location"
                      className="text-[15px] font-semibold text-on-surface"
                    >
                      {t('Chamber Location & Branch', 'চেম্বারের ঠিকানা ও শাখা')}
                    </label>
                  </div>
                  <div className="relative flex items-center">
                    <MapPin
                      className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-on-surface-variant"
                      aria-hidden="true"
                    />
                    <input
                      id="onboarding-org-location"
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder={t(
                        'Plot 12, Block C, Mirpur-10 Circle, Dhaka',
                        'প্লট ১২, ব্লক সি, মিরপুর-১০ সার্কেল, ঢাকা',
                      )}
                      disabled={submitting}
                      className="w-full h-12 pl-10 pr-3.5 rounded-lg border border-outline-variant/25 bg-surface-container-lowest text-sm text-on-surface placeholder:text-outline transition-colors focus:bg-surface-container-low focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Patients receive this in their tracker link for easy arrival guidance.',
                      'রোগীরা সহজে চেম্বারে পৌঁছাতে ট্র্যাকার লিংকে এই ঠিকানা দেখতে পাবেন।',
                    )}
                  </p>
                </div>

                {/* Timezone */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="onboarding-timezone"
                      className="text-[15px] font-semibold text-on-surface"
                    >
                      {t('Timezone', 'সময় অঞ্চল')}
                    </label>
                    <span className="inline-flex items-center gap-1 text-[13px] font-medium text-primary">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('Editable', 'পরিবর্তনযোগ্য')}
                    </span>
                  </div>
                  <select
                    id="onboarding-timezone"
                    value={timezone}
                    disabled={submitting}
                    onChange={(e) => {
                      setTimezone(e.target.value);
                      if (fieldErrors.timezone) {
                        setFieldErrors((prev) => ({ ...prev, timezone: undefined }));
                      }
                    }}
                    className="w-full h-12 px-3.5 rounded-lg border border-outline-variant/25 bg-surface-container-lowest text-sm font-medium text-on-surface transition-colors focus:bg-surface-container-low focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer disabled:opacity-60"
                  >
                    {CHAMBER_TIMEZONE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.labelEn, opt.labelBn)}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.timezone ? (
                    <p
                      role="alert"
                      className="text-xs font-medium text-[#B91C1C]"
                    >
                      {fieldErrors.timezone}
                    </p>
                  ) : null}
                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Ensures accurate SMS notifications and automatic daily queue tracking.',
                      'সঠিক সময়ে এসএমএস সতর্কতা এবং দৈনিক সিরিয়াল পরিচালনার জন্য ব্যবহৃত হয়।',
                    )}
                  </p>
                </div>

                {/* Average Pace */}
                <div className="flex flex-col gap-3 pt-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-[15px] font-semibold text-on-surface">
                      {t('Average Consultation Pace', 'রোগী প্রতি গড় সময়')}
                    </span>
                    <span className="text-[11px] font-medium text-[#7C3F00] bg-secondary-fixed px-2.5 py-0.5 rounded">
                      {t(
                        'Used until system learns your pace',
                        'সিস্টেম গতি শেখার আগ পর্যন্ত ব্যবহৃত',
                      )}
                    </span>
                  </div>

                  {/* 4 Pace Preset Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PACE_PRESETS.map((preset) => {
                      const active = parsedPace === preset.min;
                      return (
                        <button
                          key={preset.min}
                          type="button"
                          disabled={submitting}
                          aria-pressed={active}
                          onClick={() => setDefaultMinutes(preset.min)}
                          className={`min-h-[60px] p-3 rounded-xl text-left transition cursor-pointer ${
                            active
                              ? 'bg-primary-container text-on-primary shadow-xs'
                              : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                          }`}
                        >
                          <span
                            className={`block font-mono text-[15px] font-bold ${
                              active ? 'text-on-primary' : 'text-on-surface'
                            }`}
                          >
                            {t(`${preset.min} mins`, `${n(preset.min)} মিনিট`)}
                          </span>
                          <span
                            className={`block text-[11px] truncate mt-0.5 ${
                              active
                                ? 'text-on-primary-container'
                                : 'text-on-surface-variant'
                            }`}
                          >
                            {isBn ? preset.subtitleBn : preset.subtitleEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Base Pace Stepper */}
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-surface-container-low rounded-lg">
                    <div className="flex flex-col">
                      <span className="text-sm font-semibold text-on-surface">
                        {t('Active Base Pace', 'নির্ধারিত মূল সময়')}
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        {t(
                          'Adjust manually in 1-minute increments',
                          '১ মিনিট করে হাতে পরিবর্তন করুন',
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={t(
                          'Decrease base pace by 1 minute',
                          'গড় সময় ১ মিনিট কমান',
                        )}
                        disabled={submitting || parsedPace <= 2}
                        onClick={() => adjustPace(-1)}
                        className="w-10 h-10 flex items-center justify-center rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high font-bold text-base cursor-pointer disabled:opacity-40"
                      >
                        -
                      </button>
                      <div className="w-20 h-10 flex items-center justify-center bg-surface-container-lowest rounded-lg shadow-xs">
                        <span className="font-mono text-base font-bold text-primary tabular-nums">
                          {n(parsedPace)}
                        </span>
                        <span className="text-xs text-on-surface-variant ml-1">
                          {t('m', 'মি.')}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={t(
                          'Increase base pace by 1 minute',
                          'গড় সময় ১ মিনিট বাড়ান',
                        )}
                        disabled={submitting || parsedPace >= 45}
                        onClick={() => adjustPace(1)}
                        className="w-10 h-10 flex items-center justify-center rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high font-bold text-base cursor-pointer disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-on-surface-variant">
                    {t(
                      'Adaptive calibration adjusts wait estimates automatically from live consultations.',
                      'আপনার পরামর্শের গতি অনুযায়ী সিস্টেম স্বয়ংক্রিয়ভাবে সময় সমন্বয় করে নেবে।',
                    )}
                  </p>
                </div>

                {/* Advance SMS Alert Threshold */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="onboarding-near-turn"
                      className="text-[15px] font-semibold text-on-surface"
                    >
                      {t(
                        'Advance SMS Alert Threshold',
                        'অগ্রিম এসএমএস সতর্কতা ধাপ',
                      )}
                    </label>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-surface-container-low rounded-lg">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-primary shrink-0">
                        <MessageSquareText
                          className="h-5 w-5"
                          aria-hidden="true"
                        />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-on-surface">
                          {t(
                            'Send automatic turn alert',
                            'স্বয়ংক্রিয় পালা সতর্কতা পাঠান',
                          )}
                        </p>
                        <p className="text-xs text-on-surface-variant">
                          {t(
                            '“Your turn is approaching, please head to the chamber”',
                            '“আপনার ক্রম শীঘ্রই আসছে, অনুগ্রহ করে চেম্বারে আসুন”',
                          )}
                        </p>
                      </div>
                    </div>
                    <select
                      id="onboarding-near-turn"
                      value={nearTurnThreshold}
                      onChange={(e) =>
                        setNearTurnThreshold(Number(e.target.value))
                      }
                      disabled={submitting}
                      className="h-10 px-3 bg-surface-container-lowest border border-outline-variant/25 text-sm text-on-surface rounded-lg cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                      <option value={2}>
                        {t('2 serials ahead', '২ সিরিয়াল আগে')}
                      </option>
                      <option value={3}>
                        {t(
                          '3 serials ahead (Recommended)',
                          '৩ সিরিয়াল আগে (সুপারিশকৃত)',
                        )}
                      </option>
                      <option value={4}>
                        {t('4 serials ahead', '৪ সিরিয়াল আগে')}
                      </option>
                      <option value={5}>
                        {t('5 serials ahead', '৫ সিরিয়াল আগে')}
                      </option>
                    </select>
                  </div>
                </div>

                {submitError ? (
                  <Toast
                    variant="error"
                    title={t(
                      'Could Not Create Chamber',
                      'চেম্বার তৈরি করা যায়নি',
                    )}
                    description={submitError}
                  />
                ) : null}
              </div>

              {/* Right Column: Live Thermal & Web Preview (5 cols) */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                <div className="bg-surface-container-lowest p-5 rounded-2xl shadow-sm border border-outline-variant/15 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full bg-primary shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-[13px] font-semibold tracking-wide uppercase text-on-surface">
                        {t(
                          'Live Thermal & Web Preview',
                          'রিয়েল-টাইম থার্মাল ও ওয়েব প্রিভিউ',
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Thermal Slip Mockup */}
                  <div className="bg-surface-container-low p-4 sm:p-5 rounded-xl text-on-surface flex flex-col gap-3">
                    <div className="text-center pb-1">
                      <h2 className="text-[15px] font-semibold text-on-surface truncate">
                        {previewChamberName}
                      </h2>
                      <p className="text-xs text-on-surface-variant truncate mt-0.5">
                        {previewAddress}
                      </p>
                      <div className="inline-block mt-2 px-2.5 py-0.5 bg-surface-container rounded text-[11px] text-on-surface-variant font-mono">
                        {t('QueuePulse Serial Slip', 'QueuePulse সিরিয়াল স্লিপ')}
                      </div>
                    </div>

                    <div className="flex flex-col items-center justify-center py-4 px-3 bg-surface-container-lowest rounded-lg shadow-xs">
                      <span className="text-[11px] text-on-surface-variant uppercase tracking-wider font-medium">
                        {t('Your Serial', 'আপনার সিরিয়াল')}
                      </span>
                      <span className="font-mono text-[52px] font-bold text-primary tracking-tight leading-none mt-1 tabular-nums">
                        #{n(18)}
                      </span>
                      <div className="flex items-center gap-1.5 mt-2 text-xs text-on-surface">
                        <span
                          className="w-2 h-2 rounded-full bg-[#FE932C]"
                          aria-hidden="true"
                        />
                        <span>
                          {t('Currently Serving:', 'বর্তমানে চলছে:')}{' '}
                          <strong className="font-mono text-[#7C3F00]">
                            #{n(12)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* Dynamic Calculation Breakdown */}
                    <div className="bg-surface-container-lowest p-3.5 rounded-lg flex flex-col gap-1.5 text-xs shadow-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-on-surface-variant">
                          {t('Patients Ahead:', 'সামনে অপেক্ষমাণ:')}
                        </span>
                        <span className="font-mono text-on-surface font-semibold tabular-nums">
                          {t('6 patients', '৬ জন রোগী')}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-on-surface-variant">
                          {t('Calculated Estimate:', 'আনুমানিক হিসাব:')}
                        </span>
                        <span className="font-mono text-primary font-bold tabular-nums">
                          {t(
                            `~${totalWaitMinutes} mins (6 × ${parsedPace} min pace)`,
                            `~${n(totalWaitMinutes)} মিনিট (৬ × ${n(parsedPace)} মিনিট গতি)`,
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 pt-1 border-t border-outline-variant/15">
                        <span className="text-on-surface-variant">
                          {t('Estimated Entry:', 'সম্ভাব্য প্রবেশের সময়:')}
                        </span>
                        <span className="font-mono text-on-surface font-semibold tabular-nums">
                          {estimatedEntryLabel}
                        </span>
                      </div>
                    </div>

                    <p className="text-center text-[11px] text-on-surface-variant pt-0.5">
                      {t(
                        'Scan QR or view tracker link in SMS for live updates',
                        'লাইভ আপডেট দেখতে QR স্ক্যান করুন বা SMS লিংক খুলুন',
                      )}
                    </p>
                  </div>

                  {/* Patient SMS Preview */}
                  <div className="bg-surface-container-low p-3.5 rounded-lg flex items-start gap-2.5">
                    <MessageSquareDot
                      className="h-5 w-5 text-primary shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="flex-1 min-w-0 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-on-surface">
                          {t('Patient SMS Preview', 'রোগীর SMS প্রিভিউ')}
                        </span>
                        <span className="text-[11px] text-on-surface-variant">
                          {t(
                            'All BD Mobile Operators',
                            'টেলিটক / রবি / গ্রামীণফোন',
                          )}
                        </span>
                      </div>
                      <p className="text-on-surface-variant mt-1 leading-relaxed">
                        {t(
                          `“${previewChamberName}: Your serial is #18. Currently serving #12. Est. wait ~${totalWaitMinutes} mins. Live tracker: qpulse.bd/k18”`,
                          `“${previewChamberName}: আপনার সিরিয়াল #১৮। বর্তমানে চলছে #১২। আনুমানিক সময় ~${n(totalWaitMinutes)} মিনিট। লাইভ ট্র্যাকিং: qpulse.bd/k18”`,
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Sync Feature Badge */}
                  <div className="flex items-center gap-2.5 p-3 bg-surface-container rounded-lg">
                    <RefreshCw
                      className="h-4 w-4 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <p className="text-xs text-on-surface leading-snug">
                      {t(
                        'Settings take effect instantly across reception, assistant tablet, and patient display screen.',
                        'সেটিংস সাথে সাথে রিসেপশন, অ্যাসিস্ট্যান্ট ট্যাবলেট ও রোগীর ডিসপ্লেতে কার্যকর হবে।',
                      )}
                    </p>
                  </div>
                </div>

                {/* Thermal Printer Ready Callout */}
                <div className="bg-surface-container-lowest p-4 rounded-2xl flex items-center gap-3.5 shadow-sm border border-outline-variant/15">
                  <div className="w-12 h-12 rounded-xl bg-tertiary-fixed flex items-center justify-center text-on-tertiary-fixed shrink-0">
                    <Printer className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-on-surface">
                      {t('Thermal Printer Ready', 'থার্মাল প্রিন্টার প্রস্তুত')}
                    </h3>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      {t(
                        'Supports USB/Bluetooth 58mm & 80mm printers (Epson, Xprinter, Gprinter).',
                        'USB ও ব্লুটুথ ৫৮মিমি এবং ৮০মিমি প্রিন্টার সমর্থিত (Epson, Xprinter, Gprinter)।',
                      )}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Primary Action & Skip Section */}
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-4 pt-4">
              <button
                type="button"
                disabled={submitting}
                onClick={() => onNavigate('/dashboard')}
                className="order-2 sm:order-1 inline-flex items-center justify-center min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container whitespace-nowrap transition-colors text-center cursor-pointer"
              >
                {t(
                  'Skip for now, use default settings',
                  'আপাতত এড়িয়ে যান, ডিফল্ট সেটিংস ব্যবহার করুন',
                )}
              </button>
              <div className="order-1 sm:order-2 w-full sm:w-auto">
                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  disabled={submitting}
                  className="w-full sm:w-auto min-h-[52px] px-7 rounded-xl font-semibold shadow-md"
                >
                  <span>
                    {t(
                      'Complete Setup & Launch Dashboard',
                      'সেটআপ সম্পন্ন করে ড্যাশবোর্ড চালু করুন',
                    )}
                  </span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </form>

          {/* Footer / Trust & Hotline */}
          <div className="mt-8 pt-5 border-t border-outline-variant/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-on-surface-variant">
            <div className="flex items-center gap-1.5 text-center sm:text-left">
              <ShieldCheck
                className="h-4 w-4 text-primary shrink-0"
                aria-hidden="true"
              />
              <span>
                {t(
                  'Data strictly hosted & protected under Bangladesh Health Data privacy norms',
                  'বাংলাদেশ স্বাস্থ্য তথ্য সুরক্ষা নীতিমালা অনুযায়ী ডেটা সুরক্ষিতভাবে সংরক্ষিত',
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-center sm:text-right">
              <span>{t('Dhaka Setup Hotline:', 'ঢাকা সেটআপ হটলাইন:')}</span>
              <a
                href="tel:+8801912345678"
                className="text-primary font-semibold hover:underline"
              >
                +880 1912-345678
              </a>
              <span aria-hidden="true">•</span>
              <span>
                {t(
                  'WhatsApp & On-site Hardware Support',
                  'WhatsApp ও অন-সাইট হার্ডওয়্যার সহায়তা',
                )}
              </span>
            </div>
          </div>
        </div>
      </main>
    </RequireStaffAuth>
  );
}
