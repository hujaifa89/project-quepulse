import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BellRing,
  BriefcaseMedical,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  DoorOpen,
  History,
  Megaphone,
  MessageSquareText,
  Monitor,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  Printer,
  Radio,
  ReceiptText,
  RotateCcw,
  Ticket,
  Timer,
  User,
  UserX,
  Volume2,
} from 'lucide-react';
import { PatientIntakeFields } from '../../components/queue/PatientIntakeFields';
import { StatusBadge } from '../../components/queue/StatusBadge';
import { TokenQrSlip } from '../../components/queue/TokenQrSlip';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { QueueListSkeleton } from '../../components/ui/skeleton';
import { Toast } from '../../components/ui/toast';
import { ApiClientError, generateIdempotencyKey } from '../../lib/api-client';
import type { SessionSnapshot, TokenSnapshot } from '../../lib/contracts/common';
import { SessionIdParamSchema } from '../../lib/contracts/sessions';
import type { SessionStateResponse } from '../../lib/contracts/state';
import { IssueTokenInputSchema } from '../../lib/contracts/tokens';
import { RequireStaffAuth } from '../auth/RequireStaffAuth';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import { useQueueLive } from '../queue/useQueueLive';
import { EditSessionScheduleDialog } from './EditSessionScheduleDialog';
import { formatElapsedMmSs } from './LiveQueueScreen';
import { StartQueueDialog } from './StartQueueDialog';
import {
  announceTokenCall,
  formatGenderLabel,
  formatVisitTypeLabel,
  getAllTokenIntakes,
  maskPhoneNumber,
  saveTokenIntake,
  type PatientGender,
  type PatientVisitType,
  type StaffPatientIntake,
} from './patientIntakeStorage';
import {
  addDaysIso,
  formatScheduleTime12h,
  getLocalDateIso,
  loadSessionSchedule,
  loadStaffWorkspace,
  saveSessionSchedule,
  saveStaffWorkspace,
  type StoredOrgSummary,
  type StoredSessionSchedule,
} from './workspaceStorage';

export interface StaffDashboardScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

function formatTodayHeader(nowMs: number, tz: string) {
  try {
    const date = new Date(nowMs);
    const en = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: tz || 'Asia/Dhaka',
    }).format(date);
    const bnDate = new Intl.DateTimeFormat('bn-BD', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: tz || 'Asia/Dhaka',
    }).format(date);
    const bnTime = new Intl.DateTimeFormat('bn-BD', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: tz || 'Asia/Dhaka',
    }).format(date);
    return { en: `Today, ${en}`, bn: `${bnDate} • ${bnTime}` };
  } catch {
    return { en: 'Today', bn: 'আজকের সেশন' };
  }
}

export function StaffDashboardScreen({
  auth,
  onNavigate,
}: StaffDashboardScreenProps) {
  const { isBn, t, n } = useLanguage();
  const [workspaceOrg, setWorkspaceOrg] = useState<StoredOrgSummary | null>(null);
  const [trackedSessionId, setTrackedSessionId] = useState<string | null>(null);
  const [manualSessionId, setManualSessionId] = useState('');
  const [manualSessionError, setManualSessionError] = useState<string | null>(null);
  const [showManualLoader, setShowManualLoader] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [intakes, setIntakes] = useState<Record<string, StaffPatientIntake>>(
    () => getAllTokenIntakes(),
  );
  const [lastIssuedToken, setLastIssuedToken] = useState<TokenSnapshot | null>(null);
  const [skippedTokens, setSkippedTokens] = useState<TokenSnapshot[]>([]);

  const [startDialogOpen, setStartDialogOpen] = useState(false);
  const [editScheduleOpen, setEditScheduleOpen] = useState(false);
  const [sessionSchedule, setSessionSchedule] =
    useState<StoredSessionSchedule | null>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [skipConfirmOpen, setSkipConfirmOpen] = useState(false);
  const [cancelConfirmToken, setCancelConfirmToken] =
    useState<TokenSnapshot | null>(null);
  const [recallConfirmToken, setRecallConfirmToken] =
    useState<TokenSnapshot | null>(null);
  const [undoConfirmOpen, setUndoConfirmOpen] = useState(false);

  const [tokenLabel, setTokenLabel] = useState('');
  const [tokenPhone, setTokenPhone] = useState('');
  const [tokenAge, setTokenAge] = useState('');
  const [tokenGender, setTokenGender] = useState<PatientGender | null>(null);
  const [tokenVisitType, setTokenVisitType] = useState<PatientVisitType>('new');
  const [tokenLabelError, setTokenLabelError] = useState<string | null>(null);
  const [tokenAgeError, setTokenAgeError] = useState<string | null>(null);

  const [skipReason, setSkipReason] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const issueCardRef = useRef<HTMLDivElement | null>(null);
  const userId = auth.user?.id ?? null;

  const persistWorkspace = useCallback(
    (org: StoredOrgSummary | null, activeSessionId: string | null) => {
      if (!userId) return;
      saveStaffWorkspace(userId, { org, activeSessionId });
    },
    [userId],
  );

  // Hydrate workspace selection on login/user change
  useEffect(() => {
    if (!userId) {
      setWorkspaceOrg(null);
      setTrackedSessionId(null);
      return;
    }
    const saved = loadStaffWorkspace(userId);
    setWorkspaceOrg(saved.org);
    setTrackedSessionId(saved.activeSessionId);
    if (saved.activeSessionId) {
      setManualSessionId(saved.activeSessionId);
    }
  }, [userId]);

  const fetchSessionState = useCallback(
    (targetSessionId: string) => auth.apiClient.getSessionState(targetSessionId),
    [auth.apiClient],
  );
  const getSessionVersion = useCallback(
    (next: SessionStateResponse) => next.session.version,
    [],
  );
  const getSessionChannel = useCallback(
    (next: SessionStateResponse) => next.session.public_channel,
    [],
  );
  const isSessionClosed = useCallback(
    (next: SessionStateResponse) => next.session.status === 'closed',
    [],
  );
  const handleDataApplied = useCallback(
    (next: SessionStateResponse) => {
      const prev = userId ? loadStaffWorkspace(userId).org : null;
      const merged: StoredOrgSummary = {
        ...next.org,
        timezone:
          prev?.id === next.org.id && prev.timezone
            ? prev.timezone
            : next.org.timezone,
        location: prev?.id === next.org.id ? prev.location : undefined,
        specialty: prev?.id === next.org.id ? prev.specialty : undefined,
      };
      setWorkspaceOrg(merged);
      persistWorkspace(merged, next.session.id);
    },
    [persistWorkspace, userId],
  );

  const live = useQueueLive<SessionStateResponse>({
    resourceKey: userId ? trackedSessionId : null,
    fetcher: fetchSessionState,
    getVersion: getSessionVersion,
    getChannel: getSessionChannel,
    isClosed: isSessionClosed,
    isNotFoundError: (err) =>
      err instanceof ApiClientError && err.code === 'NOT_FOUND',
    onDataApplied: handleDataApplied,
    realtimeDisabled: auth.mockMode,
  });

  const {
    data: state,
    loading: hydrating,
    connection,
    notFound: sessionNotFound,
    error: liveError,
    isOffline,
    isStale,
  } = live.state;

  const activeSessionKey = state?.session.id ?? null;
  useEffect(() => {
    setSessionSchedule(
      activeSessionKey ? loadSessionSchedule(activeSessionKey) : null,
    );
  }, [activeSessionKey]);

  // Live 1s elapsed timer when someone is serving
  const servingStartedAt = state?.serving_token?.serving_started_at ?? null;
  const sessionStatus = state?.session.status ?? null;
  useEffect(() => {
    if (!servingStartedAt || sessionStatus === 'closed') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [servingStartedAt, sessionStatus]);

  // Clear stale stored session reference if API returns NOT_FOUND
  useEffect(() => {
    if (sessionNotFound && trackedSessionId) {
      persistWorkspace(workspaceOrg, null);
      setTrackedSessionId(null);
    }
  }, [sessionNotFound, trackedSessionId, workspaceOrg, persistWorkspace]);

  const loadSessionState = useCallback(
    async (targetSessionId: string) => {
      if (targetSessionId === trackedSessionId) {
        return live.refetch({ force: true }).catch(() => null);
      }
      setTrackedSessionId(targetSessionId);
      return null;
    },
    [trackedSessionId, live],
  );

  const runAction = async (actionName: string, fn: () => Promise<void>) => {
    setBusyAction(actionName);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'STALE_VERSION' && state) {
        await loadSessionState(state.session.id).catch(() => undefined);
      }
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualSessionError(null);
    const parsed = SessionIdParamSchema.safeParse({ id: manualSessionId.trim() });
    if (!parsed.success) {
      setManualSessionError(
        t('Enter a valid session UUID.', 'সঠিক সেশন UUID লিখুন।'),
      );
      return;
    }
    await runAction('loadSession', async () => {
      await auth.apiClient.getSessionState(parsed.data.id);
      if (parsed.data.id === trackedSessionId) {
        await live.refetch({ force: true, throwOnError: true });
      } else {
        setTrackedSessionId(parsed.data.id);
      }
      setShowManualLoader(false);
      setNotice(t('Loaded live queue session.', 'লাইভ কিউ সেশন লোড হয়েছে।'));
    });
  };

  const handleSessionStarted = async (
    session: SessionSnapshot,
    schedule?: StoredSessionSchedule,
  ) => {
    setLastIssuedToken(null);
    setSkippedTokens([]);
    setManualSessionId(session.id);
    if (schedule) {
      saveSessionSchedule(session.id, schedule);
      setSessionSchedule(schedule);
      if (workspaceOrg) {
        const nextOrg: StoredOrgSummary = {
          ...workspaceOrg,
          location: schedule.location,
        };
        setWorkspaceOrg(nextOrg);
        persistWorkspace(nextOrg, session.id);
      }
    } else {
      setSessionSchedule(loadSessionSchedule(session.id));
    }
    if (session.id === trackedSessionId) {
      await live.refetch({ force: true, throwOnError: true });
    } else {
      setTrackedSessionId(session.id);
    }
    setNotice(
      t(
        `Started queue session "${session.name}".`,
        `"${session.name}" কিউ সেশন শুরু হয়েছে।`,
      ),
    );
  };

  const handleSaveSchedule = (next: StoredSessionSchedule) => {
    if (!state) return;
    saveSessionSchedule(state.session.id, next);
    setSessionSchedule(next);
    if (workspaceOrg) {
      const nextOrg: StoredOrgSummary = {
        ...workspaceOrg,
        location: next.location,
      };
      setWorkspaceOrg(nextOrg);
      persistWorkspace(nextOrg, state.session.id);
    }
    setNotice(
      t(
        'Session time and location updated.',
        'সেশনের সময় ও ঠিকানা আপডেট হয়েছে।',
      ),
    );
  };

  const handleIssueToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state) return;
    setTokenLabelError(null);
    setTokenAgeError(null);

    const parsedAge = tokenAge.trim() ? Number(tokenAge.trim()) : null;
    if (
      parsedAge !== null &&
      (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 130)
    ) {
      setTokenAgeError(t('Age must be 0–130.', 'বয়স ০–১৩০ এর মধ্যে হতে হবে।'));
      return;
    }

    const parsed = IssueTokenInputSchema.safeParse({
      label: tokenLabel.trim() || null,
    });
    if (!parsed.success) {
      setTokenLabelError(parsed.error.issues[0]?.message ?? 'Invalid label.');
      return;
    }

    const capturedIntake: StaffPatientIntake = {
      phone: tokenPhone.trim() || undefined,
      age: parsedAge,
      gender: tokenGender,
      visitType: tokenVisitType,
    };

    await runAction('issue', async () => {
      const issued = await auth.apiClient.issueToken(state.session.id, {
        label: parsed.data.label,
        idempotencyKey: generateIdempotencyKey(),
      });
      saveTokenIntake(issued.token.id, capturedIntake);
      setIntakes(getAllTokenIntakes());
      setLastIssuedToken(issued.token);
      setTokenLabel('');
      setTokenPhone('');
      setTokenAge('');
      setTokenGender(null);
      setTokenVisitType('new');
      await loadSessionState(state.session.id);
      setNotice(
        t(
          `Issued token #${issued.token.token_number}.`,
          `টোকেন #${n(issued.token.token_number)} ইস্যু হয়েছে।`,
        ),
      );
    });
  };

  const scrollToIssueForm = () => {
    issueCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const input = document.getElementById('token-label') as HTMLInputElement | null;
    input?.focus();
  };

  const servingIntake = state?.serving_token
    ? intakes[state.serving_token.id] ?? null
    : null;
  const servingMaskedPhone = maskPhoneNumber(servingIntake?.phone);
  const servingGenderLabel = formatGenderLabel(servingIntake?.gender, t);
  const servingVisitLabel = formatVisitTypeLabel(servingIntake?.visitType, t);
  const servingAgeGender = (() => {
    const parts: string[] = [];
    if (typeof servingIntake?.age === 'number') {
      parts.push(t(`${servingIntake.age}y`, `${n(servingIntake.age)} বছর`));
    }
    if (servingGenderLabel) parts.push(servingGenderLabel);
    return parts.join(' • ');
  })();

  const totalIssued = state?.session.last_token_number ?? 0;
  const completedCount = state
    ? Math.max(
        0,
        totalIssued -
          state.waiting_count -
          (state.serving_token ? 1 : 0) -
          skippedTokens.length,
      )
    : 0;
  const paceMinutes =
    state?.org.default_service_minutes ??
    workspaceOrg?.default_service_minutes ??
    7;
  const estRemainingMins = state ? state.waiting_count * paceMinutes : 0;
  const completionPct =
    totalIssued > 0
      ? Math.min(100, Math.round((completedCount / totalIssued) * 100))
      : 0;
  const issuedPct = totalIssued > 0 ? Math.min(100, Math.max(15, totalIssued * 4)) : 0;
  const skippedPct =
    totalIssued > 0
      ? Math.min(100, Math.round((skippedTokens.length / totalIssued) * 100))
      : 0;

  const todayHeader = useMemo(
    () => formatTodayHeader(nowMs, workspaceOrg?.timezone ?? 'Asia/Dhaka'),
    [nowMs, workspaceOrg?.timezone],
  );

  const connectionLabel =
    isOffline
      ? t('Offline', 'অফলাইন')
      : connection === 'live'
        ? t('Live • Realtime', 'লাইভ • রিয়েলটাইম')
        : connection === 'polling'
          ? t('Live • Polling', 'লাইভ • পোলিং')
          : connection === 'reconnecting'
            ? t('Reconnecting...', 'পুনঃসংযোগ হচ্ছে...')
            : t('Ready', 'প্রস্তুত');

  const operatorName = auth.user?.email
    ? auth.user.email.split('@')[0]
    : t('Reception Staff', 'রিসেপশন কর্মী');

  return (
    <RequireStaffAuth auth={auth} fromPath="/dashboard" onNavigate={onNavigate}>
      <main className="relative w-full overflow-x-clip px-4 py-5 sm:px-6 lg:px-7 max-w-[1440px] mx-auto space-y-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-1/4 w-96 h-96 bg-primary-fixed/25 rounded-full blur-3xl -z-10 print:hidden"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 -left-20 w-80 h-80 bg-secondary-fixed/20 rounded-full blur-3xl -z-10 print:hidden"
        />

        {/* Workspace Sub-Header & Live Diagnostic Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-3">
            {/* Today Date / Time Card */}
            <div className="bg-surface-container-lowest px-3.5 py-2 rounded-xl shadow-xs border border-outline-variant/15 flex items-center gap-2.5">
              <CalendarCheck
                className="h-5 w-5 text-primary shrink-0"
                aria-hidden="true"
              />
              <span className="text-[13px] font-semibold text-on-surface">
                {isBn ? todayHeader.bn : todayHeader.en}
              </span>
            </div>

            {/* Live Connection Status Card */}
            <div className="bg-surface-container-lowest px-3.5 py-2 rounded-xl shadow-xs border border-outline-variant/15 flex items-center gap-2">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                {!isOffline ? (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                ) : null}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isOffline ? 'bg-[#B91C1C]' : 'bg-primary'
                  }`}
                />
              </span>
              <span className="text-[13px] text-on-surface">
                {t('Connection:', 'সংযোগ:')}
              </span>
              <span className="font-mono text-xs font-bold text-primary">
                {connectionLabel}
              </span>
            </div>

            {/* Thermal Printer Ready Chip */}
            <div className="hidden xl:flex items-center gap-2 bg-surface-container-low px-3.5 py-2 rounded-xl text-xs text-on-surface-variant">
              <Printer className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
              <span>
                {t('58mm Thermal Slip •', '৫৮মিমি থার্মাল স্লিপ •')}{' '}
                <strong className="text-primary font-semibold">
                  {t('Ready', 'প্রস্তুত')}
                </strong>
              </span>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {workspaceOrg && (!state || state.session.status === 'closed') ? (
              <Button
                size="nav"
                onClick={() => setStartDialogOpen(true)}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('Start Queue Session', 'নতুন কিউ শুরু করুন')}</span>
              </Button>
            ) : null}

            <button
              type="button"
              onClick={() => onNavigate('/reports')}
              className="min-h-[44px] bg-surface-container-lowest hover:bg-surface-container-low text-on-surface text-[13px] font-semibold px-4 py-2.5 rounded-xl shadow-xs border border-outline-variant/25 whitespace-nowrap shrink-0 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ReceiptText
                className="h-4 w-4 text-primary shrink-0"
                aria-hidden="true"
              />
              <span>{t('Queue History', 'রিপোর্ট ও ইতিহাস')}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/onboarding')}
              className="min-h-[44px] bg-surface-container-low hover:bg-surface-container text-on-surface text-[13px] font-semibold px-4 py-2.5 rounded-xl whitespace-nowrap shrink-0 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <PlusCircle className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span>
                {workspaceOrg
                  ? t('New Chamber', 'নতুন চেম্বার')
                  : t('Create Chamber', 'চেম্বার তৈরি')}
              </span>
            </button>
          </div>
        </div>

        {/* Transient Sync / Action Toasts */}
        {isOffline || isStale ? (
          <Toast
            variant="error"
            title={
              isOffline
                ? t(
                    'Offline — showing last known queue data',
                    'অফলাইন — সর্বশেষ সংরক্ষিত কিউ তথ্য দেখানো হচ্ছে',
                  )
                : t(
                    'Connection briefly interrupted — reconnecting live sync',
                    'সংযোগ সাময়িকভাবে বিচ্ছিন্ন — লাইভ সিঙ্ক পুনরায় চালু হচ্ছে',
                  )
            }
            description={t(
              'Queue updates will resume automatically when your connection stabilizes.',
              'ইন্টারনেট সংযোগ স্বাভাবিক হলে স্বয়ংক্রিয়ভাবে লাইভ সিঙ্ক চালু হবে।',
            )}
            onDismiss={() => {
              live.clearError();
              void live.refetch({ force: true });
            }}
            className="print:hidden"
          />
        ) : !state && liveError ? (
          <Toast
            variant="error"
            title={t('Could Not Load Queue Session', 'কিউ সেশন লোড করা যায়নি')}
            description={liveError}
            onDismiss={() => {
              live.clearError();
              void live.refetch({ force: true });
            }}
            className="print:hidden"
          />
        ) : null}

        {error ? (
          <Toast
            variant="error"
            title={t('Action Error', 'অপারেশন ত্রুটি')}
            description={error}
            onDismiss={() => setError(null)}
            className="print:hidden"
          />
        ) : null}

        {notice ? (
          <Toast
            variant="success"
            title={notice}
            onDismiss={() => setNotice(null)}
            className="print:hidden"
          />
        ) : null}

        {hydrating ? (
          <QueueListSkeleton rows={3} />
        ) : state ? (
          /* ===================================================== */
          /* VIEW 1: ACTIVE QUEUE SESSION                          */
          /* ===================================================== */
          <div className="flex flex-col gap-6">
            {/* Session Bar */}
            <div className="bg-surface-container-lowest rounded-xl p-4 shadow-xs border border-outline-variant/15 flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-primary-container/10 flex items-center justify-center text-primary shrink-0">
                  <BriefcaseMedical className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-base sm:text-lg font-bold text-on-surface truncate">
                      {state.session.name}
                    </h1>
                    <StatusBadge status={state.session.status} />
                    {(() => {
                      const tz =
                        workspaceOrg?.timezone ||
                        state.org.timezone ||
                        'Asia/Dhaka';
                      const todayIso = getLocalDateIso(new Date(), tz);
                      const tomorrowIso = addDaysIso(todayIso, 1);
                      const displayDate =
                        sessionSchedule?.scheduledDate ?? state.session.session_date;
                      const displayTime = formatScheduleTime12h(
                        sessionSchedule?.scheduledTime,
                        isBn,
                      );
                      const isAdvance = displayDate > todayIso;
                      return (
                        <>
                          {isAdvance ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFF7ED] text-[#9A3412] border border-[#FED7AA]">
                              {displayDate === tomorrowIso
                                ? t('Tomorrow', 'আগামীকাল')
                                : t('Advance', 'অগ্রিম')}
                            </span>
                          ) : null}
                          <span className="font-mono text-[11px] text-on-surface-variant tabular-nums">
                            {n(displayDate)}
                            {displayTime ? ` • ${displayTime}` : ''} • v
                            {n(state.session.version)}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                  <p className="text-[11px] text-on-surface-variant truncate mt-0.5">
                    {state.org.name}
                    {(sessionSchedule?.location ?? workspaceOrg?.location)
                      ? ` • ${sessionSchedule?.location ?? workspaceOrg?.location}`
                      : ''}{' '}
                    • {t('Counter 1 Desk', 'কাউন্টার ১ ডেস্ক')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {state.session.status !== 'closed' ? (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setEditScheduleOpen(true)}
                    className="min-h-[40px] bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold px-3 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Pencil className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span>{t('Time & Location', 'সময় ও ঠিকানা')}</span>
                  </button>
                ) : null}
                {state.session.status === 'open' ? (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction('pause', async () => {
                        await auth.apiClient.setSessionStatus(state.session.id, {
                          status: 'paused',
                          expectedVersion: state.session.version,
                          idempotencyKey: generateIdempotencyKey(),
                        });
                        await loadSessionState(state.session.id);
                        setNotice(t('Session paused.', 'সেশন বিরতিতে রাখা হয়েছে।'));
                      })
                    }
                    className="min-h-[40px] bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <PauseCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('Pause Session', 'বিরতি দিন')}</span>
                  </button>
                ) : null}

                {state.session.status === 'paused' ? (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction('resume', async () => {
                        await auth.apiClient.setSessionStatus(state.session.id, {
                          status: 'open',
                          expectedVersion: state.session.version,
                          idempotencyKey: generateIdempotencyKey(),
                        });
                        await loadSessionState(state.session.id);
                        setNotice(t('Session resumed.', 'সেশন পুনরায় চালু হয়েছে।'));
                      })
                    }
                    className="min-h-[40px] bg-primary text-on-primary hover:bg-primary-container text-xs font-semibold px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('Resume Session', 'পুনরায় চালু করুন')}</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[40px] bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('Print Summary', 'সারসংক্ষেপ প্রিন্ট')}</span>
                </button>

                {state.session.status !== 'closed' ? (
                  <>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setCloseConfirmOpen(true)}
                      className="min-h-[40px] bg-[#FEE2E2]/80 hover:bg-[#FECACA] text-[#991B1B] text-xs font-semibold px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span>{t('Close Session', 'সেশন শেষ')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={scrollToIssueForm}
                      className="min-h-[40px] bg-primary text-on-primary hover:bg-primary-container text-xs font-semibold px-3.5 py-2 rounded-xl shadow-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('+ Issue Token', '+ নতুন টোকেন')}</span>
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {/* Hero Bento Section: 7 Cols Now Serving + 5 Cols Queue Control Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 print:hidden">
              {/* Left 7 Cols: NOW SERVING Card */}
              <div className="lg:col-span-7 bg-surface-container-lowest rounded-2xl p-6 shadow-sm border border-outline-variant/15 relative overflow-hidden flex flex-col justify-between gap-5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -bottom-8 w-44 h-44 bg-secondary-fixed/45 rounded-full blur-2xl"
                />

                <div className="relative flex items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 bg-secondary-fixed text-on-secondary-fixed px-3 py-1 rounded-full text-xs font-semibold mb-2.5">
                      <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className={isBn ? '' : 'uppercase'}>
                        {t('Now Serving', 'বর্তমানে চলছে')}
                      </span>
                    </div>
                    <h2 className="font-display text-base font-bold text-on-surface">
                      {t("Doctor's Consultation Room", 'ডাক্তারের পরামর্শ কক্ষ')}
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-0.5 tabular-nums">
                      {state.serving_token
                        ? (() => {
                            const elapsed = formatElapsedMmSs(
                              state.serving_token.serving_started_at,
                              nowMs,
                            );
                            return t(
                              `Patient inside • Elapsed: ${elapsed}`,
                              `রোগী কক্ষে প্রবেশ করেছেন • অতিবাহিত: ${n(elapsed)}`,
                            );
                          })()
                        : t(
                            'Chamber ready for next patient call',
                            'পরবর্তী রোগী ডাকার জন্য চেম্বার প্রস্তুত',
                          )}
                    </p>
                  </div>

                  <div className="bg-surface-container-low px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-on-surface shrink-0">
                    <DoorOpen
                      className="h-4 w-4 text-primary"
                      aria-hidden="true"
                    />
                    <span className="font-mono text-xs font-bold">
                      {t('Counter 01', 'কাউন্টার ০১')}
                    </span>
                  </div>
                </div>

                {/* Token Number Box + Patient Profile Callout */}
                <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="inline-flex items-baseline gap-1 bg-secondary-fixed/55 px-5 py-3.5 rounded-xl self-start shrink-0">
                    <span className="text-base font-bold text-[#7C3F00]">#</span>
                    <span className="font-mono text-[48px] sm:text-[54px] leading-none font-bold text-[#7C3F00] tracking-tight tabular-nums">
                      {state.serving_token
                        ? n(state.serving_token.token_number)
                        : '—'}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-xl font-bold text-on-surface truncate">
                        {state.serving_token
                          ? state.serving_token.label ||
                            t('Walk-in patient', 'সরাসরি রোগী')
                          : t('No patient inside', 'চেম্বারে কেউ নেই')}
                      </h3>
                      {servingAgeGender ? (
                        <span className="bg-surface-container text-on-surface px-2.5 py-0.5 rounded text-xs font-medium">
                          {servingAgeGender}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-on-surface-variant">
                      {servingMaskedPhone ? (
                        <span className="font-mono tabular-nums">
                          {t('Phone:', 'ফোন:')} {n(servingMaskedPhone)}
                        </span>
                      ) : null}
                      {servingMaskedPhone && servingVisitLabel ? (
                        <span aria-hidden="true">•</span>
                      ) : null}
                      {servingVisitLabel ? (
                        <span>
                          {t('Type:', 'ধরন:')} {servingVisitLabel}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Quick Action Triggers */}
                <div className="relative space-y-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        state.session.status !== 'open' ||
                        !state.serving_token
                      }
                      onClick={() => {
                        if (!state.serving_token) return;
                        announceTokenCall(
                          state.serving_token.token_number,
                          state.serving_token.label,
                          isBn,
                        );
                        setNotice(
                          t(
                            `Called token #${state.serving_token.token_number} again.`,
                            `টোকেন #${n(state.serving_token.token_number)} পুনরায় ডাকা হয়েছে।`,
                          ),
                        );
                      }}
                      className="min-h-[44px] bg-[#904D00] hover:bg-[#7C3F00] text-white px-4 py-2.5 rounded-xl text-[13px] font-semibold shadow-xs inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('Re-Call Patient', 'পুনরায় ডাকুন')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        busyAction !== null || state.session.status !== 'open'
                      }
                      onClick={() =>
                        void runAction('complete', async () => {
                          await auth.apiClient.advanceQueue(state.session.id, {
                            action: 'complete',
                            expectedVersion: state.session.version,
                            idempotencyKey: generateIdempotencyKey(),
                          });
                          await loadSessionState(state.session.id);
                        })
                      }
                      className="min-h-[44px] px-4 py-2.5 bg-primary hover:bg-primary-container text-on-primary text-[13px] font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span>{t('Next (Complete)', 'পরবর্তী (সম্পন্ন)')}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      disabled={
                        busyAction !== null || state.session.status !== 'open'
                      }
                      onClick={() => setUndoConfirmOpen(true)}
                      className="min-h-[44px] px-4 py-2.5 bg-surface-container hover:bg-surface-container-high text-on-surface text-[13px] font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('Undo (≤30s)', 'আনডু (≤৩০ সে.)')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        state.session.status !== 'open' ||
                        !state.serving_token
                      }
                      onClick={() => setSkipConfirmOpen(true)}
                      className="min-h-[44px] px-4 py-2.5 bg-surface-container hover:bg-surface-container-high text-[#B91C1C] text-[13px] font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <UserX className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('Mark Skipped', 'অনুপস্থিত চিহ্নিত')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right 5 Cols: Deep-Teal Queue Control Panel Master Card */}
              <div className="lg:col-span-5 bg-primary text-on-primary rounded-2xl p-6 shadow-lg relative overflow-hidden flex flex-col justify-between gap-5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-10 -top-10 w-40 h-40 bg-on-primary/10 rounded-full blur-xl"
                />

                <div className="relative">
                  <div className="flex items-center justify-between mb-2">
                    <span className="bg-on-primary/15 text-on-primary px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider">
                      {t('Live Operations', 'লাইভ কার্যক্রম')}
                    </span>
                    <Radio
                      className="h-5 w-5 text-on-primary-container"
                      aria-hidden="true"
                    />
                  </div>
                  <h2 className="font-display text-2xl sm:text-[28px] font-bold leading-tight mt-1">
                    {t('Queue Control Panel', 'কিউ কন্ট্রোল প্যানেল')}
                  </h2>
                  <p className="text-sm text-on-primary-container mt-1.5 leading-relaxed">
                    {t(
                      'Open the full desk view to call next patients, manage skips, and sync waiting room displays.',
                      'পূর্ণাঙ্গ স্ক্রিন, সিরিয়াল কল এবং ডিসপ্লে বোর্ড পরিচালনা করতে কন্ট্রোল প্যানেল খুলুন।',
                    )}
                  </p>
                </div>

                {/* Mini Live Stat Box */}
                <div className="relative grid grid-cols-2 gap-4 bg-on-primary/10 rounded-xl p-4">
                  <div>
                    <span className="text-[10px] text-on-primary-container uppercase font-semibold tracking-wider">
                      {t('In Waiting Line', 'অপেক্ষমাণ রোগী')}
                    </span>
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                      <span className="font-mono text-3xl sm:text-4xl font-bold text-on-primary tabular-nums">
                        {n(state.waiting_count)}
                      </span>
                      <span className="text-xs text-on-primary-container">
                        {t('patients', 'জন')}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-on-primary-container uppercase font-semibold tracking-wider">
                      {t('Est. Remaining', 'সম্ভাব্য অপেক্ষার সময়')}
                    </span>
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                      <span className="font-mono text-3xl sm:text-4xl font-bold text-on-primary tabular-nums">
                        {n(estRemainingMins)}
                      </span>
                      <span className="text-xs text-on-primary-container">
                        {t('mins', 'মিনিট')}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(`/queue/${state.session.id}`)}
                  className="relative min-h-[48px] w-full bg-surface-container-lowest text-primary hover:bg-surface-bright rounded-xl text-sm font-bold shadow-md flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer px-5 py-2.5"
                >
                  <span>{t('Open Control Panel', 'কন্ট্রোল প্যানেল খুলুন')}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Today's Session Numbers */}
            <section className="print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-on-surface">
                    {t("Today's Session Numbers", 'আজকের সেশনের সারসংক্ষেপ')}
                  </h2>
                </div>
                <span className="text-xs text-on-surface-variant">
                  {t(
                    'Auto-synced from Token Server',
                    'টোকেন সার্ভার থেকে স্বয়ংক্রিয়ভাবে সিঙ্ক',
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Metric 1: Tokens Issued Today */}
                <div className="bg-surface-container-lowest p-4 rounded-xl shadow-xs border border-outline-variant/15 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant">
                    <span className="text-[13px] font-medium">
                      {t('Tokens Issued Today', 'আজ ইস্যুকৃত টোকেন')}
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary">
                      <Ticket className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="font-mono text-3xl font-bold text-on-surface tracking-tight tabular-nums">
                      {n(totalIssued)}
                    </span>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      {t('Total serial tokens issued', 'মোট সংগৃহীত সিরিয়াল টোকেন')}
                    </p>
                  </div>
                  <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
                    <div
                      className="bg-primary h-full rounded-full transition-all"
                      style={{ width: `${issuedPct}%` }}
                    />
                  </div>
                </div>

                {/* Metric 2: Consultations Done */}
                <div className="bg-surface-container-lowest p-4 rounded-xl shadow-xs border border-outline-variant/15 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant">
                    <span className="text-[13px] font-medium">
                      {t('Consultations Done', 'সম্পন্ন পরামর্শ')}
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-3xl font-bold text-on-surface tracking-tight tabular-nums">
                        {n(completedCount)}
                      </span>
                      <span className="text-xs font-semibold text-primary tabular-nums">
                        / {n(completionPct)}% {t('Pace', 'হার')}
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      {t('Patients seen so far', 'দেখা শেষ হওয়া রোগী')}
                    </p>
                  </div>
                  <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
                    <div
                      className="bg-primary h-full rounded-full transition-all"
                      style={{ width: `${completionPct}%` }}
                    />
                  </div>
                </div>

                {/* Metric 3: Avg. Consult Pace */}
                <div className="bg-surface-container-lowest p-4 rounded-xl shadow-xs border border-outline-variant/15 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant">
                    <span className="text-[13px] font-medium">
                      {t('Avg. Consult Pace', 'গড় পরামর্শ সময়')}
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-tertiary">
                      <Timer className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-3xl font-bold text-on-surface tracking-tight tabular-nums">
                        {n(paceMinutes)}
                      </span>
                      <span className="text-xs font-medium text-on-surface-variant">
                        {t('min / patient', 'মিনিট / রোগী')}
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      {t('Average time per patient', 'রোগী প্রতি গড় সময়')}
                    </p>
                  </div>
                  <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
                    <div
                      className="bg-tertiary h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(20, paceMinutes * 6))}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Metric 4: Skipped / On Hold */}
                <div className="bg-surface-container-lowest p-4 rounded-xl shadow-xs border border-outline-variant/15 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant">
                    <span className="text-[13px] font-medium">
                      {t('Skipped / On Hold', 'স্কিপ / হোল্ড')}
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-[#7C3F00]">
                      <UserX className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-3xl font-bold text-[#7C3F00] tracking-tight tabular-nums">
                        {n(skippedTokens.length)}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#7C3F00]">
                        {skippedTokens[0]
                          ? t(
                              `#${skippedTokens[0].token_number} Skipped`,
                              `#${n(skippedTokens[0].token_number)} স্কিপ`,
                            )
                          : t('None skipped', 'কেউ স্কিপ নেই')}
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      {t('Held or absent patients', 'হোল্ড বা অনুপস্থিত রোগী')}
                    </p>
                  </div>
                  <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
                    <div
                      className="bg-[#FE932C] h-full rounded-full transition-all"
                      style={{ width: `${skippedPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Bottom Dual Column: Up Next Waiting Roster (8 cols) + Issue Token Now & Station (4 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 8 Cols: Up Next in Waiting Area */}
              <div className="lg:col-span-8 bg-surface-container-lowest rounded-2xl p-6 shadow-xs border border-outline-variant/15 print:hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-on-surface">
                      {t('Up Next in Waiting Area', 'অপেক্ষমাণ পরবর্তী রোগী')}
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      {t(
                        'Waiting queue list • Ready for instant serial call',
                        'পরবর্তী রোগী তালিকা • দ্রুত সিরিয়াল ডাকার জন্য প্রস্তুত',
                      )}
                    </p>
                  </div>
                  <span className="bg-surface-container-low text-primary px-3 py-1 rounded-full text-xs font-semibold tabular-nums">
                    {t(
                      `${state.waiting_tokens.length} Queued`,
                      `${n(state.waiting_tokens.length)} জন অপেক্ষায়`,
                    )}
                  </span>
                </div>

                {state.waiting_tokens.length === 0 ? (
                  <div className="rounded-xl bg-surface-container-low/60 p-8 text-center space-y-1.5">
                    <p className="text-sm font-semibold text-on-surface">
                      {t(
                        'No waiting patients in line yet',
                        'এই মুহূর্তে লাইনে কোনো অপেক্ষমাণ রোগী নেই',
                      )}
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      {t(
                        'Use "Issue Token Now" on the right to register the next patient and print a QR slip.',
                        'ডান পাশের "নতুন টোকেন ইস্যু" ফর্ম থেকে নতুন রোগীর টোকেন ও QR স্লিপ তৈরি করুন।',
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {state.waiting_tokens.map((tok, index) => {
                      const ahead = index + (state.serving_token ? 1 : 0);
                      const estMins = Math.max(1, ahead * paceMinutes);
                      const tokIntake = intakes[tok.id] ?? null;
                      const tokPhone = maskPhoneNumber(tokIntake?.phone);
                      const tokGender = formatGenderLabel(tokIntake?.gender, t);
                      const tokVisit = formatVisitTypeLabel(
                        tokIntake?.visitType,
                        t,
                      );
                      const metaParts: string[] = [];
                      if (typeof tokIntake?.age === 'number')
                        metaParts.push(
                          t(`${tokIntake.age}y`, `${n(tokIntake.age)} বছর`),
                        );
                      if (tokGender) metaParts.push(tokGender);
                      if (tokPhone) metaParts.push(tokPhone);
                      if (tokVisit) metaParts.push(tokVisit);

                      return (
                        <div
                          key={tok.id}
                          className="bg-surface-container-low/65 hover:bg-surface-container-low p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="bg-surface-container-lowest px-3 py-1.5 rounded-lg shadow-xs shrink-0">
                              <span className="font-mono text-base font-bold text-primary tabular-nums">
                                #{n(tok.token_number)}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-on-surface truncate">
                                {tok.label ||
                                  t('Walk-in patient', 'সরাসরি রোগী')}
                              </h3>
                              <p className="text-[11px] text-on-surface-variant truncate">
                                {metaParts.length > 0
                                  ? metaParts.join(' • ')
                                  : index === 0
                                    ? t('Next in line', 'পরবর্তী সিরিয়াল')
                                    : t(
                                        `#${index + 1} in waiting queue`,
                                        `লাইনে #${n(index + 1)}`,
                                      )}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="bg-surface-container-high text-tertiary px-3 py-1 rounded-full text-xs font-medium tabular-nums">
                              {t(
                                `Waiting ~${estMins}m`,
                                `অপেক্ষা ~${n(estMins)} মি.`,
                              )}
                            </span>

                            {index === 0 ? (
                              <button
                                type="button"
                                disabled={
                                  busyAction !== null ||
                                  state.session.status !== 'open'
                                }
                                onClick={() =>
                                  void runAction('complete', async () => {
                                    await auth.apiClient.advanceQueue(
                                      state.session.id,
                                      {
                                        action: 'complete',
                                        expectedVersion: state.session.version,
                                        idempotencyKey: generateIdempotencyKey(),
                                      },
                                    );
                                    await loadSessionState(state.session.id);
                                  })
                                }
                                className="min-h-[40px] px-3.5 py-2 bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <BellRing
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('Call Next', 'পরবর্তী ডাকুন')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(`/q/${tok.public_code}`)
                                }
                                className="min-h-[40px] px-3.5 py-2 bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                              >
                                <Bell
                                  className="h-3.5 w-3.5 text-primary shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('Queue Ready', 'সিরিয়াল প্রস্তুত')}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={
                                busyAction !== null ||
                                state.session.status === 'closed'
                              }
                              onClick={() => setCancelConfirmToken(tok)}
                              className="min-h-[40px] px-3 py-2 text-xs font-semibold text-on-surface-variant hover:text-[#B91C1C] hover:bg-[#FEE2E2]/60 rounded-xl inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {t('Cancel', 'বাতিল')}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Recently Skipped with Recall */}
                {skippedTokens.length > 0 ? (
                  <div className="mt-5 pt-5 border-t border-outline-variant/20 space-y-2.5">
                    <h3 className="text-sm font-bold text-on-surface">
                      {t(
                        `Recently Skipped (${skippedTokens.length})`,
                        `সাম্প্রতিক স্কিপ (${n(skippedTokens.length)})`,
                      )}
                    </h3>
                    {skippedTokens.map((tok) => (
                      <div
                        key={tok.id}
                        className="bg-[#FFF7ED] border border-[#FED7AA] p-3 rounded-xl flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono text-sm font-bold text-[#7C3F00]">
                            #{n(tok.token_number)}
                          </span>
                          <span className="text-sm font-medium text-on-surface truncate">
                            {tok.label || t('Walk-in patient', 'সরাসরি রোগী')}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={
                            busyAction !== null ||
                            state.session.status === 'closed'
                          }
                          onClick={() => setRecallConfirmToken(tok)}
                          className="min-h-[40px] px-3.5 py-2 bg-surface-container-lowest hover:bg-surface-container text-primary text-xs font-semibold rounded-xl border border-primary/25 inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {t('Recall to Tail', 'পুনরায় যুক্ত করুন')}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Right 4 Cols: Issue Token Now + Printable Slip + Reception Station Card */}
              <div className="lg:col-span-4 flex flex-col gap-4">
                <div
                  ref={issueCardRef}
                  className="bg-surface-container-lowest rounded-2xl p-5 shadow-xs border border-outline-variant/15 print:hidden"
                >
                  <div className="flex items-center justify-between mb-1">
                    <h2 className="font-display text-base font-bold text-on-surface">
                      {t('Issue Token Now', 'নতুন টোকেন ইস্যু')}
                    </h2>
                    <Printer
                      className="h-5 w-5 text-primary"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-xs text-on-surface-variant mb-4">
                    {t(
                      'Enter patient name and phone number to print a slip in one click.',
                      'নতুন রোগীর নাম ও মোবাইল নম্বর লিখে এক ক্লিকেই স্লিপ প্রিন্ট করুন।',
                    )}
                  </p>

                  <form
                    onSubmit={handleIssueToken}
                    noValidate
                    className="space-y-3.5"
                  >
                    <PatientIntakeFields
                      idPrefix="token"
                      name={tokenLabel}
                      onNameChange={(val) => {
                        setTokenLabel(val);
                        setTokenLabelError(null);
                      }}
                      nameError={tokenLabelError}
                      phone={tokenPhone}
                      onPhoneChange={setTokenPhone}
                      age={tokenAge}
                      onAgeChange={(val) => {
                        setTokenAge(val);
                        setTokenAgeError(null);
                      }}
                      ageError={tokenAgeError}
                      gender={tokenGender}
                      onGenderChange={setTokenGender}
                      visitType={tokenVisitType}
                      onVisitTypeChange={setTokenVisitType}
                      disabled={
                        busyAction !== null || state.session.status === 'closed'
                      }
                    />

                    <Button
                      type="submit"
                      className="w-full font-semibold shadow-xs"
                      loading={busyAction === 'issue'}
                      disabled={
                        busyAction !== null || state.session.status === 'closed'
                      }
                    >
                      <ReceiptText className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {t(
                          `Issue Token #${totalIssued + 1} & Print`,
                          `টোকেন #${n(totalIssued + 1)} ইস্যু ও প্রিন্ট করুন`,
                        )}
                      </span>
                    </Button>
                  </form>
                </div>

                {lastIssuedToken ? (
                  <TokenQrSlip
                    orgName={state.org.name}
                    chamberLocation={
                      sessionSchedule?.location ?? workspaceOrg?.location
                    }
                    sessionName={state.session.name}
                    token={lastIssuedToken}
                    intake={intakes[lastIssuedToken.id] ?? null}
                    servingNumber={state.serving_token?.token_number ?? null}
                    peopleAhead={state.waiting_count}
                    estimatedWaitMinutes={Math.max(
                      1,
                      state.waiting_count * paceMinutes,
                    )}
                  />
                ) : null}

                {/* Reception Desk #1 Live Station Card */}
                <div className="bg-surface-container-lowest rounded-xl p-4 shadow-xs border border-outline-variant/15 flex items-center justify-between gap-3 print:hidden">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-secondary-fixed flex items-center justify-center text-[#7C3F00] shrink-0">
                      <Monitor className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-on-surface truncate">
                        {t('Reception Desk #1', 'রিসেপশন ডেস্ক #১')}
                      </p>
                      <p className="text-[11px] text-on-surface-variant truncate">
                        {t('Operator:', 'অপারেটর:')} {operatorName}
                        {workspaceOrg?.location
                          ? ` • ${workspaceOrg.location}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <span className="bg-surface-container-high text-primary px-2.5 py-0.5 rounded text-xs font-semibold shrink-0">
                    {t('Active', 'সক্রিয়')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ===================================================== */
          /* VIEW 2: NO ACTIVE QUEUE VIEW (ATMOSPHERIC EMPTY STATE)*/
          /* ===================================================== */
          <div className="flex flex-col gap-6">
            <div className="bg-surface-container-lowest rounded-2xl p-8 sm:p-14 lg:p-16 shadow-xs border border-outline-variant/15 flex flex-col items-center justify-center text-center relative overflow-hidden">
              {/* Subtle Concentric Decorative Rings */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute w-96 h-96 rounded-full bg-surface-container-low/80"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute w-64 h-64 rounded-full bg-surface-container/70"
              />

              <div className="relative z-10 max-w-xl flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-primary-container/10 flex items-center justify-center text-primary mb-5 shadow-inner">
                  <CalendarDays className="h-8 w-8" aria-hidden="true" />
                </div>

                <span className="bg-surface-container-high text-on-surface-variant px-3.5 py-1 rounded-full text-xs font-semibold uppercase tracking-wider mb-4">
                  {t('Chamber Idle', 'চেম্বার প্রস্তুত')}
                </span>

                <h1 className="font-display text-2xl sm:text-[32px] font-bold tracking-tight text-on-surface leading-tight">
                  {t(
                    'No Active Queue Session Right Now',
                    'বর্তমানে কোনো সক্রিয় কিউ বা সিরিয়াল সেশন চালু নেই',
                  )}
                </h1>

                <p className="text-sm text-on-surface-variant mt-4 leading-relaxed max-w-lg">
                  {workspaceOrg
                    ? t(
                        `No active queue session for ${workspaceOrg.name}. Start today's morning or evening consultation queue to begin issuing serial tokens, printing slips for arriving patients, and syncing the chamber waiting room TV display.`,
                        `${workspaceOrg.name}-এর জন্য বর্তমানে কোনো সক্রিয় সেশন চালু নেই। সিরিয়াল টোকেন ইস্যু করা, রোগীদের স্লিপ প্রিন্ট করা এবং অপেক্ষমাণ কক্ষের টিভি ডিসপ্লে সিঙ্ক করতে আজকের সকাল বা সন্ধ্যার কিউ শুরু করুন।`,
                      )
                    : t(
                        "Create your clinic or chamber organization first, then start today's morning or evening consultation queue in one tap.",
                        'প্রথমে আপনার ক্লিনিক বা চেম্বার সেটআপ করুন, তারপর এক ক্লিকেই আজকের সকাল বা সন্ধ্যার সিরিয়াল সেশন চালু করুন।',
                      )}
                </p>

                {/* Primary & Secondary CTAs */}
                <div className="mt-7 flex flex-col sm:flex-row items-center gap-3 w-full justify-center">
                  {workspaceOrg ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setStartDialogOpen(true)}
                        className="min-h-[48px] w-full sm:w-auto px-6 py-2.5 bg-primary text-on-primary hover:bg-primary-container text-sm font-bold rounded-xl shadow-md inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {t("Start Today's Queue +", 'আজকের কিউ শুরু করুন +')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowManualLoader((prev) => !prev)}
                        className="min-h-[48px] w-full sm:w-auto px-6 py-2.5 bg-surface-container hover:bg-surface-container-high text-on-surface text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <History className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {t('Load Existing Session', 'পূর্বের সেশন লোড করুন')}
                        </span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate('/onboarding')}
                      className="min-h-[48px] w-full sm:w-auto px-6 py-2.5 bg-primary text-on-primary hover:bg-primary-container text-sm font-bold rounded-xl shadow-md inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {t(
                          'Create Chamber Organization',
                          'নতুন চেম্বার তৈরি করুন',
                        )}
                      </span>
                    </button>
                  )}
                </div>

                {/* Expandable Load Existing Session Form (no dead button!) */}
                {showManualLoader ? (
                  <form
                    onSubmit={handleLoadSession}
                    noValidate
                    className="mt-5 w-full max-w-md rounded-xl bg-surface-container-low p-4 text-left space-y-3 border border-outline-variant/25"
                  >
                    <Input
                      id="load-session-uuid"
                      label={t('Session UUID', 'সেশন UUID')}
                      value={manualSessionId}
                      onChange={(e) => setManualSessionId(e.target.value)}
                      placeholder="33333333-3333-4333-8333-333333333331"
                      error={manualSessionError}
                      disabled={busyAction !== null}
                    />
                    <Button
                      type="submit"
                      variant="default"
                      className="w-full"
                      loading={busyAction === 'loadSession'}
                      disabled={busyAction !== null || !manualSessionId.trim()}
                    >
                      {t('Load Session', 'সেশন লোড করুন')}
                    </Button>
                  </form>
                ) : null}

                {/* Quick Micro Metadata Bar */}
                <div className="mt-8 pt-5 border-t border-outline-variant/20 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-on-surface-variant">
                  <div className="flex items-center gap-1.5">
                    <User
                      className="h-4 w-4 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {t('Chamber:', 'চেম্বার:')}{' '}
                      <strong className="text-on-surface">
                        {workspaceOrg?.name ?? t('Setup Pending', 'সেটআপ বাকি')}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock
                      className="h-4 w-4 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {t('Base Pace:', 'গড় গতি:')}{' '}
                      <strong className="text-on-surface">
                        {n(workspaceOrg?.default_service_minutes ?? 7)}{' '}
                        {t('min / patient', 'মিনিট / রোগী')}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <DoorOpen
                      className="h-4 w-4 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {t('Counter:', 'কাউন্টার:')}{' '}
                      <strong className="text-on-surface">
                        {t('Counter 1', 'কাউন্টার ১')} •{' '}
                        {workspaceOrg?.timezone ?? 'Asia/Dhaka'}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 3 Hardware & Readiness Informational Cards Below Empty State */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/15">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-3">
                  <Printer className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="font-display text-[15px] font-bold text-on-surface">
                  {t('Thermal Printer Ready', 'থার্মাল প্রিন্টার প্রস্তুত')}
                </h2>
                <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                  {t(
                    '58mm & 80mm ESC/POS thermal receipt slips and A6 sheets generate automatically on every token issue.',
                    'প্রতিটি টোকেন ইস্যু করার সাথে সাথে ৫৮ মিমি ও ৮০ মিমি ESC/POS থার্মাল রিসিট এবং A6 স্লিপ স্বয়ংক্রিয়ভাবে তৈরি হয়।',
                  )}
                </p>
              </div>

              <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/15">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-tertiary mb-3">
                  <Monitor className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="font-display text-[15px] font-bold text-on-surface">
                  {t('Waiting Room TV Display', 'অপেক্ষমাণ কক্ষের টিভি ডিসপ্লে')}
                </h2>
                <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                  {t(
                    'Live patient QR pages and chamber waiting room monitors stay synchronized automatically via real-time updates.',
                    'রিয়েল-টাইম আপডেটের মাধ্যমে রোগীর লাইভ QR পেজ এবং চেম্বারের টিভি মনিটর স্বয়ংক্রিয়ভাবে সিঙ্ক থাকে।',
                  )}
                </p>
              </div>

              <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/15">
                <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-[#7C3F00] mb-3">
                  <MessageSquareText className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="font-display text-[15px] font-bold text-on-surface">
                  {t('Bangla SMS Alerts (Active)', 'বাংলা এসএমএস অ্যালার্ট (সক্রিয়)')}
                </h2>
                <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                  {t(
                    `Patients automatically receive near-turn alerts when ≤ ${workspaceOrg?.near_turn_threshold ?? 3} tokens remain ahead with live estimated wait time.`,
                    `সামনে ≤ ${n(workspaceOrg?.near_turn_threshold ?? 3)} জন রোগী বাকি থাকলে স্বয়ংক্রিয়ভাবে লাইভ অপেক্ষার সময়সহ অ্যালার্ট পাঠানো হয়।`,
                  )}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* S6 Start Queue Dialog */}
        <StartQueueDialog
          open={startDialogOpen}
          onClose={() => setStartDialogOpen(false)}
          orgId={workspaceOrg?.id ?? null}
          orgName={workspaceOrg?.name ?? null}
          orgLocation={workspaceOrg?.location ?? null}
          defaultMinutes={workspaceOrg?.default_service_minutes ?? 7}
          timezone={workspaceOrg?.timezone ?? 'Asia/Dhaka'}
          auth={auth}
          onSessionStarted={handleSessionStarted}
        />

        {/* Edit Active Session Time & Location */}
        {state ? (
          <EditSessionScheduleDialog
            open={editScheduleOpen}
            onClose={() => setEditScheduleOpen(false)}
            sessionName={state.session.name}
            initialDate={
              sessionSchedule?.scheduledDate ?? state.session.session_date
            }
            initialTime={sessionSchedule?.scheduledTime}
            initialLocation={
              sessionSchedule?.location ?? workspaceOrg?.location ?? ''
            }
            timezone={
              workspaceOrg?.timezone || state.org.timezone || 'Asia/Dhaka'
            }
            onSave={handleSaveSchedule}
          />
        ) : null}

        {/* Close Session Confirmation */}
        <Dialog
          open={closeConfirmOpen}
          onClose={() => {
            if (busyAction !== 'close') setCloseConfirmOpen(false);
          }}
          title={t('Close active queue session?', 'চলমান কিউ সেশন বন্ধ করবেন?')}
          description={t(
            'Closing ends the session permanently, marks any currently serving token as interrupted, and cancels remaining waiting tokens.',
            'সেশন বন্ধ করলে এটি স্থায়ীভাবে শেষ হবে, চলমান সিরিয়াল স্থগিত হিসেবে চিহ্নিত হবে এবং বাকি অপেক্ষমাণ টোকেনগুলো বাতিল হবে।',
          )}
          footer={
            <>
              <Button
                variant="ghost"
                disabled={busyAction === 'close'}
                onClick={() => setCloseConfirmOpen(false)}
              >
                {t('Keep Open', 'চালু রাখুন')}
              </Button>
              <Button
                variant="destructive"
                loading={busyAction === 'close'}
                disabled={busyAction === 'close' || !state}
                onClick={() => {
                  if (!state) return;
                  void runAction('close', async () => {
                    await auth.apiClient.setSessionStatus(state.session.id, {
                      status: 'closed',
                      expectedVersion: state.session.version,
                      idempotencyKey: generateIdempotencyKey(),
                    });
                    setCloseConfirmOpen(false);
                    await loadSessionState(state.session.id);
                    setNotice(t('Session closed.', 'সেশন বন্ধ করা হয়েছে।'));
                  });
                }}
              >
                {t('Confirm Close', 'বন্ধ নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-on-surface-variant">
            {t(
              'Public patient links remain viewable for 12 hours after closing so patients know the session has ended.',
              'সেশন বন্ধ হওয়ার পরও ১২ ঘণ্টা পর্যন্ত রোগীর লিংক খোলা থাকবে যাতে তারা জানতে পারেন আজকের সেশন শেষ হয়েছে।',
            )}
          </p>
        </Dialog>

        {/* Skip Serving Confirmation (with optional skip reason) */}
        <Dialog
          open={skipConfirmOpen}
          onClose={() => {
            if (busyAction !== 'skip') setSkipConfirmOpen(false);
          }}
          title={
            state?.serving_token
              ? t(
                  `Skip token #${state.serving_token.token_number}?`,
                  `টোকেন #${n(state.serving_token.token_number)} স্কিপ করবেন?`,
                )
              : t('Skip current token?', 'বর্তমান টোকেন স্কিপ করবেন?')
          }
          description={t(
            'Skipping marks this patient as skipped and immediately calls the next waiting token.',
            'স্কিপ করলে এই রোগী বাদ হিসেবে চিহ্নিত হবেন এবং সাথে সাথে পরবর্তী অপেক্ষমাণ রোগীকে ডাকা হবে।',
          )}
          footer={
            <>
              <Button
                variant="ghost"
                disabled={busyAction === 'skip'}
                onClick={() => setSkipConfirmOpen(false)}
              >
                {t('Keep Serving', 'চালু রাখুন')}
              </Button>
              <Button
                variant="destructive"
                loading={busyAction === 'skip'}
                disabled={busyAction === 'skip' || !state?.serving_token}
                onClick={() => {
                  if (!state?.serving_token) return;
                  const currentServing = state.serving_token;
                  void runAction('skip', async () => {
                    await auth.apiClient.advanceQueue(state.session.id, {
                      action: 'skip',
                      expectedVersion: state.session.version,
                      idempotencyKey: generateIdempotencyKey(),
                      reason: skipReason.trim() || null,
                    });
                    setSkippedTokens((prev) => [
                      { ...currentServing, status: 'skipped' },
                      ...prev.filter((item) => item.id !== currentServing.id),
                    ]);
                    setSkipReason('');
                    setSkipConfirmOpen(false);
                    await loadSessionState(state.session.id);
                    setNotice(
                      t(
                        `Skipped token #${currentServing.token_number}.`,
                        `টোকেন #${n(currentServing.token_number)} স্কিপ করা হয়েছে।`,
                      ),
                    );
                  });
                }}
              >
                {t('Confirm Skip', 'স্কিপ নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Input
              id="skip-reason"
              label={t('Optional Skip Reason', 'স্কিপের কারণ (ঐচ্ছিক)')}
              value={skipReason}
              onChange={(e) => setSkipReason(e.target.value)}
              placeholder={t(
                'e.g. Patient stepped outside',
                'যেমন: রোগী বাইরে গিয়েছেন',
              )}
              maxLength={120}
              disabled={busyAction === 'skip'}
            />
            <p className="text-xs text-on-surface-variant">
              {t(
                'You can recall this skipped token back to the queue tail later.',
                'পরে যেকোনো সময় এই টোকেন আবার লাইনের শেষে যুক্ত করতে পারবেন।',
              )}
            </p>
          </div>
        </Dialog>

        {/* Cancel Waiting Token Confirmation */}
        <Dialog
          open={cancelConfirmToken !== null}
          onClose={() => {
            if (!busyAction?.startsWith('cancel:')) {
              setCancelConfirmToken(null);
            }
          }}
          title={
            cancelConfirmToken
              ? t(
                  `Cancel token #${cancelConfirmToken.token_number}?`,
                  `টোকেন #${n(cancelConfirmToken.token_number)} বাতিল করবেন?`,
                )
              : t('Cancel waiting token?', 'অপেক্ষমাণ টোকেন বাতিল করবেন?')
          }
          description={t(
            'Cancelling permanently removes this token from the waiting queue.',
            'বাতিল করলে এই টোকেন অপেক্ষমাণ তালিকা থেকে স্থায়ীভাবে বাদ যাবে।',
          )}
          footer={
            <>
              <Button
                variant="ghost"
                disabled={Boolean(busyAction?.startsWith('cancel:'))}
                onClick={() => setCancelConfirmToken(null)}
              >
                {t('Keep Waiting', 'অপেক্ষায় রাখুন')}
              </Button>
              <Button
                variant="destructive"
                loading={Boolean(busyAction?.startsWith('cancel:'))}
                disabled={
                  Boolean(busyAction?.startsWith('cancel:')) ||
                  !cancelConfirmToken ||
                  !state
                }
                onClick={() => {
                  if (!state || !cancelConfirmToken) return;
                  const tok = cancelConfirmToken;
                  void runAction(`cancel:${tok.id}`, async () => {
                    await auth.apiClient.cancelToken(tok.id, {
                      expectedVersion: state.session.version,
                      idempotencyKey: generateIdempotencyKey(),
                    });
                    setCancelConfirmToken(null);
                    await loadSessionState(state.session.id);
                    setNotice(
                      t(
                        `Cancelled token #${tok.token_number}.`,
                        `টোকেন #${n(tok.token_number)} বাতিল করা হয়েছে।`,
                      ),
                    );
                  });
                }}
              >
                {t('Confirm Cancel', 'বাতিল নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-on-surface-variant">
            {t(
              'The patient will need a new token slip to rejoin the queue.',
              'আবার সিরিয়ালে যুক্ত হতে রোগীর নতুন টোকেন স্লিপ প্রয়োজন হবে।',
            )}
          </p>
        </Dialog>

        {/* Recall Skipped Token Confirmation */}
        <Dialog
          open={recallConfirmToken !== null}
          onClose={() => {
            if (!busyAction?.startsWith('recall:')) {
              setRecallConfirmToken(null);
            }
          }}
          title={
            recallConfirmToken
              ? t(
                  `Recall token #${recallConfirmToken.token_number} to queue tail?`,
                  `টোকেন #${n(recallConfirmToken.token_number)} আবার লাইনের শেষে যুক্ত করবেন?`,
                )
              : t('Recall skipped token?', 'স্কিপ হওয়া টোকেন পুনরায় যুক্ত করবেন?')
          }
          description={t(
            'Recalling returns this skipped patient to the end of the waiting queue while preserving their token number.',
            'আগের টোকেন নম্বর ঠিক রেখে এই রোগীকে পুনরায় অপেক্ষমাণ তালিকার শেষে যুক্ত করা হবে।',
          )}
          footer={
            <>
              <Button
                variant="ghost"
                disabled={Boolean(busyAction?.startsWith('recall:'))}
                onClick={() => setRecallConfirmToken(null)}
              >
                {t('Keep Skipped', 'স্কিপ রাখুন')}
              </Button>
              <Button
                loading={Boolean(busyAction?.startsWith('recall:'))}
                disabled={
                  Boolean(busyAction?.startsWith('recall:')) ||
                  !recallConfirmToken ||
                  !state
                }
                onClick={() => {
                  if (!state || !recallConfirmToken) return;
                  const tok = recallConfirmToken;
                  void runAction(`recall:${tok.id}`, async () => {
                    await auth.apiClient.recallToken(tok.id, {
                      expectedVersion: state.session.version,
                      idempotencyKey: generateIdempotencyKey(),
                    });
                    setSkippedTokens((prev) =>
                      prev.filter((item) => item.id !== tok.id),
                    );
                    setRecallConfirmToken(null);
                    await loadSessionState(state.session.id);
                    setNotice(
                      t(
                        `Recalled token #${tok.token_number} to queue tail.`,
                        `টোকেন #${n(tok.token_number)} লাইনের শেষে পুনরায় যুক্ত হয়েছে।`,
                      ),
                    );
                  });
                }}
              >
                {t('Confirm Recall', 'পুনরায় যুক্ত নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-on-surface-variant">
            {t(
              `Token #${recallConfirmToken?.token_number} will become waiting again at the back of the line.`,
              `টোকেন #${n(recallConfirmToken?.token_number ?? '')} আবার লাইনের শেষে অপেক্ষমাণ হিসেবে যুক্ত হবে।`,
            )}
          </p>
        </Dialog>

        {/* Undo Last Advance Confirmation */}
        <Dialog
          open={undoConfirmOpen}
          onClose={() => {
            if (busyAction !== 'undo') setUndoConfirmOpen(false);
          }}
          title={t('Undo last queue advance?', 'সর্বশেষ ধাপ পূর্বাবস্থায় ফেরাবেন?')}
          description={t(
            'Reverts the immediately latest Complete or Skip action if it occurred within the last 30 seconds.',
            'গত ৩০ সেকেন্ডের মধ্যে করা সর্বশেষ সম্পন্ন বা স্কিপ অ্যাকশনটি পূর্বাবস্থায় ফিরিয়ে আনবে।',
          )}
          footer={
            <>
              <Button
                variant="ghost"
                disabled={busyAction === 'undo'}
                onClick={() => setUndoConfirmOpen(false)}
              >
                {t('Keep Current', 'বর্তমান অবস্থা রাখুন')}
              </Button>
              <Button
                loading={busyAction === 'undo'}
                disabled={busyAction === 'undo' || !state}
                onClick={() => {
                  if (!state) return;
                  void runAction('undo', async () => {
                    const undone = await auth.apiClient.undoLastAction(
                      state.session.id,
                      {
                        expectedVersion: state.session.version,
                        idempotencyKey: generateIdempotencyKey(),
                      },
                    );
                    if (undone.serving_token) {
                      setSkippedTokens((prev) =>
                        prev.filter((item) => item.id !== undone.serving_token?.id),
                      );
                    }
                    setUndoConfirmOpen(false);
                    await loadSessionState(state.session.id);
                    setNotice(
                      t(
                        `Undid ${undone.undone_action}.`,
                        'সর্বশেষ ধাপ পূর্বাবস্থায় ফেরানো হয়েছে।',
                      ),
                    );
                  });
                }}
              >
                {t('Confirm Undo', 'পূর্বাবস্থায় ফেরানো নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-on-surface-variant">
            {t(
              'The previous serving patient will be restored and any newly called waiting token will return to waiting.',
              'আগের চলমান রোগী পুনরায় সক্রিয় হবে এবং নতুন ডাকা টোকেনটি আবার অপেক্ষমাণ তালিকায় ফিরে যাবে।',
            )}
          </p>
        </Dialog>
      </main>
    </RequireStaffAuth>
  );
}
