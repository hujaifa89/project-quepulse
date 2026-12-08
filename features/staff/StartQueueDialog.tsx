import React, { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarDays,
  Clock,
  FileEdit,
  Loader2,
  MapPin,
  MessageSquareText,
  RefreshCw,
  Stethoscope,
  X,
} from 'lucide-react';
import { Toast } from '../../components/ui/toast';
import { generateIdempotencyKey } from '../../lib/api-client';
import type { SessionSnapshot } from '../../lib/contracts/common';
import { OpenSessionInputSchema } from '../../lib/contracts/sessions';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import {
  addDaysIso,
  formatScheduleTime12h,
  getLocalDateIso,
  getLocalTimeHHmm,
  isValidIsoDate,
  isValidTimeHHmm,
  saveSessionSchedule,
  type StoredSessionSchedule,
} from './workspaceStorage';

export interface StartQueueDialogProps {
  open: boolean;
  onClose: () => void;
  orgId: string | null;
  orgName?: string | null;
  orgLocation?: string | null;
  defaultMinutes?: number;
  timezone?: string;
  auth: StaffAuthState;
  onSessionStarted: (
    session: SessionSnapshot,
    schedule?: StoredSessionSchedule,
  ) => Promise<void> | void;
}

const SESSION_PRESETS = [
  {
    id: 'morning',
    chipEn: 'Morning OPD',
    chipBn: 'সকালের ওপিডি',
    valueEn: 'Morning OPD',
    valueBn: 'সকালের ওপিডি',
    slotEn: 'Morning Shift',
    slotBn: 'সকাল স্লট',
    defaultTime: '09:00' as string | null,
  },
  {
    id: 'evening',
    chipEn: 'Evening Chamber',
    chipBn: 'সন্ধ্যা চেম্বার',
    valueEn: 'Evening Chamber',
    valueBn: 'সন্ধ্যা চেম্বার',
    slotEn: 'Evening Shift',
    slotBn: 'সন্ধ্যা স্লট',
    defaultTime: '17:00' as string | null,
  },
  {
    id: 'followup',
    chipEn: 'Specialist Follow-up',
    chipBn: 'বিশেষজ্ঞ ফলো-আপ',
    valueEn: 'Specialist Follow-up',
    valueBn: 'বিশেষজ্ঞ ফলো-আপ',
    slotEn: 'Follow-up Slot',
    slotBn: 'ফলো-আপ স্লট',
    defaultTime: '11:00' as string | null,
  },
  {
    id: 'emergency',
    chipEn: 'Emergency',
    chipBn: 'জরুরি কনসাল্টেশন',
    valueEn: 'Emergency Consultation',
    valueBn: 'জরুরি কনসাল্টেশন',
    slotEn: 'Priority Shift',
    slotBn: 'জরুরি স্লট',
    defaultTime: null as string | null,
  },
] as const;

export function StartQueueDialog({
  open,
  onClose,
  orgId,
  orgName,
  orgLocation,
  defaultMinutes = 7,
  timezone = 'Asia/Dhaka',
  auth,
  onSessionStarted,
}: StartQueueDialogProps) {
  const { isBn, t, n } = useLanguage();
  const titleId = useId();
  const descId = useId();

  const [name, setName] = useState<string>(() =>
    isBn ? SESSION_PRESETS[1].valueBn : SESSION_PRESETS[1].valueEn,
  );
  const [startingToken, setStartingToken] = useState('1');
  const [autoBroadcast, setAutoBroadcast] = useState(true);
  const [scheduledDate, setScheduledDate] = useState<string>(() =>
    getLocalDateIso(new Date(), timezone),
  );
  const [scheduledTime, setScheduledTime] = useState<string>(() =>
    getLocalTimeHHmm(new Date(), timezone),
  );
  const [timeManuallyEdited, setTimeManuallyEdited] = useState(false);
  const [location, setLocation] = useState<string>(() => orgLocation ?? '');
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    generateIdempotencyKey(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const matchedPreset = SESSION_PRESETS.find(
      (p) => p.valueEn === name || p.valueBn === name,
    );
    if (matchedPreset) {
      setName(isBn ? matchedPreset.valueBn : matchedPreset.valueEn);
    }
  }, [isBn, name]);

  useEffect(() => {
    if (open) {
      const now = new Date();
      setNameError(null);
      setScheduleError(null);
      setSubmitError(null);
      setScheduledDate(getLocalDateIso(now, timezone));
      setScheduledTime(getLocalTimeHHmm(now, timezone));
      setTimeManuallyEdited(false);
      setLocation(orgLocation ?? '');
      setIdempotencyKey(generateIdempotencyKey());
    }
  }, [open, timezone, orgLocation]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const activePreset =
    SESSION_PRESETS.find((p) => p.valueEn === name || p.valueBn === name) ??
    SESSION_PRESETS[1];

  const todayIso = getLocalDateIso(new Date(), timezone);
  const tomorrowIso = addDaysIso(todayIso, 1);
  const isToday = scheduledDate === todayIso;
  const isTomorrow = scheduledDate === tomorrowIso;
  const isAdvanceDate =
    isValidIsoDate(scheduledDate) && scheduledDate > todayIso;
  const formattedTimePreview = formatScheduleTime12h(scheduledTime, isBn);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setScheduleError(null);
    setSubmitError(null);

    if (!orgId) {
      setSubmitError(
        t(
          'Select or create a chamber organization first.',
          'প্রথমে একটি চেম্বার নির্বাচন বা তৈরি করুন।',
        ),
      );
      return;
    }

    const parsed = OpenSessionInputSchema.safeParse({
      name,
      idempotencyKey,
    });
    if (!parsed.success) {
      setNameError(
        parsed.error.issues[0]?.message ??
          t('Session name is invalid.', 'সেশনের নাম সঠিক নয়।'),
      );
      return;
    }

    if (!isValidIsoDate(scheduledDate)) {
      setScheduleError(
        t('Please select a valid session date.', 'সঠিক তারিখ নির্বাচন করুন।'),
      );
      return;
    }

    const trimmedTime = scheduledTime.trim();
    if (trimmedTime && !isValidTimeHHmm(trimmedTime)) {
      setScheduleError(
        t(
          'Please select a valid start time.',
          'সঠিক শুরুর সময় নির্বাচন করুন।',
        ),
      );
      return;
    }

    const schedulePayload: StoredSessionSchedule = {
      scheduledDate,
      scheduledTime: trimmedTime || undefined,
      location: location.trim().slice(0, 120) || undefined,
    };

    setSubmitting(true);
    try {
      const res = await auth.apiClient.openSession(orgId, {
        name: parsed.data.name,
        idempotencyKey,
      });
      saveSessionSchedule(res.session.id, schedulePayload);
      await onSessionStarted(res.session, schedulePayload);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('Unable to open queue session.', 'কিউ সেশন চালু করা যায়নি।'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-inverse-surface/45 backdrop-blur-xs p-4 sm:p-6 overflow-y-auto print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative w-full max-w-[590px] my-auto bg-surface-container-lowest rounded-2xl shadow-[0_20px_40px_-12px_rgba(15,23,42,0.2)] overflow-hidden"
      >
        {/* Top Teal Clinical Accent Line */}
        <div className="h-1.5 w-full bg-primary-container" aria-hidden="true" />

        {/* Modal Header */}
        <div className="px-6 sm:px-7 pt-6 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-surface-container-low text-primary flex items-center justify-center shrink-0 shadow-xs">
              <CalendarDays className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded font-mono text-[11px] bg-surface-container text-primary font-semibold tracking-wider uppercase">
                  {t('Session Setup', 'সেশন প্রস্তুতি')}
                </span>
                <span
                  className="w-1.5 h-1.5 rounded-full bg-primary"
                  aria-hidden="true"
                />
              </div>
              <h2
                id={titleId}
                className="font-display text-xl font-bold text-on-surface tracking-tight mt-0.5"
              >
                {t('Start New Queue Session', 'নতুন কিউ সেশন চালু করুন')}
              </h2>
              <p className="text-[11px] text-primary font-medium">
                {t(
                  'Chamber Slot Initialization',
                  'চেম্বার স্লট ও সিরিয়াল প্রস্তুতি',
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('Close dialog', 'ডায়ালগ বন্ধ করুন')}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container shrink-0 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Subtitle Description */}
        <div className="px-6 sm:px-7 pb-4">
          <p
            id={descId}
            className="text-xs sm:text-[13px] text-on-surface-variant leading-relaxed"
          >
            {t(
              'Configure a consultation slot for today or schedule advance serials for tomorrow to start issuing slips and notifying booked patients.',
              'আজকের অথবা আগামীকালের অগ্রিম সিরিয়াল স্লিপ ইস্যু শুরু করতে, ডিসপ্লে চালু করতে এবং রোগীদের সময় জানাতে স্লট নির্ধারণ করুন।',
            )}
          </p>
        </div>

        {/* Dialog Form Body */}
        <form
          id="start-queue-dialog-form"
          onSubmit={handleSubmit}
          noValidate
          className="px-6 sm:px-7 pb-6 space-y-4"
        >
          {/* 1. Session Name & Rapid Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="start-queue-session-name"
                className="text-[13px] font-semibold text-on-surface flex items-center gap-1"
              >
                <span>{t('Session Name', 'সেশনের নাম')}</span>
                <span className="text-[#B91C1C]" aria-hidden="true">
                  *
                </span>
              </label>
              <span className="text-[11px] text-on-surface-variant">
                {t(
                  `Slot: ${activePreset.slotEn}`,
                  `স্লট: ${activePreset.slotBn}`,
                )}
              </span>
            </div>

            <div className="relative">
              <input
                id="start-queue-session-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError(null);
                  setIdempotencyKey(generateIdempotencyKey());
                }}
                placeholder={t('e.g. Evening Chamber', 'যেমন: সন্ধ্যা চেম্বার')}
                disabled={submitting}
                aria-invalid={Boolean(nameError)}
                className={`w-full h-12 pl-4 pr-11 rounded-xl text-sm font-medium text-on-surface placeholder:text-outline transition-all focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                  nameError
                    ? 'bg-[#FEF2F2] border border-[#FCA5A5]'
                    : 'bg-surface-container-low focus:bg-surface-container-lowest border border-transparent focus:border-primary'
                }`}
              />
              <FileEdit
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-primary"
                aria-hidden="true"
              />
            </div>

            {nameError ? (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{nameError}</span>
              </p>
            ) : null}

            {/* Rapid Preset Pills */}
            <div className="pt-1 flex flex-wrap gap-1.5 items-center">
              <span className="text-[11px] text-on-surface-variant mr-1">
                {t('Quick Presets:', 'দ্রুত পছন্দ:')}
              </span>
              {SESSION_PRESETS.map((preset) => {
                const active =
                  name === preset.valueEn || name === preset.valueBn;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={submitting}
                    aria-pressed={active}
                    onClick={() => {
                      setName(isBn ? preset.valueBn : preset.valueEn);
                      setNameError(null);
                      setIdempotencyKey(generateIdempotencyKey());
                      if (!timeManuallyEdited && preset.defaultTime && isAdvanceDate) {
                        setScheduledTime(preset.defaultTime);
                      }
                    }}
                    className={`inline-flex items-center justify-center min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary-container text-on-primary shadow-xs'
                        : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {isBn ? preset.chipBn : preset.chipEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Dual Column: Editable Date & Scheduled Start Time */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <label
                    htmlFor="start-queue-session-date"
                    className="font-semibold text-on-surface inline-flex items-center gap-1.5"
                  >
                    <Calendar
                      className="h-3.5 w-3.5 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>{t('Date', 'তারিখ')}</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={submitting}
                      aria-pressed={isToday}
                      onClick={() => {
                        setScheduledDate(todayIso);
                        setScheduleError(null);
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                        isToday
                          ? 'bg-primary-container text-on-primary'
                          : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {t('Today', 'আজ')}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      aria-pressed={isTomorrow}
                      onClick={() => {
                        setScheduledDate(tomorrowIso);
                        setScheduleError(null);
                        if (!timeManuallyEdited && activePreset.defaultTime) {
                          setScheduledTime(activePreset.defaultTime);
                        }
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                        isTomorrow
                          ? 'bg-primary-container text-on-primary'
                          : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {t('Tomorrow', 'আগামীকাল')}
                    </button>
                  </div>
                </div>
                <input
                  id="start-queue-session-date"
                  type="date"
                  value={scheduledDate}
                  disabled={submitting}
                  onChange={(e) => {
                    setScheduledDate(e.target.value);
                    setScheduleError(null);
                  }}
                  className="w-full h-12 px-3.5 bg-surface-container-low focus:bg-surface-container-lowest border border-transparent focus:border-primary rounded-xl text-xs sm:text-sm font-medium text-on-surface tabular-nums transition-all focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
                <p
                  className={`text-[11px] leading-snug ${
                    isAdvanceDate
                      ? 'text-[#9A3412] font-medium'
                      : 'text-on-surface-variant'
                  }`}
                >
                  {isTomorrow
                    ? t(
                        'Advance serials for tomorrow',
                        'আগামীকালের অগ্রিম সিরিয়াল',
                      )
                    : isAdvanceDate
                      ? t(
                          'Advance serials scheduled',
                          'অগ্রিম সিরিয়ালের তারিখ নির্ধারিত',
                        )
                      : timezone}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <label
                    htmlFor="start-queue-session-time"
                    className="font-semibold text-on-surface inline-flex items-center gap-1.5"
                  >
                    <Clock
                      className="h-3.5 w-3.5 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>{t('Start Time', 'শুরুর সময়')}</span>
                  </label>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setScheduledTime(getLocalTimeHHmm(new Date(), timezone));
                      setTimeManuallyEdited(true);
                      setScheduleError(null);
                    }}
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {t('Now', 'এখনই')}
                  </button>
                </div>
                <input
                  id="start-queue-session-time"
                  type="time"
                  value={scheduledTime}
                  disabled={submitting}
                  onChange={(e) => {
                    setScheduledTime(e.target.value);
                    setTimeManuallyEdited(true);
                    setScheduleError(null);
                  }}
                  className="w-full h-12 px-3.5 bg-surface-container-low focus:bg-surface-container-lowest border border-transparent focus:border-primary rounded-xl text-xs sm:text-sm font-medium text-on-surface tabular-nums transition-all focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
                <p className="text-[11px] text-on-surface-variant truncate leading-snug">
                  {formattedTimePreview
                    ? `${formattedTimePreview} • ${
                        isBn ? activePreset.slotBn : activePreset.slotEn
                      }`
                    : isBn
                      ? activePreset.slotBn
                      : activePreset.slotEn}
                </p>
              </div>
            </div>

            {scheduleError ? (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{scheduleError}</span>
              </p>
            ) : null}
          </div>

          {/* 3. Assigned Chamber & Editable Location Card */}
          <div className="p-3.5 bg-surface-container-low rounded-xl space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-surface-container-highest text-primary flex items-center justify-center shrink-0">
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-on-surface truncate">
                    {orgName ?? t('Active Chamber', 'সক্রিয় চেম্বার')}
                  </p>
                  <p className="text-[11px] text-on-surface-variant truncate">
                    {t('Counter 1 Sync', 'কাউন্টার ১ সিঙ্ক')} • {timezone}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 bg-surface-container text-primary text-xs font-semibold rounded-md shrink-0">
                {t('Assigned', 'নির্ধারিত')}
              </span>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="start-queue-session-location"
                className="text-[11px] font-semibold text-on-surface-variant inline-flex items-center gap-1"
              >
                <MapPin className="h-3 w-3 text-primary shrink-0" aria-hidden="true" />
                <span>
                  {t('Chamber / Room Location', 'চেম্বার / রুমের ঠিকানা')}
                </span>
              </label>
              <input
                id="start-queue-session-location"
                type="text"
                maxLength={120}
                value={location}
                disabled={submitting}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t(
                  'e.g. Room 302, Dhanmondi Branch',
                  'যেমন: রুম ৩০২, ধানমন্ডি শাখা',
                )}
                className="w-full h-10 px-3 bg-surface-container-lowest border border-outline-variant/30 focus:border-primary rounded-lg text-xs sm:text-[13px] font-medium text-on-surface placeholder:text-outline transition-all focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          </div>

          {/* 4. Token Calibration: Starting Serial & Consultation Pace */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="start-queue-starting-token"
                  className="text-[13px] font-semibold text-on-surface"
                >
                  {t('Starting Token No.', 'প্রথম টোকেন নম্বর')}
                </label>
              </div>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-on-surface-variant"
                >
                  #
                </span>
                <input
                  id="start-queue-starting-token"
                  type="number"
                  min={1}
                  max={999}
                  value={startingToken}
                  onChange={(e) => setStartingToken(e.target.value)}
                  disabled={submitting}
                  className="w-full h-12 pl-9 pr-3.5 bg-surface-container-low rounded-xl text-on-surface font-mono text-lg font-semibold tabular-nums focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/50 focus:outline-none"
                />
              </div>
              <p className="text-[11px] text-on-surface-variant leading-snug">
                {t(
                  "New batches start at '1' or continue from morning shift.",
                  "নতুন ব্যাচ ‘১’ থেকে শুরু হয় অথবা সকালের স্লট থেকে চালিয়ে নেওয়া যায়।",
                )}
              </p>
            </div>

            <div className="p-3.5 bg-surface-container rounded-xl flex flex-col justify-between min-h-[86px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-on-surface-variant">
                  {t('Estimated Pace', 'আনুমানিক গতি')}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] bg-primary text-on-primary font-bold">
                  {t('Adaptive', 'স্বয়ংক্রিয়')}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="font-mono text-xl font-bold text-primary tabular-nums">
                  {n(defaultMinutes)}
                </span>
                <span className="text-xs text-on-surface">
                  {t('mins / patient', 'মিনিট / রোগী')}
                </span>
              </div>
              <p className="text-[10px] text-on-surface-variant truncate mt-0.5">
                {t(
                  'Auto-calibrates from live chamber pace',
                  'পূর্বের চেম্বার গড়ের ভিত্তিতে অটো ক্যালিব্রেট',
                )}
              </p>
            </div>
          </div>

          {/* 5. Live SMS Broadcast Toggle */}
          <div className="p-3.5 bg-surface-container-low rounded-xl flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <MessageSquareText
                className="h-5 w-5 text-primary shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-on-surface">
                  {t(
                    'Auto-SMS Patient Broadcast',
                    'স্বয়ংক্রিয় SMS রোগী সতর্কতা',
                  )}
                </p>
                <p className="text-[11px] text-on-surface-variant leading-snug">
                  {t(
                    'Notify waiting patients via live QR tracker & near-turn alerts.',
                    'অপেক্ষমাণ রোগীদের লাইভ QR ট্র্যাকার ও পালা সতর্কতা পাঠান।',
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoBroadcast}
              aria-label={t(
                'Toggle Auto-SMS Patient Broadcast',
                'স্বয়ংক্রিয় বার্তা চালু বা বন্ধ করুন',
              )}
              disabled={submitting}
              onClick={() => setAutoBroadcast((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                autoBroadcast ? 'bg-primary' : 'bg-outline-variant'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  autoBroadcast ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          {submitError ? (
            <Toast
              variant="error"
              title={t('Could Not Open Session', 'সেশন চালু করা যায়নি')}
              description={submitError}
            />
          ) : null}

          {/* 6. Action CTAs */}
          <div className="pt-1 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 bg-surface-container hover:bg-surface-container-high text-on-surface rounded-xl text-sm font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              {t('Cancel', 'বাতিল')}
            </button>

            <button
              type="submit"
              disabled={submitting || !orgId}
              className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-sm font-semibold whitespace-nowrap shadow-sm hover:shadow-md transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>
                {t(
                  'Confirm & Launch Queue',
                  'নিশ্চিত করে সেশন চালু করুন',
                )}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* Grounded Sync Footer */}
          <div className="pt-0.5 flex items-center justify-center gap-1.5 text-center">
            <RefreshCw
              className="h-3.5 w-3.5 text-primary shrink-0"
              aria-hidden="true"
            />
            <span className="text-[11px] text-on-surface-variant">
              {t(
                'Synchronizes live with Counter 1 POS thermal printer, token display & patient QR portal.',
                'কাউন্টার ১ POS থার্মাল প্রিন্টার, ডিসপ্লে ও রোগীর QR পোর্টালের সাথে সাথে সাথে সিঙ্ক হয়।',
              )}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
