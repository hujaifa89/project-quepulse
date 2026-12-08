import React, { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  Clock,
  MapPin,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  addDaysIso,
  formatScheduleTime12h,
  getLocalDateIso,
  getLocalTimeHHmm,
  isValidIsoDate,
  isValidTimeHHmm,
  type StoredSessionSchedule,
} from './workspaceStorage';

export interface EditSessionScheduleDialogProps {
  open: boolean;
  onClose: () => void;
  sessionName: string;
  initialDate: string;
  initialTime?: string;
  initialLocation?: string;
  timezone?: string;
  onSave: (next: StoredSessionSchedule) => void;
}

export function EditSessionScheduleDialog({
  open,
  onClose,
  sessionName,
  initialDate,
  initialTime,
  initialLocation,
  timezone = 'Asia/Dhaka',
  onSave,
}: EditSessionScheduleDialogProps) {
  const { isBn, t } = useLanguage();
  const titleId = useId();
  const descId = useId();

  const [scheduledDate, setScheduledDate] = useState(initialDate);
  const [scheduledTime, setScheduledTime] = useState(initialTime ?? '');
  const [location, setLocation] = useState(initialLocation ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const today = getLocalDateIso(new Date(), timezone);
    setScheduledDate(isValidIsoDate(initialDate) ? initialDate : today);
    setScheduledTime(
      initialTime && isValidTimeHHmm(initialTime) ? initialTime : '',
    );
    setLocation(initialLocation ?? '');
    setError(null);
  }, [open, initialDate, initialTime, initialLocation, timezone]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const todayIso = getLocalDateIso(new Date(), timezone);
  const tomorrowIso = addDaysIso(todayIso, 1);
  const isTomorrow = scheduledDate === tomorrowIso;
  const isAdvance = isValidIsoDate(scheduledDate) && scheduledDate > todayIso;
  const formattedTimePreview = formatScheduleTime12h(scheduledTime, isBn);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isValidIsoDate(scheduledDate)) {
      setError(
        t('Please choose a valid session date.', 'সঠিক তারিখ নির্বাচন করুন।'),
      );
      return;
    }
    const trimmedTime = scheduledTime.trim();
    if (trimmedTime && !isValidTimeHHmm(trimmedTime)) {
      setError(
        t('Please choose a valid start time.', 'সঠিক শুরুর সময় নির্বাচন করুন।'),
      );
      return;
    }
    onSave({
      scheduledDate,
      scheduledTime: trimmedTime || undefined,
      location: location.trim().slice(0, 120) || undefined,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-inverse-surface/45 backdrop-blur-xs p-4 overflow-y-auto print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative w-full max-w-[480px] my-auto bg-surface-container-lowest rounded-2xl shadow-[0_20px_40px_-12px_rgba(15,23,42,0.2)] overflow-hidden"
      >
        <div className="h-1.5 w-full bg-primary-container" aria-hidden="true" />

        <div className="px-6 pt-5 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-surface-container-low text-primary flex items-center justify-center shrink-0">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id={titleId}
                className="font-display text-lg font-bold text-on-surface tracking-tight"
              >
                {t('Edit Time & Location', 'সময় ও ঠিকানা পরিবর্তন করুন')}
              </h2>
              <p
                id={descId}
                className="text-xs text-on-surface-variant mt-0.5 leading-snug"
              >
                {t(
                  `Update the consultation date, start time, or room for "${sessionName}".`,
                  `"${sessionName}" সেশনের তারিখ, শুরুর সময় বা রুমের ঠিকানা আপডেট করুন।`,
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close dialog', 'ডায়ালগ বন্ধ করুন')}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container shrink-0 transition-colors cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="px-6 pb-6 space-y-4">
          {/* Date */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="edit-session-date"
                className="text-[13px] font-semibold text-on-surface"
              >
                {t('Session Date', 'সেশনের তারিখ')}
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={scheduledDate === todayIso}
                  onClick={() => {
                    setScheduledDate(todayIso);
                    setError(null);
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    scheduledDate === todayIso
                      ? 'bg-primary-container text-on-primary'
                      : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {t('Today', 'আজ')}
                </button>
                <button
                  type="button"
                  aria-pressed={isTomorrow}
                  onClick={() => {
                    setScheduledDate(tomorrowIso);
                    setError(null);
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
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
              id="edit-session-date"
              type="date"
              value={scheduledDate}
              onChange={(e) => {
                setScheduledDate(e.target.value);
                setError(null);
              }}
              className="w-full h-11 px-3.5 bg-surface-container-low focus:bg-surface-container-lowest border border-transparent focus:border-primary rounded-xl text-sm font-medium text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            {isAdvance ? (
              <p className="text-[11px] font-medium text-[#9A3412]">
                {isTomorrow
                  ? t(
                      'Advance serials scheduled for tomorrow.',
                      'আগামীকালের অগ্রিম সিরিয়ালের জন্য নির্ধারিত।',
                    )
                  : t(
                      'Advance serials scheduled for a future date.',
                      'পরবর্তী তারিখের অগ্রিম সিরিয়ালের জন্য নির্ধারিত।',
                    )}
              </p>
            ) : null}
          </div>

          {/* Start Time */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="edit-session-time"
                className="text-[13px] font-semibold text-on-surface flex items-center gap-1.5"
              >
                <Clock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>{t('Start Time', 'শুরুর সময়')}</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setScheduledTime(getLocalTimeHHmm(new Date(), timezone));
                  setError(null);
                }}
                className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              >
                {t('Now', 'এখনই')}
              </button>
            </div>
            <input
              id="edit-session-time"
              type="time"
              value={scheduledTime}
              onChange={(e) => {
                setScheduledTime(e.target.value);
                setError(null);
              }}
              className="w-full h-11 px-3.5 bg-surface-container-low focus:bg-surface-container-lowest border border-transparent focus:border-primary rounded-xl text-sm font-medium text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <p className="text-[11px] text-on-surface-variant">
              {formattedTimePreview
                ? `${formattedTimePreview} • ${timezone}`
                : t(
                    `Optional • Chamber timezone: ${timezone}`,
                    `ঐচ্ছিক • টাইমজোন: ${timezone}`,
                  )}
            </p>
          </div>

          {/* Chamber Location */}
          <div className="space-y-1.5">
            <label
              htmlFor="edit-session-location"
              className="text-[13px] font-semibold text-on-surface flex items-center gap-1.5"
            >
              <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>{t('Chamber / Room Location', 'চেম্বার / রুমের ঠিকানা')}</span>
            </label>
            <input
              id="edit-session-location"
              type="text"
              maxLength={120}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t(
                'e.g. Room 302, Dhanmondi Branch',
                'যেমন: রুম ৩০২, ধানমন্ডি শাখা',
              )}
              className="w-full h-11 px-3.5 bg-surface-container-low focus:bg-surface-container-lowest border border-transparent focus:border-primary rounded-xl text-sm font-medium text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          ) : null}

          <div className="pt-1 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[42px] px-4 py-2 bg-surface-container hover:bg-surface-container-high text-on-surface rounded-xl text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
            >
              {t('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[42px] px-5 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-sm font-semibold whitespace-nowrap shadow-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('Save Changes', 'সংরক্ষণ করুন')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
