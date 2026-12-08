import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCheck,
  ClipboardList,
  Clock,
  FileEdit,
  Gauge,
  Headphones,
  Hourglass,
  ListOrdered,
  Loader2,
  Megaphone,
  MoreHorizontal,
  Pause,
  PauseCircle,
  Play,
  Printer,
  RotateCcw,
  SkipForward,
  Star,
  Ticket,
  TicketPlus,
  Timer,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import { ConnectionBadge } from '../../components/queue/ConnectionBadge';
import { PatientIntakeFields } from '../../components/queue/PatientIntakeFields';
import { QueueListItem } from '../../components/queue/QueueListItem';
import { StatusBadge } from '../../components/queue/StatusBadge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Dialog } from '../../components/ui/dialog';
import { EmptyState } from '../../components/ui/empty-state';
import { Input } from '../../components/ui/input';
import { QueueListSkeleton } from '../../components/ui/skeleton';
import { Toast } from '../../components/ui/toast';
import { ApiClientError, generateIdempotencyKey } from '../../lib/api-client';
import type { TokenSnapshot } from '../../lib/contracts/common';
import { AdvanceQueueInputSchema } from '../../lib/contracts/queue';
import { SessionIdParamSchema } from '../../lib/contracts/sessions';
import type { SessionStateResponse } from '../../lib/contracts/state';
import { IssueTokenInputSchema } from '../../lib/contracts/tokens';
import { RequireStaffAuth } from '../auth/RequireStaffAuth';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import { useQueueLive } from '../queue/useQueueLive';
import { TokenIssuedSheet } from './TokenIssuedSheet';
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
import { EditSessionScheduleDialog } from './EditSessionScheduleDialog';
import {
  addDaysIso,
  formatScheduleTime12h,
  getLocalDateIso,
  loadSessionSchedule,
  loadStaffWorkspace,
  saveSessionSchedule,
  saveStaffWorkspace,
  type StoredSessionSchedule,
} from './workspaceStorage';

export interface LiveQueueScreenProps {
  sessionId: string;
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
  realtimeDisabled?: boolean;
  loadSupabaseClient?: () => Promise<SupabaseClient>;
}

const SKIP_PRESET_REASONS = [
  {
    en: 'Patient not responding in waiting lobby',
    bn: 'অপেক্ষমাণ লবিতে ডাকার পর রোগীর সাড়া নেই',
  },
  {
    en: 'Investigation / lab test report still pending',
    bn: 'ল্যাব টেস্ট বা পরীক্ষার রিপোর্ট এখনও বাকি',
  },
  {
    en: 'Patient requested temporary delay',
    bn: 'রোগী সাময়িক বিলম্বের অনুরোধ করেছেন',
  },
] as const;

export function formatElapsedMmSs(
  startedAtIso: string | null | undefined,
  nowMs: number,
): string {
  if (!startedAtIso) {
    return '00:00';
  }
  const startedMs = Date.parse(startedAtIso);
  if (Number.isNaN(startedMs)) {
    return '00:00';
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatClockTime(nowMs: number, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: timezone || 'Asia/Dhaka',
    }).format(new Date(nowMs));
  } catch {
    return new Date(nowMs).toLocaleTimeString('en-US', { hour12: true });
  }
}

function formatExpectedFinish(
  nowMs: number,
  remainingMinutes: number,
  timezone: string,
): string {
  const target = new Date(nowMs + Math.max(0, remainingMinutes) * 60_000);
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: timezone || 'Asia/Dhaka',
    }).format(target);
  } catch {
    return target.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }
}

export function LiveQueueScreen({
  sessionId,
  auth,
  onNavigate,
  realtimeDisabled,
  loadSupabaseClient,
}: LiveQueueScreenProps) {
  const { isBn, t, n } = useLanguage();
  const validParam = SessionIdParamSchema.safeParse({ id: sessionId });
  const validSessionId = validParam.success ? validParam.data.id : null;

  const [nowMs, setNowMs] = useState(() => Date.now());

  // Staff-side patient intake map keyed by tokenId (never sent to public API)
  const [intakes, setIntakes] = useState<Record<string, StaffPatientIntake>>(
    () => getAllTokenIntakes(),
  );
  const [showAllWaiting, setShowAllWaiting] = useState(false);

  // Local staff desk helpers (priority markers & quick desk notes per token)
  const [priorityTokenIds, setPriorityTokenIds] = useState<Record<string, boolean>>(
    {},
  );
  const [tokenNotes, setTokenNotes] = useState<Record<string, string>>({});
  const [noteModalToken, setNoteModalToken] = useState<TokenSnapshot | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [callingFeedback, setCallingFeedback] = useState(false);

  // S8 success sheet & last issued slip tracking
  const [issuedSheetToken, setIssuedSheetToken] = useState<TokenSnapshot | null>(
    null,
  );
  const [lastIssuedToken, setLastIssuedToken] = useState<TokenSnapshot | null>(
    null,
  );
  const [skippedTokens, setSkippedTokens] = useState<TokenSnapshot[]>([]);

  // Form & dialog state
  const [tokenLabel, setTokenLabel] = useState('');
  const [tokenPhone, setTokenPhone] = useState('');
  const [tokenAge, setTokenAge] = useState('');
  const [tokenGender, setTokenGender] = useState<PatientGender | null>(null);
  const [tokenVisitType, setTokenVisitType] = useState<PatientVisitType>('new');
  const [tokenLabelError, setTokenLabelError] = useState<string | null>(null);
  const [tokenAgeError, setTokenAgeError] = useState<string | null>(null);

  const [skipDialogOpen, setSkipDialogOpen] = useState(false);
  const [skipReason, setSkipReason] = useState('');
  const [skipReasonError, setSkipReasonError] = useState<string | null>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [cancelConfirmToken, setCancelConfirmToken] =
    useState<TokenSnapshot | null>(null);
  const [recallConfirmToken, setRecallConfirmToken] =
    useState<TokenSnapshot | null>(null);
  const [undoConfirmOpen, setUndoConfirmOpen] = useState(false);
  const [undoWindow, setUndoWindow] = useState<{
    action: 'queue.complete' | 'queue.skip';
    tokenNumber: number | null;
    expiresAtMs: number;
  } | null>(null);

  // Action feedback
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const issueInputRef = useRef<HTMLInputElement | null>(null);
  const callTimerRef = useRef<number | null>(null);
  // Synchronous double-click lock & per-intent idempotency keys
  const inFlightRef = useRef(false);
  const issueAttemptRef = useRef(0);
  const intentKeysRef = useRef<
    Record<string, { signature: string; key: string }>
  >({});

  const [editScheduleOpen, setEditScheduleOpen] = useState(false);
  const [sessionSchedule, setSessionSchedule] =
    useState<StoredSessionSchedule | null>(() => loadSessionSchedule(sessionId));
  const [locationOverride, setLocationOverride] = useState<string | undefined>(
    undefined,
  );

  const userId = auth.user?.id ?? null;
  const workspaceOrg = userId ? loadStaffWorkspace(userId).org : null;
  const chamberLocation =
    sessionSchedule?.location ?? locationOverride ?? workspaceOrg?.location;

  useEffect(() => {
    setSessionSchedule(loadSessionSchedule(sessionId));
    setLocationOverride(undefined);
  }, [sessionId]);

  const handleSaveSchedule = useCallback(
    (next: StoredSessionSchedule) => {
      saveSessionSchedule(sessionId, next);
      setSessionSchedule(next);
      setLocationOverride(next.location);
      if (userId) {
        const saved = loadStaffWorkspace(userId);
        if (saved.org) {
          saveStaffWorkspace(userId, {
            org: { ...saved.org, location: next.location },
            activeSessionId: saved.activeSessionId,
          });
        }
      }
      setNotice(
        t(
          'Session time and location updated.',
          'সেশনের সময় ও ঠিকানা আপডেট হয়েছে।',
        ),
      );
    },
    [sessionId, userId, t],
  );

  useEffect(() => {
    return () => {
      if (callTimerRef.current !== null) {
        window.clearTimeout(callTimerRef.current);
      }
    };
  }, []);

  const getIntentKey = useCallback((channel: string, signature: string) => {
    const existing = intentKeysRef.current[channel];
    if (existing && existing.signature === signature) {
      return existing.key;
    }
    const fresh = generateIdempotencyKey();
    intentKeysRef.current[channel] = { signature, key: fresh };
    return fresh;
  }, []);

  const clearIntentKey = useCallback((channel: string) => {
    delete intentKeysRef.current[channel];
  }, []);

  const fetchSessionState = useCallback(
    (targetId: string) => auth.apiClient.getSessionState(targetId),
    [auth.apiClient],
  );
  const getSessionVersion = useCallback(
    (s: SessionStateResponse) => s.session.version,
    [],
  );
  const getSessionChannel = useCallback(
    (s: SessionStateResponse) => s.session.public_channel,
    [],
  );
  const isSessionClosed = useCallback(
    (s: SessionStateResponse) => s.session.status === 'closed',
    [],
  );
  const handleDataApplied = useCallback(
    (next: SessionStateResponse) => {
      if (userId) {
        saveStaffWorkspace(userId, {
          org: next.org,
          activeSessionId: next.session.id,
        });
      }
    },
    [userId],
  );

  const live = useQueueLive<SessionStateResponse>({
    resourceKey: userId && validSessionId ? validSessionId : null,
    fetcher: fetchSessionState,
    getVersion: getSessionVersion,
    getChannel: getSessionChannel,
    isClosed: isSessionClosed,
    onDataApplied: handleDataApplied,
    realtimeDisabled: realtimeDisabled ?? (auth.mockMode && !loadSupabaseClient),
    loadSupabaseClient,
  });

  const {
    data: state,
    loading: hydrating,
    error: loadError,
    connection,
    isOffline,
    isStale,
  } = live.state;

  const loadSessionState = useCallback(
    async (_targetId: string, force = false) => {
      return live.refetch({ force }).catch(() => null);
    },
    [live],
  );

  // Live 1s elapsed timer for serving_token.serving_started_at and 30s undo countdown
  const servingStartedAt = state?.serving_token?.serving_started_at ?? null;
  const sessionStatus = state?.session.status ?? null;
  const hasActiveUndoWindow = undoWindow !== null;

  useEffect(() => {
    if ((!servingStartedAt && !hasActiveUndoWindow) || sessionStatus === 'closed') {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [servingStartedAt, hasActiveUndoWindow, sessionStatus]);

  const remainingUndoSec = undoWindow
    ? Math.max(0, Math.ceil((undoWindow.expiresAtMs - nowMs) / 1000))
    : null;

  const executeProtectedAction = async (
    actionName: string,
    fn: () => Promise<void>,
  ) => {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setBusyAction(actionName);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        err.code === 'STALE_VERSION' &&
        validSessionId
      ) {
        setError(
          t(
            'Queue state was updated by another operator. Refreshed the latest serial.',
            'অন্য অপারেটর কিউ আপডেট করেছেন। সর্বশেষ সিরিয়াল রিফ্রেশ করা হয়েছে।',
          ),
        );
        await loadSessionState(validSessionId, true).catch(() => undefined);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : t('Operation failed.', 'অপারেশন ব্যর্থ হয়েছে।'),
        );
      }
    } finally {
      inFlightRef.current = false;
      setBusyAction(null);
    }
  };

  const handleNext = () => {
    if (!state || state.session.status !== 'open') return;
    if (!state.serving_token && state.waiting_count === 0) return;

    const sig = `${state.session.id}:${state.session.version}:complete`;
    const idempotencyKey = getIntentKey('next', sig);

    const prevServingNumber = state.serving_token?.token_number ?? null;
    void executeProtectedAction('next', async () => {
      const res = await auth.apiClient.advanceQueue(state.session.id, {
        action: 'complete',
        expectedVersion: state.session.version,
        idempotencyKey,
      });
      clearIntentKey('next');
      const now = Date.now();
      setNowMs(now);
      setUndoWindow({
        action: 'queue.complete',
        tokenNumber: prevServingNumber,
        expiresAtMs: now + 30_000,
      });
      await loadSessionState(state.session.id, true);
      setNotice(
        res.serving_token
          ? t(
              `Now serving token #${res.serving_token.token_number}.`,
              `এখন টোকেন #${n(res.serving_token.token_number)} চলছে।`,
            )
          : t('Completed current token.', 'বর্তমান টোকেন সম্পন্ন হয়েছে।'),
      );
    });
  };

  const handleCallAgain = () => {
    if (!state?.serving_token || state.session.status !== 'open') return;
    announceTokenCall(
      state.serving_token.token_number,
      state.serving_token.label,
      isBn,
    );
    setCallingFeedback(true);
    if (callTimerRef.current !== null) {
      window.clearTimeout(callTimerRef.current);
    }
    callTimerRef.current = window.setTimeout(() => {
      setCallingFeedback(false);
    }, 1800);
    setNotice(
      t(
        `Called token #${state.serving_token.token_number} again.`,
        `টোকেন #${n(state.serving_token.token_number)} পুনরায় ডাকা হয়েছে।`,
      ),
    );
  };

  const handleConfirmSkip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!state || state.session.status !== 'open' || !state.serving_token) return;
    setSkipReasonError(null);

    const trimmedReason = skipReason.trim();
    const idempotencyKey = getIntentKey(
      'skip',
      `${state.session.id}:${state.session.version}:skip:${trimmedReason}`,
    );

    const parsed = AdvanceQueueInputSchema.safeParse({
      action: 'skip',
      expectedVersion: state.session.version,
      idempotencyKey,
      reason: trimmedReason || null,
    });
    if (!parsed.success) {
      setSkipReasonError(
        parsed.error.issues[0]?.message ??
          t('Invalid skip reason.', 'সঠিক কারণ লিখুন।'),
      );
      return;
    }

    const currentServing = state.serving_token;
    void executeProtectedAction('skip', async () => {
      const res = await auth.apiClient.advanceQueue(state.session.id, {
        action: 'skip',
        expectedVersion: state.session.version,
        idempotencyKey,
        reason: parsed.data.reason ?? null,
      });
      clearIntentKey('skip');
      const now = Date.now();
      setNowMs(now);
      setUndoWindow({
        action: 'queue.skip',
        tokenNumber: currentServing.token_number,
        expiresAtMs: now + 30_000,
      });
      setSkippedTokens((prev) => [
        { ...currentServing, status: 'skipped', skipped_reason: trimmedReason || null },
        ...prev.filter((tok) => tok.id !== currentServing.id),
      ]);
      setSkipReason('');
      setSkipDialogOpen(false);
      await loadSessionState(state.session.id, true);
      setNotice(
        res.serving_token
          ? t(
              `Skipped #${currentServing.token_number}. Now serving #${res.serving_token.token_number}.`,
              `টোকেন #${n(currentServing.token_number)} স্কিপ হয়েছে। এখন #${n(res.serving_token.token_number)} চলছে।`,
            )
          : t(
              `Skipped token #${currentServing.token_number}.`,
              `টোকেন #${n(currentServing.token_number)} স্কিপ করা হয়েছে।`,
            ),
      );
    });
  };

  const handleIssueToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (!state || state.session.status === 'closed') return;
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

    const normalizedLabel = tokenLabel.trim() || null;
    const idempotencyKey = getIntentKey(
      'issue',
      `${state.session.id}:${issueAttemptRef.current}:${normalizedLabel ?? ''}`,
    );

    const parsed = IssueTokenInputSchema.safeParse({
      label: normalizedLabel,
      idempotencyKey,
    });
    if (!parsed.success) {
      setTokenLabelError(
        parsed.error.issues[0]?.message ?? t('Invalid label.', 'সঠিক নাম লিখুন।'),
      );
      return;
    }

    const capturedIntake: StaffPatientIntake = {
      phone: tokenPhone.trim() || undefined,
      age: parsedAge,
      gender: tokenGender,
      visitType: tokenVisitType,
    };

    void executeProtectedAction('issue', async () => {
      const issued = await auth.apiClient.issueToken(state.session.id, {
        label: parsed.data.label,
        idempotencyKey,
      });
      saveTokenIntake(issued.token.id, capturedIntake);
      setIntakes(getAllTokenIntakes());
      issueAttemptRef.current += 1;
      clearIntentKey('issue');
      setUndoWindow(null);
      setTokenLabel('');
      setTokenPhone('');
      setTokenAge('');
      setTokenGender(null);
      setTokenVisitType('new');
      setLastIssuedToken(issued.token);
      setIssuedSheetToken(issued.token);
      await loadSessionState(state.session.id, true);
    });
  };

  const handleStatusChange = (targetStatus: 'open' | 'paused' | 'closed') => {
    if (!state) return;
    const idempotencyKey = getIntentKey(
      'status',
      `${state.session.id}:${state.session.version}:${targetStatus}`,
    );

    void executeProtectedAction(targetStatus, async () => {
      await auth.apiClient.setSessionStatus(state.session.id, {
        status: targetStatus,
        expectedVersion: state.session.version,
        idempotencyKey,
      });
      clearIntentKey('status');
      setUndoWindow(null);
      if (targetStatus === 'closed') {
        setCloseConfirmOpen(false);
      }
      await loadSessionState(state.session.id, true);
      setNotice(
        targetStatus === 'paused'
          ? t('Queue paused.', 'কিউ সাময়িক বিরতিতে রাখা হয়েছে।')
          : targetStatus === 'open'
            ? t('Queue resumed.', 'কিউ পুনরায় চালু হয়েছে।')
            : t('Session closed.', 'সেশন বন্ধ করা হয়েছে।'),
      );
    });
  };

  const handleConfirmUndo = () => {
    if (!state || state.session.status !== 'open') return;
    const idempotencyKey = getIntentKey(
      'undo',
      `${state.session.id}:${state.session.version}:undo`,
    );
    void executeProtectedAction('undo', async () => {
      const undone = await auth.apiClient.undoLastAction(state.session.id, {
        expectedVersion: state.session.version,
        idempotencyKey,
      });
      clearIntentKey('undo');
      setUndoWindow(null);
      setUndoConfirmOpen(false);
      if (undone.serving_token) {
        setSkippedTokens((prev) =>
          prev.filter((tok) => tok.id !== undone.serving_token?.id),
        );
      }
      await loadSessionState(state.session.id, true);
      setNotice(
        undone.serving_token
          ? t(
              `Undid ${undone.undone_action}. Restored token #${undone.serving_token.token_number} to Now Serving.`,
              `সর্বশেষ ধাপ পূর্বাবস্থায় ফিরেছে। টোকেন #${n(undone.serving_token.token_number)} আবার চলছে।`,
            )
          : t(
              `Undid ${undone.undone_action}.`,
              'সর্বশেষ ধাপ পূর্বাবস্থায় ফেরানো হয়েছে।',
            ),
      );
    });
  };

  const handleConfirmCancelToken = () => {
    if (!state || !cancelConfirmToken || state.session.status === 'closed') {
      return;
    }
    const tok = cancelConfirmToken;
    const idempotencyKey = getIntentKey(
      `cancel:${tok.id}`,
      `${state.session.id}:${state.session.version}:cancel:${tok.id}`,
    );
    void executeProtectedAction(`cancel:${tok.id}`, async () => {
      await auth.apiClient.cancelToken(tok.id, {
        expectedVersion: state.session.version,
        idempotencyKey,
      });
      clearIntentKey(`cancel:${tok.id}`);
      setUndoWindow(null);
      setCancelConfirmToken(null);
      await loadSessionState(state.session.id, true);
      setNotice(
        t(
          `Cancelled token #${tok.token_number}.`,
          `টোকেন #${n(tok.token_number)} বাতিল করা হয়েছে।`,
        ),
      );
    });
  };

  const handleConfirmRecallToken = () => {
    if (!state || !recallConfirmToken || state.session.status === 'closed') {
      return;
    }
    const tok = recallConfirmToken;
    const idempotencyKey = getIntentKey(
      `recall:${tok.id}`,
      `${state.session.id}:${state.session.version}:recall:${tok.id}`,
    );
    void executeProtectedAction(`recall:${tok.id}`, async () => {
      await auth.apiClient.recallToken(tok.id, {
        expectedVersion: state.session.version,
        idempotencyKey,
      });
      clearIntentKey(`recall:${tok.id}`);
      setUndoWindow(null);
      setRecallConfirmToken(null);
      setSkippedTokens((prev) => prev.filter((item) => item.id !== tok.id));
      await loadSessionState(state.session.id, true);
      setNotice(
        t(
          `Recalled token #${tok.token_number} to queue tail.`,
          `টোকেন #${n(tok.token_number)} পুনরায় লাইনের শেষে যুক্ত হয়েছে।`,
        ),
      );
    });
  };

  const handleSaveTokenNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModalToken) return;
    const cleaned = noteDraft.trim();
    setTokenNotes((prev) => {
      const next = { ...prev };
      if (cleaned) {
        next[noteModalToken.id] = cleaned;
      } else {
        delete next[noteModalToken.id];
      }
      return next;
    });
    setNoteModalToken(null);
    setNoteDraft('');
  };

  const visibleWaiting = state
    ? showAllWaiting
      ? state.waiting_tokens
      : state.waiting_tokens.slice(0, 10)
    : [];
  const hiddenWaitingCount = state
    ? Math.max(0, state.waiting_tokens.length - visibleWaiting.length)
    : 0;
  const firstHiddenToken =
    state && hiddenWaitingCount > 0
      ? state.waiting_tokens[visibleWaiting.length]
      : null;
  const lastHiddenToken =
    state && hiddenWaitingCount > 0
      ? state.waiting_tokens[state.waiting_tokens.length - 1]
      : null;

  const nextUp = state?.waiting_tokens[0] ?? null;
  const isPaused = state?.session.status === 'paused';
  const isClosed = state?.session.status === 'closed';
  const nextDisabled =
    !state ||
    busyAction !== null ||
    state.session.status !== 'open' ||
    (!state.serving_token && state.waiting_count === 0);

  const servingIntake = state?.serving_token
    ? intakes[state.serving_token.id] ?? null
    : null;
  const servingMaskedPhone = maskPhoneNumber(servingIntake?.phone);
  const servingGenderLabel = formatGenderLabel(servingIntake?.gender, t);
  const servingVisitLabel = formatVisitTypeLabel(servingIntake?.visitType, t);
  const servingAgeGender = (() => {
    const parts: string[] = [];
    if (servingGenderLabel) parts.push(servingGenderLabel);
    if (typeof servingIntake?.age === 'number') {
      parts.push(t(`${servingIntake.age}y`, `${n(servingIntake.age)} বছর`));
    }
    return parts.join(', ');
  })();

  const servedCount = state
    ? Math.max(
        0,
        state.session.last_token_number -
          state.waiting_count -
          (state.serving_token ? 1 : 0) -
          skippedTokens.length,
      )
    : 0;
  const paceMinutes = state?.org.default_service_minutes ?? 7;
  const estRemainingMinutes = state ? state.waiting_count * paceMinutes : 0;
  const timezone =
    workspaceOrg?.timezone || state?.org.timezone || 'Asia/Dhaka';

  const issuedAheadCount = (() => {
    if (!state || !issuedSheetToken) return null;
    const idx = state.waiting_tokens.findIndex(
      (tok) => tok.id === issuedSheetToken.id,
    );
    if (idx >= 0) {
      return idx + (state.serving_token ? 1 : 0);
    }
    return state.waiting_count;
  })();

  const nextSubLabel = (() => {
    if (!state) return t('Call next patient', 'পরবর্তী রোগী ডাকুন');
    if (state.serving_token && nextUp) {
      return t(
        `Call next patient (Token #${nextUp.token_number})`,
        `পরবর্তী রোগী ডাকুন (টোকেন #${n(nextUp.token_number)})`,
      );
    }
    if (!state.serving_token && nextUp) {
      return t(
        `Call waiting token #${nextUp.token_number}`,
        `অপেক্ষমাণ টোকেন #${n(nextUp.token_number)} ডাকুন`,
      );
    }
    if (state.serving_token) {
      return t(
        `Complete consultation #${state.serving_token.token_number}`,
        `টোকেন #${n(state.serving_token.token_number)} সম্পন্ন করুন`,
      );
    }
    return t('No waiting patients in queue', 'অপেক্ষমাণ তালিকায় রোগী নেই');
  })();

  const fromPath = `/queue/${sessionId}`;

  return (
    <RequireStaffAuth auth={auth} fromPath={fromPath} onNavigate={onNavigate}>
      <main className="relative bg-surface min-h-[calc(100vh-4rem)] w-full">
        <div className={issuedSheetToken ? 'print:hidden' : ''}>
          {!validSessionId ? (
            <div className="mx-auto max-w-lg px-4 py-10">
              <Card>
                <CardHeader>
                  <CardTitle>
                    {t('Invalid Queue Session Link', 'অবৈধ কিউ সেশন লিংক')}
                  </CardTitle>
                  <CardDescription>
                    {t(
                      'The requested queue session ID is not a valid UUID.',
                      'অনুরোধকৃত কিউ সেশন আইডিটি সঠিক UUID নয়।',
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    onClick={() => onNavigate('/dashboard')}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>{t('Back to Dashboard', 'ড্যাশবোর্ডে ফিরুন')}</span>
                  </Button>
                </CardContent>
              </Card>
            </div>
          ) : hydrating ? (
            <div className="mx-auto max-w-7xl px-4 sm:px-8 py-6 space-y-4">
              <div className="flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('/dashboard')}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{t('Dashboard', 'ড্যাশবোর্ড')}</span>
                </Button>
              </div>
              <QueueListSkeleton rows={4} />
            </div>
          ) : loadError && !state ? (
            <div className="mx-auto max-w-7xl px-4 sm:px-8 py-6 space-y-4">
              <Toast
                variant="error"
                title={t('Unable to load live queue', 'লাইভ কিউ লোড করা যাচ্ছে না')}
                description={loadError}
              />
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => {
                    live.clearError();
                    void live.refetch({ force: true }).catch(() => undefined);
                  }}
                >
                  {t('Retry Loading', 'আবার চেষ্টা করুন')}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => onNavigate('/dashboard')}
                >
                  {t('Back to Dashboard', 'ড্যাশবোর্ডে ফিরুন')}
                </Button>
              </div>
            </div>
          ) : state ? (
            <div className="flex flex-col w-full">
              {/* Dynamic Pause Banner */}
              {isPaused ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="bg-secondary-fixed text-on-secondary-fixed px-4 sm:px-8 py-3.5 border-b border-secondary-container/40 shadow-xs"
                >
                  <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <PauseCircle
                        className="h-5 w-5 text-[#7C3F00] shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-display text-sm sm:text-base font-bold">
                          {t(
                            'Queue is paused',
                            'সেশন সাময়িক বিরতিতে আছে',
                          )}
                        </p>
                        <p className="text-xs text-on-secondary-fixed/85">
                          {t(
                            'NEXT and Skip are disabled while paused. Resume the session to call the next patient.',
                            'বিরতি চলাকালে পরবর্তী এবং স্কিপ বন্ধ থাকবে। পরবর্তী রোগী ডাকতে সেশন পুনরায় চালু করুন।',
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleStatusChange('open')}
                      className="inline-flex min-h-[40px] items-center justify-center gap-2 px-4 py-2 bg-surface-container-lowest text-on-surface hover:bg-surface-container rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      <span>{t('Resume Queue', 'কিউ চালু করুন')}</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {/* S7 Operational Context Header Bar */}
              <section className="w-full bg-surface-container-lowest px-4 sm:px-8 py-3.5 shadow-[0_1px_6px_rgba(15,23,42,0.04)] border-b border-outline-variant/15">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2.5 bg-primary/10 rounded-xl flex items-center justify-center text-primary shrink-0">
                      <Activity className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-lg sm:text-xl font-bold text-on-surface tracking-tight truncate">
                          {state.session.name}
                        </h1>
                        <span className="text-[11px] bg-surface-container px-2.5 py-0.5 rounded-full text-on-surface-variant font-medium">
                          {state.session.status === 'closed'
                            ? t('Session Closed', 'সেশন বন্ধ')
                            : state.session.status === 'paused'
                              ? t('Session Paused', 'সেশন বিরতিতে')
                              : t('Session Active', 'সক্রিয় সেশন')}
                        </span>
                        <StatusBadge status={state.session.status} />
                        {(() => {
                          const todayIso = getLocalDateIso(new Date(), timezone);
                          const tomorrowIso = addDaysIso(todayIso, 1);
                          const displayDate =
                            sessionSchedule?.scheduledDate ??
                            state.session.session_date;
                          if (displayDate <= todayIso) return null;
                          return (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFF7ED] text-[#9A3412] border border-[#FED7AA]">
                              {displayDate === tomorrowIso
                                ? t('Tomorrow', 'আগামীকাল')
                                : t('Advance', 'অগ্রিম')}
                            </span>
                          );
                        })()}
                      </div>
                      <p className="text-xs text-on-surface-variant flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="truncate">{state.org.name}</span>
                        {chamberLocation ? (
                          <>
                            <span className="text-outline" aria-hidden="true">
                              •
                            </span>
                            <span className="truncate">{chamberLocation}</span>
                          </>
                        ) : null}
                        <span className="text-outline" aria-hidden="true">
                          •
                        </span>
                        <span className="font-mono text-xs tabular-nums">
                          {n(
                            sessionSchedule?.scheduledDate ??
                              state.session.session_date,
                          )}
                          {(() => {
                            const formatted = formatScheduleTime12h(
                              sessionSchedule?.scheduledTime,
                              isBn,
                            );
                            return formatted ? ` • ${formatted}` : '';
                          })()}{' '}
                          · v{n(state.session.version)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Realtime Connection Status + Sync Clock + Operational Utilities */}
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    {!isClosed ? (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setEditScheduleOpen(true)}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-semibold text-on-surface whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <FileEdit
                          className="h-3.5 w-3.5 text-primary shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('Time & Location', 'সময় ও ঠিকানা')}</span>
                      </button>
                    ) : null}
                    {!isClosed ? (
                      <div className="inline-flex items-center gap-2 bg-surface-container-low px-3 py-1 rounded-full">
                        <ConnectionBadge state={connection} />
                        {connection === 'live' ? (
                          <span className="text-[11px] text-on-surface-variant font-medium">
                            {t('Online', 'অনলাইন')}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="hidden sm:flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <Clock className="h-3.5 w-3.5 text-outline" aria-hidden="true" />
                      <span>
                        {t('Last sync:', 'সর্বশেষ সিঙ্ক:')}{' '}
                        <strong className="font-mono text-on-surface font-semibold tabular-nums">
                          {t('Just now', 'এইমাত্র')} ({n(formatClockTime(nowMs, timezone))})
                        </strong>
                      </span>
                    </div>

                    {lastIssuedToken ? (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setIssuedSheetToken(lastIssuedToken)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high text-xs font-semibold text-on-surface whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Printer className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>
                          {t(
                            `Reprint #${lastIssuedToken.token_number}`,
                            `প্রিন্ট #${n(lastIssuedToken.token_number)}`,
                          )}
                        </span>
                      </button>
                    ) : null}

                    {!isClosed ? (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setCloseConfirmOpen(true)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-error-container/60 hover:bg-error-container text-xs font-semibold text-on-error-container whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {t('Close Session', 'সেশন শেষ')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </section>

              {/* Workhorse Main Grid */}
              <div className="max-w-7xl mx-auto w-full px-4 sm:px-8 py-6 flex flex-col gap-6 pb-28">
                {isOffline || isStale ? (
                  <Toast
                    variant="error"
                    title={
                      isOffline
                        ? t(
                            'Offline — showing last known queue data (stale)',
                            'অফলাইন — সর্বশেষ সংরক্ষিত কিউ তথ্য দেখানো হচ্ছে',
                          )
                        : t(
                            'Connection interrupted — showing last known queue data',
                            'সংযোগ বিচ্ছিন্ন — সর্বশেষ সংরক্ষিত কিউ তথ্য দেখানো হচ্ছে',
                          )
                    }
                    description={t(
                      'Live sync will resume automatically when your connection returns.',
                      'ইন্টারনেট সংযোগ ফিরে এলে স্বয়ংক্রিয়ভাবে লাইভ সিঙ্ক চালু হবে।',
                    )}
                  />
                ) : null}

                {error ? (
                  <Toast
                    variant="error"
                    title={t('Action Error', 'অপারেশন ত্রুটি')}
                    description={error}
                    onDismiss={() => setError(null)}
                  />
                ) : null}

                {notice ? (
                  <Toast
                    variant="success"
                    title={notice}
                    onDismiss={() => setNotice(null)}
                  />
                ) : null}

                {/* Center Hero: "Now Serving" Operational Focus */}
                <section
                  aria-label={t('Now Serving Panel', 'বর্তমান সিরিয়াল প্যানেল')}
                  className="relative w-full rounded-2xl bg-surface-container-lowest shadow-[0_8px_28px_-8px_rgba(15,23,42,0.09)] border border-outline-variant/20 overflow-hidden p-5 sm:p-7"
                >
                  <div
                    className="absolute -right-12 -top-12 w-64 h-64 bg-primary/5 rounded-full pointer-events-none blur-2xl"
                    aria-hidden="true"
                  />

                  <div className="flex flex-col lg:flex-row lg:items-stretch justify-between gap-5 relative z-10">
                    {/* Serial & Identity Panel */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 min-w-0">
                      {/* Giant Deep-Teal Serial Block */}
                      <div
                        className={`flex flex-col items-center justify-center rounded-xl px-6 py-4 min-w-[140px] shadow-sm shrink-0 ${
                          state.serving_token
                            ? 'bg-primary text-on-primary'
                            : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        <span
                          className={`text-[11px] uppercase tracking-wider font-medium ${
                            state.serving_token
                              ? 'text-[#CCFBF1]'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {t('Now Serving', 'বর্তমান ক্রমিক')}
                        </span>
                        <span className="font-mono text-5xl font-bold leading-none tracking-tighter tabular-nums mt-1">
                          {state.serving_token
                            ? `#${n(state.serving_token.token_number)}`
                            : '—'}
                        </span>
                        <span
                          className={`text-xs font-semibold mt-1.5 uppercase tracking-wide ${
                            state.serving_token
                              ? 'text-primary-fixed'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {t('CHAMBER DESK', 'চেম্বার ডেস্ক')}
                        </span>
                      </div>

                      {/* Identity Stack */}
                      <div className="flex flex-col gap-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="bg-secondary-fixed text-on-secondary-fixed text-xs px-3 py-1 rounded-full font-semibold inline-flex items-center gap-1.5 shadow-2xs">
                            <span
                              className="h-2 w-2 rounded-full bg-secondary"
                              aria-hidden="true"
                            />
                            {state.serving_token
                              ? t('Serving Now', 'চেম্বারে উপস্থিত')
                              : t(
                                  'Standby • Ready for next call',
                                  'পরবর্তী কলের জন্য প্রস্তুত',
                                )}
                          </span>
                          {state.serving_token ? (
                            <span className="text-xs bg-surface-container px-2.5 py-1 rounded text-on-surface-variant font-medium tabular-nums">
                              {t(
                                `Serial #${state.serving_token.token_number} of ${Math.max(state.session.last_token_number, state.serving_token.token_number)}`,
                                `সিরিয়াল #${n(state.serving_token.token_number)} / ${n(Math.max(state.session.last_token_number, state.serving_token.token_number))}`,
                              )}
                            </span>
                          ) : null}
                        </div>

                        {state.serving_token ? (
                          <>
                            <h2 className="font-display text-2xl sm:text-[32px] leading-tight text-on-surface font-bold tracking-tight mt-0.5 truncate">
                              {state.serving_token.label
                                ? state.serving_token.label
                                : t(
                                    'Walk-in patient currently in chamber',
                                    'চেম্বারে বর্তমানে পরামর্শ চলছে',
                                  )}
                            </h2>
                            <div className="flex flex-wrap items-center gap-2.5 text-on-surface-variant mt-0.5">
                              {servingMaskedPhone ? (
                                <span className="font-mono text-base sm:text-lg text-primary font-semibold tabular-nums">
                                  {servingMaskedPhone}
                                </span>
                              ) : null}
                              {servingMaskedPhone && servingVisitLabel ? (
                                <span className="text-outline" aria-hidden="true">
                                  •
                                </span>
                              ) : null}
                              {servingVisitLabel ? (
                                <span className="text-sm flex items-center gap-1.5 font-medium text-on-surface-variant">
                                  <ClipboardList
                                    className="h-4 w-4 text-tertiary shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>{servingVisitLabel}</span>
                                </span>
                              ) : null}
                              {servingAgeGender ? (
                                <>
                                  {(servingMaskedPhone || servingVisitLabel) ? (
                                    <span className="text-outline" aria-hidden="true">
                                      •
                                    </span>
                                  ) : null}
                                  <span className="text-xs bg-surface-container-high text-on-surface px-2.5 py-0.5 rounded font-medium">
                                    {servingAgeGender}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </>
                        ) : (
                          <p className="text-sm text-on-surface-variant mt-1">
                            {nextUp
                              ? t(
                                  `No patient is currently serving. Press NEXT PATIENT to call token #${nextUp.token_number}.`,
                                  `এখন কেউ চেম্বারে নেই। টোকেন #${n(nextUp.token_number)} ডাকতে পরবর্তী বাটনে চাপুন।`,
                                )
                              : t(
                                  'No patient is currently serving and the waiting list is empty.',
                                  'এখন কেউ চেম্বারে নেই এবং অপেক্ষমাণ তালিকা খালি।',
                                )}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Consultation Elapsed Stopwatch Micro-Card */}
                    <div className="flex lg:flex-col items-center justify-between lg:justify-center bg-surface-container-low rounded-xl px-5 py-4 lg:min-w-[210px] gap-2 shrink-0">
                      <div className="flex flex-col items-start lg:items-center">
                        <span className="text-[11px] text-on-surface-variant uppercase tracking-wider font-semibold flex items-center gap-1">
                          <Timer
                            className="h-3.5 w-3.5 text-primary"
                            aria-hidden="true"
                          />
                          <span>{t('Elapsed Time', 'পরামর্শকাল')}</span>
                        </span>
                        <div
                          aria-label={t('Elapsed serving time', 'অতিবাহিত পরামর্শ সময়')}
                          className="font-mono text-3xl sm:text-4xl text-on-surface font-bold tracking-tight tabular-nums mt-1"
                        >
                          {n(
                            formatElapsedMmSs(
                              state.serving_token?.serving_started_at,
                              nowMs,
                            ),
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            state.serving_token && !isPaused
                              ? 'bg-primary animate-pulse'
                              : 'bg-outline'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-xs text-primary font-semibold">
                          {state.serving_token
                            ? isPaused
                              ? t('Timer Held', 'সময় স্থগিত')
                              : t('Active In-Chamber', 'চেম্বারে সক্রিয়')
                            : t('Standby', 'প্রস্তুত')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Hero Master Execution Bar (Next / Skip / Call Again / Active Undo) */}
                  <div className="mt-6 pt-4 bg-surface-container-low/65 -mx-5 sm:-mx-7 -mb-5 sm:-mb-7 px-5 sm:px-7 pb-4 flex flex-wrap items-center gap-2.5 border-t border-outline-variant/15">
                    {/* Primary Action: NEXT PATIENT */}
                    <button
                      type="button"
                      disabled={nextDisabled}
                      onClick={handleNext}
                      className="w-full sm:w-auto sm:min-w-[240px] min-h-[52px] bg-primary-container text-on-primary hover:bg-primary transition-all duration-200 rounded-xl px-5 py-2 flex items-center justify-between gap-4 shadow-sm active:scale-[0.99] group cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className="flex items-center gap-3 text-left min-w-0">
                        {busyAction === 'next' ? (
                          <Loader2
                            className="h-5 w-5 animate-spin shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <SkipForward
                            className="h-5 w-5 shrink-0 group-hover:translate-x-0.5 transition-transform"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-display text-sm sm:text-[15px] font-bold tracking-tight leading-tight whitespace-nowrap">
                            {t('NEXT PATIENT', 'পরবর্তী রোগী')}
                          </div>
                          <div className="text-[11px] text-[#CCFBF1] font-medium leading-tight truncate">
                            {nextSubLabel}
                          </div>
                        </div>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 opacity-90 group-hover:translate-x-0.5 transition-transform"
                        aria-hidden="true"
                      />
                    </button>

                    {/* Secondary Control: Skip / Hold */}
                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        state.session.status !== 'open' ||
                        !state.serving_token
                      }
                      onClick={() => {
                        setSkipReasonError(null);
                        setSkipDialogOpen(true);
                      }}
                      className="min-h-[52px] px-4 py-2.5 bg-surface-container-lowest text-on-surface hover:bg-error-container hover:text-on-error-container transition-colors rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-xs border border-outline-variant/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                    >
                      <PauseCircle
                        className="h-4 w-4 text-error shrink-0"
                        aria-hidden="true"
                      />
                      <span className="leading-tight">
                        {t('Skip / Hold', 'বিরতি / বাদ দিন')}
                        <span className="sr-only">
                          {' '}
                          ({t('Skip Serving', 'বর্তমান রোগী বাদ দিন')})
                        </span>
                      </span>
                    </button>

                    {/* Auxiliary Control: Call Again Speaker Trigger */}
                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        state.session.status !== 'open' ||
                        !state.serving_token
                      }
                      onClick={handleCallAgain}
                      title={t(
                        'Call patient again on lobby loudspeaker',
                        'রোগীকে পুনরায় ডাকুন',
                      )}
                      className={`min-h-[52px] px-4 py-2.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-xs border border-outline-variant/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${
                        callingFeedback
                          ? 'bg-secondary-fixed text-on-secondary-fixed'
                          : 'bg-surface-container-lowest text-[#7C3F00] hover:bg-secondary-fixed'
                      }`}
                    >
                      {callingFeedback ? (
                        <Volume2
                          className="h-4 w-4 text-[#7C3F00] animate-bounce shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Megaphone
                          className="h-4 w-4 text-[#7C3F00] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="leading-tight">
                        {callingFeedback
                          ? t('Calling Lobby...', 'লবিতে ডাকা হচ্ছে...')
                          : t('Call Again', 'পুনরায় ডাকুন')}
                      </span>
                    </button>

                    {/* 30-Second Undo Safety Button (appears right after Complete or Skip) */}
                    {undoWindow && remainingUndoSec !== null && remainingUndoSec > 0 ? (
                      <button
                        type="button"
                        disabled={
                          busyAction !== null || state.session.status !== 'open'
                        }
                        onClick={() => setUndoConfirmOpen(true)}
                        className="min-h-[52px] px-4 py-2.5 bg-surface-container text-on-surface hover:bg-surface-container-high rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-xs border border-outline-variant/30 transition-colors cursor-pointer disabled:opacity-50 shrink-0 tabular-nums"
                      >
                        <RotateCcw
                          className="h-4 w-4 text-primary shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {t(
                            `Undo (${remainingUndoSec}s)`,
                            `আনডু (${n(remainingUndoSec)} সে.)`,
                          )}
                        </span>
                      </button>
                    ) : null}
                  </div>
                </section>

                {/* Layout Split: Up Next Roster (Left 8 cols) & Right Rail (4 cols) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* UP NEXT QUEUE ROSTER (8 Columns) */}
                  <div className="lg:col-span-8 flex flex-col gap-3.5 min-w-0">
                    {/* Roster Sub-header */}
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="font-display text-lg sm:text-xl text-on-surface font-bold tracking-tight">
                          {t('Up Next in Queue', 'অপেক্ষমাণ সিরিয়াল তালিকা')}
                        </h3>
                        <span className="bg-primary/10 text-primary font-mono text-xs font-semibold px-3 py-1 rounded-full tabular-nums">
                          {state.waiting_count > 10 && !showAllWaiting
                            ? t(
                                `Showing 10 of ${state.waiting_count}`,
                                `মোট ${n(state.waiting_count)} জনের মধ্যে ১০ জন`,
                              )
                            : t(
                                `${state.waiting_count} Waiting`,
                                `${n(state.waiting_count)} জন অপেক্ষমাণ`,
                              )}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-on-surface-variant">
                        <span className="text-[11px] font-medium">
                          {t('Waiting List', 'অপেক্ষমান তালিকা')}
                        </span>
                        <ListOrdered
                          className="h-4 w-4 text-outline"
                          aria-hidden="true"
                        />
                      </div>
                    </div>

                    {/* Queue Cards Stack */}
                    {visibleWaiting.length === 0 ? (
                      <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xs border border-outline-variant/15">
                        <EmptyState
                          title={t(
                            'No waiting tokens in queue',
                            'অপেক্ষমাণ তালিকায় কোনো টোকেন নেই',
                          )}
                          description={t(
                            'Use the Issue Walk-in Token panel on the right to add the next patient.',
                            'নতুন রোগী যুক্ত করতে ডান পাশের ফর্ম থেকে টোকেন ইস্যু করুন।',
                          )}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        {visibleWaiting.map((tok, index) => {
                          const ahead = index + (state.serving_token ? 1 : 0);
                          const estMins = Math.max(1, ahead * paceMinutes);
                          const intake = intakes[tok.id] ?? null;
                          const maskedPhone = maskPhoneNumber(intake?.phone);
                          const genderLabel = formatGenderLabel(intake?.gender, t);
                          const visitLabel = formatVisitTypeLabel(
                            intake?.visitType,
                            t,
                          );
                          const ageGenderParts: string[] = [];
                          if (typeof intake?.age === 'number') {
                            ageGenderParts.push(
                              t(`${intake.age}y`, `${n(intake.age)} বছর`),
                            );
                          }
                          if (genderLabel) ageGenderParts.push(genderLabel);
                          const ageGenderText =
                            ageGenderParts.length > 0
                              ? ageGenderParts.join(' · ')
                              : null;

                          const isPriority =
                            Boolean(priorityTokenIds[tok.id]) ||
                            intake?.visitType === 'urgent' ||
                            (typeof intake?.age === 'number' && intake.age >= 60);
                          const rowNote = tokenNotes[tok.id];

                          return (
                            <div
                              key={tok.id}
                              className="w-full bg-surface-container-lowest rounded-xl p-3.5 sm:p-4 shadow-xs border border-outline-variant/15 hover:shadow-md transition-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3.5 min-w-0">
                                <span
                                  className={`font-mono text-base sm:text-lg px-3.5 py-2 rounded-xl font-bold tabular-nums shrink-0 ${
                                    index === 0
                                      ? 'text-primary-container bg-surface-container'
                                      : 'text-on-surface-variant bg-surface-container'
                                  }`}
                                >
                                  #{n(tok.token_number)}
                                </span>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[15px] text-on-surface font-semibold truncate">
                                      {tok.label?.trim()
                                        ? tok.label
                                        : t('Walk-in patient', 'সরাসরি রোগী')}
                                    </span>
                                    {ageGenderText ? (
                                      <span className="text-xs bg-surface-container-high px-2 py-0.5 rounded text-on-surface-variant font-medium">
                                        {ageGenderText}
                                      </span>
                                    ) : null}
                                    {typeof intake?.age === 'number' &&
                                    intake.age >= 60 ? (
                                      <span className="bg-secondary-fixed text-on-secondary-fixed text-[11px] px-2 py-0.5 rounded font-semibold">
                                        {t('Senior Citizen', 'জ্যেষ্ঠ নাগরিক')}
                                      </span>
                                    ) : intake?.visitType === 'urgent' ? (
                                      <span className="bg-error-container text-on-error-container text-[11px] px-2 py-0.5 rounded font-semibold">
                                        {t('Urgent', 'জরুরি')}
                                      </span>
                                    ) : null}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-on-surface-variant mt-0.5">
                                    {maskedPhone ? (
                                      <span className="font-mono tabular-nums">
                                        {maskedPhone}
                                      </span>
                                    ) : null}
                                    {maskedPhone && (visitLabel || rowNote) ? (
                                      <span className="text-outline" aria-hidden="true">
                                        •
                                      </span>
                                    ) : null}
                                    <span>
                                      {rowNote
                                        ? rowNote
                                        : visitLabel ??
                                          (index === 0
                                            ? t('Next up', 'পরবর্তী')
                                            : t(
                                                `#${index + 1} in line`,
                                                `লাইনে #${n(index + 1)}`,
                                              ))}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                <div className="text-left sm:text-right">
                                  <span
                                    className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-full tabular-nums ${
                                      index < 2
                                        ? 'text-tertiary bg-tertiary-fixed/40'
                                        : 'text-on-surface-variant bg-surface-container'
                                    }`}
                                  >
                                    {t(
                                      `Est: ~${estMins} mins`,
                                      `আনুমানিক ~${n(estMins)} মি.`,
                                    )}
                                  </span>
                                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                                    {t('Waiting', 'অপেক্ষমান')}
                                  </p>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyAction !== null || isClosed}
                                    onClick={() => onNavigate(`/q/${tok.public_code}`)}
                                    title={t(
                                      'Open Patient Live Tracker',
                                      'রোগীর লাইভ ট্র্যাকার দেখুন',
                                    )}
                                    aria-label={t(
                                      `Open live tracker for token #${tok.token_number}`,
                                      `টোকেন #${n(tok.token_number)} লাইভ ভিউ`,
                                    )}
                                    className="w-10 h-10 bg-surface-container hover:bg-primary-container hover:text-on-primary rounded-xl text-primary flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                                  >
                                    <Play className="h-4 w-4" aria-hidden="true" />
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyAction !== null || isClosed}
                                    onClick={() =>
                                      setPriorityTokenIds((prev) => ({
                                        ...prev,
                                        [tok.id]: !prev[tok.id],
                                      }))
                                    }
                                    title={t('Mark Priority', 'অগ্রাধিকার চিহ্নিত করুন')}
                                    aria-label={t(
                                      `Mark token #${tok.token_number} priority`,
                                      `টোকেন #${n(tok.token_number)} অগ্রাধিকার`,
                                    )}
                                    aria-pressed={isPriority}
                                    className={`w-10 h-10 bg-surface-container hover:bg-secondary-fixed rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                                      isPriority
                                        ? 'text-[#904d00]'
                                        : 'text-on-surface-variant'
                                    }`}
                                  >
                                    <Star
                                      className={`h-4 w-4 ${
                                        isPriority ? 'fill-current' : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyAction !== null || isClosed}
                                    onClick={() => {
                                      setNoteModalToken(tok);
                                      setNoteDraft(tokenNotes[tok.id] ?? '');
                                    }}
                                    title={t('Add Quick Note', 'দ্রুত নোট যুক্ত করুন')}
                                    aria-label={t(
                                      `Add quick note for token #${tok.token_number}`,
                                      `টোকেন #${n(tok.token_number)} নোট`,
                                    )}
                                    className="w-10 h-10 bg-surface-container hover:bg-surface-container-highest rounded-xl text-on-surface-variant flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                                  >
                                    <FileEdit className="h-4 w-4" aria-hidden="true" />
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyAction !== null || isClosed}
                                    onClick={() => setCancelConfirmToken(tok)}
                                    className="h-10 px-3 bg-surface-container hover:bg-error-container hover:text-on-error-container rounded-xl text-xs font-semibold text-on-surface-variant whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                                  >
                                    {t('Cancel', 'বাতিল')}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {/* Folded Preview Bar when >10 waiting tokens */}
                        {state.waiting_count > 10 ? (
                          <div className="p-3.5 bg-surface-container-low rounded-xl flex flex-wrap items-center justify-between gap-2 text-on-surface-variant">
                            <div className="flex items-center gap-2">
                              <MoreHorizontal
                                className="h-4 w-4 text-outline shrink-0"
                                aria-hidden="true"
                              />
                              <span className="text-sm font-medium">
                                {!showAllWaiting && firstHiddenToken && lastHiddenToken
                                  ? t(
                                      `${hiddenWaitingCount} more patients awaiting call (#${firstHiddenToken.token_number}–#${lastHiddenToken.token_number})`,
                                      `আরও ${n(hiddenWaitingCount)} জন রোগী অপেক্ষায় আছেন (#${n(firstHiddenToken.token_number)}–#${n(lastHiddenToken.token_number)})`,
                                    )
                                  : t(
                                      `Showing all ${state.waiting_count} waiting patients`,
                                      `অপেক্ষমাণ সব ${n(state.waiting_count)} জন রোগী দেখানো হচ্ছে`,
                                    )}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowAllWaiting((prev) => !prev)}
                              className="text-xs text-primary font-semibold hover:underline cursor-pointer"
                            >
                              {showAllWaiting
                                ? t('Show Top 10', 'সংক্ষিপ্ত দেখুন')
                                : t('Expand All', 'সবগুলো দেখুন')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}

                    {/* Recently Skipped Panel (shown dynamically when tokens were skipped) */}
                    {skippedTokens.length > 0 ? (
                      <Card className="mt-2">
                        <CardHeader className="border-b border-outline-variant/20">
                          <CardTitle>
                            {t(
                              `Recently Skipped (${skippedTokens.length})`,
                              `সাম্প্রতিক স্কিপ (${n(skippedTokens.length)})`,
                            )}
                          </CardTitle>
                          <CardDescription>
                            {t(
                              'Recall a skipped patient back to the tail of the queue.',
                              'বাদ পড়া রোগীকে আবার সিরিয়ালের শেষে যুক্ত করুন।',
                            )}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="pt-4 space-y-2.5">
                          {skippedTokens.map((tok) => (
                            <QueueListItem
                              key={tok.id}
                              tokenNumber={tok.token_number}
                              label={tok.label}
                              status="skipped"
                              intake={intakes[tok.id] ?? null}
                              metaText={tok.skipped_reason ?? undefined}
                              actionsDisabled={busyAction !== null || isClosed}
                              primaryActionLabel={t(
                                'Recall to Tail',
                                'পুনরায় যুক্ত করুন',
                              )}
                              onPrimaryAction={() => setRecallConfirmToken(tok)}
                            />
                          ))}
                        </CardContent>
                      </Card>
                    ) : null}
                  </div>

                  {/* RIGHT RAIL (4 Columns): Chamber Velocity, Reception Memo & Walk-In Token Issue */}
                  <div className="lg:col-span-4 flex flex-col gap-4 min-w-0">
                    {/* 1. Live Velocity Visualizer */}
                    <div className="bg-surface-container-lowest rounded-xl p-4 sm:p-5 shadow-xs border border-outline-variant/15">
                      <div className="flex items-center justify-between pb-2">
                        <div>
                          <h3 className="font-display text-base font-bold text-on-surface">
                            {t('Chamber Velocity', 'চেম্বারের গতিপ্রকৃতি')}
                          </h3>
                          <p className="text-[11px] text-on-surface-variant">
                            {t(
                              'Rolling consultation pace',
                              'রোগী দেখার চলমান গড় সময়',
                            )}
                          </p>
                        </div>
                        <Gauge
                          className="h-5 w-5 text-primary shrink-0"
                          aria-hidden="true"
                        />
                      </div>

                      {/* Inline Pace Trend SVG */}
                      <div className="w-full py-2">
                        <svg
                          className="w-full h-16 text-primary stroke-current fill-none"
                          viewBox="0 0 240 60"
                          aria-hidden="true"
                        >
                          <line
                            stroke="currentColor"
                            strokeDasharray="2,2"
                            strokeOpacity="0.12"
                            x1="0"
                            x2="240"
                            y1="15"
                            y2="15"
                          />
                          <line
                            stroke="currentColor"
                            strokeDasharray="2,2"
                            strokeOpacity="0.12"
                            x1="0"
                            x2="240"
                            y1="35"
                            y2="35"
                          />
                          <line
                            stroke="currentColor"
                            strokeDasharray="2,2"
                            strokeOpacity="0.12"
                            x1="0"
                            x2="240"
                            y1="55"
                            y2="55"
                          />
                          <polyline
                            points="10,48 50,38 90,44 130,24 170,31 210,19"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="3"
                          />
                          <circle className="fill-current" cx="10" cy="48" r="3" />
                          <circle className="fill-current" cx="50" cy="38" r="3" />
                          <circle className="fill-current" cx="90" cy="44" r="3" />
                          <circle className="fill-current" cx="130" cy="24" r="3" />
                          <circle className="fill-current" cx="170" cy="31" r="3" />
                          <circle
                            className="fill-surface-container-lowest stroke-current"
                            cx="210"
                            cy="19"
                            r="4"
                            strokeWidth="2"
                          />
                        </svg>
                        <div className="flex justify-between text-[11px] text-on-surface-variant mt-1 tabular-nums">
                          <span>
                            {t(`Served: ${servedCount}`, `সম্পন্ন: ${n(servedCount)}`)}
                          </span>
                          <span>
                            {t(`Target: ${paceMinutes}m`, `লক্ষ্য: ${n(paceMinutes)} মি.`)}
                          </span>
                          <span className="text-primary font-bold">
                            {t(
                              `Left: ~${estRemainingMinutes}m`,
                              `বাকি: ~${n(estRemainingMinutes)} মি.`,
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 bg-surface-container-low p-3 rounded-xl flex items-center justify-between">
                        <span className="text-xs text-on-surface font-medium">
                          {t('Session Expected Finish', 'সম্ভাব্য সমাপ্তির সময়')}
                        </span>
                        <span className="font-mono text-xs text-primary font-bold tabular-nums">
                          {n(
                            formatExpectedFinish(
                              nowMs,
                              estRemainingMinutes,
                              timezone,
                            ),
                          )}
                        </span>
                      </div>
                    </div>

                    {/* 2. Quick Walk-In Token Issue Card */}
                    <div className="bg-surface-container-lowest rounded-xl p-4 sm:p-5 shadow-xs border border-primary/20 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-display text-base font-bold text-on-surface flex items-center gap-1.5">
                            <TicketPlus
                              className="h-4 w-4 text-primary shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              {t('Issue Walk-in Token', 'নতুন টোকেন ইস্যু')}
                            </span>
                          </h3>
                          <p className="text-[11px] text-on-surface-variant">
                            {t(
                              'Generate serial & printable 58mm / A6 QR slip',
                              'পরবর্তী সিরিয়াল ও QR স্লিপ তৈরি করুন',
                            )}
                          </p>
                        </div>
                      </div>

                      <form
                        onSubmit={handleIssueToken}
                        noValidate
                        className="space-y-3"
                      >
                        <PatientIntakeFields
                          idPrefix="desk-token"
                          nameRef={issueInputRef}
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
                          disabled={busyAction !== null || isClosed}
                        />

                        <button
                          type="submit"
                          disabled={busyAction !== null || isClosed}
                          className="w-full min-h-[48px] px-5 py-2.5 bg-primary hover:bg-primary-container text-on-primary rounded-xl text-sm font-bold whitespace-nowrap shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === 'issue' ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <TicketPlus className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>
                            {t(
                              `New Token (#${state.session.last_token_number + 1})`,
                              `নতুন টোকেন (#${n(state.session.last_token_number + 1)})`,
                            )}
                          </span>
                        </button>
                      </form>
                    </div>

                    {/* 3. Reception Memo Card */}
                    <div className="bg-surface-container-lowest rounded-xl p-4 sm:p-5 shadow-xs border border-outline-variant/15 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-on-surface">
                          {t('Reception Memo', 'রিসেপশন নির্দেশিকা')}
                        </h3>
                        <Bookmark
                          className="h-4 w-4 text-[#904d00] shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="text-xs text-on-surface-variant leading-relaxed">
                        {t(
                          '• Keep follow-up investigation reports pre-opened on desk for patients in the next 3 serials.',
                          '• পরবর্তী ৩ সিরিয়ালের রোগীদের ফলোআপ রিপোর্ট ডেস্কে আগেই প্রস্তুত রাখুন।',
                        )}
                      </p>
                      <p className="text-xs text-on-surface-variant leading-relaxed">
                        {t('• Near-turn alerts trigger automatically at', '• নিকটবর্তী পালা সতর্কতা স্বয়ংক্রিয়ভাবে পাঠানো হয় যখন')}{' '}
                        <strong className="text-on-surface">
                          {t(
                            `${state.org.near_turn_threshold} patients ahead`,
                            `${n(state.org.near_turn_threshold)} জন রোগী বাকি`,
                          )}
                        </strong>
                        {t('.', ' থাকে।')}
                      </p>
                      <div className="mt-1 p-2.5 bg-primary/5 rounded-xl flex items-center gap-2 text-primary">
                        <Headphones
                          className="h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="text-xs font-medium">
                          {t(
                            'Lobby Audio Callout: Ready (Web Speech)',
                            'লবি অডিও ঘোষণা: প্রস্তুত (ওয়েব স্পিচ)',
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Sticky Receptionist Control Dock */}
              {!isClosed ? (
                <aside
                  aria-label={t('Queue Control Dock', 'কিউ কন্ট্রোল ডক')}
                  className="sticky bottom-0 lg:fixed lg:bottom-0 lg:left-64 lg:right-0 bg-surface-container-lowest/95 backdrop-blur-md shadow-[0_-4px_20px_rgba(15,23,42,0.06)] border-t border-outline-variant/20 z-30 px-4 sm:px-8 py-3 print:hidden"
                >
                  <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-3">
                    {/* Quick Statistics Pill */}
                    <div className="flex flex-wrap items-center justify-center gap-3 bg-surface-container px-4 py-1.5 rounded-full text-xs">
                      <div className="flex items-center gap-1.5">
                        <CheckCheck
                          className="h-3.5 w-3.5 text-primary"
                          aria-hidden="true"
                        />
                        <span className="text-on-surface font-medium">
                          {t('Served:', 'সম্পন্ন:')}{' '}
                          <strong className="font-mono font-bold text-primary tabular-nums">
                            {n(servedCount)}
                          </strong>
                        </span>
                      </div>
                      <span className="text-outline-variant" aria-hidden="true">
                        |
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Hourglass
                          className="h-3.5 w-3.5 text-tertiary"
                          aria-hidden="true"
                        />
                        <span className="text-on-surface font-medium">
                          {t('Waiting:', 'অপেক্ষমাণ:')}{' '}
                          <strong className="font-mono font-bold text-tertiary tabular-nums">
                            {n(state.waiting_count)}
                          </strong>
                        </span>
                      </div>
                      <span className="text-outline-variant" aria-hidden="true">
                        |
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Timer
                          className="h-3.5 w-3.5 text-[#904d00]"
                          aria-hidden="true"
                        />
                        <span className="text-on-surface font-medium">
                          {t('Avg Pace:', 'গড় সময়:')}{' '}
                          <strong className="font-mono font-bold text-on-surface tabular-nums">
                            {t(`${paceMinutes} min`, `${n(paceMinutes)} মি.`)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* High-Frequency Execution Dock Buttons */}
                    <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
                      {state.session.status === 'open' ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleStatusChange('paused')}
                          className="min-h-[44px] px-4 py-2.5 bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors rounded-xl text-[13px] font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-2xs cursor-pointer disabled:opacity-50"
                        >
                          <Pause
                            className="h-4 w-4 text-[#904d00] shrink-0"
                            aria-hidden="true"
                          />
                          <span>{t('Pause Queue', 'সেশন বিরতি')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleStatusChange('open')}
                          className="min-h-[44px] px-4 py-2.5 bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors rounded-xl text-[13px] font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-2xs cursor-pointer disabled:opacity-50"
                        >
                          <Play
                            className="h-4 w-4 text-primary shrink-0"
                            aria-hidden="true"
                          />
                          <span>{t('Resume Queue', 'কিউ চালু করুন')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          issueInputRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                          issueInputRef.current?.focus();
                        }}
                        className="min-h-[44px] px-5 py-2.5 bg-primary text-on-primary hover:bg-primary-container transition-all duration-200 rounded-xl text-[13px] font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-md active:scale-[0.98] cursor-pointer"
                      >
                        <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('+ Issue New Token', '+ নতুন টোকেন ইস্যু')}</span>
                      </button>
                    </div>
                  </div>
                </aside>
              ) : null}
            </div>
          ) : null}
        </div>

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
            initialLocation={chamberLocation ?? ''}
            timezone={timezone}
            onSave={handleSaveSchedule}
          />
        ) : null}

        {/* S8 Printable Slip Success Sheet (outside print:hidden desk container) */}
        {state ? (
          <TokenIssuedSheet
            token={issuedSheetToken}
            orgName={state.org.name}
            chamberLocation={chamberLocation}
            sessionName={state.session.name}
            intake={
              issuedSheetToken ? intakes[issuedSheetToken.id] ?? null : null
            }
            servingNumber={state.serving_token?.token_number ?? null}
            peopleAhead={issuedAheadCount}
            estimatedWaitMinutes={
              issuedAheadCount !== null
                ? Math.max(1, issuedAheadCount * paceMinutes)
                : null
            }
            avgConsultMinutes={paceMinutes}
            onClose={() => setIssuedSheetToken(null)}
            onIssueNext={() => {
              window.setTimeout(() => {
                issueInputRef.current?.focus();
              }, 50);
            }}
            onOpenPatientView={(code) => onNavigate(`/q/${code}`)}
          />
        ) : null}

        {/* Skip / Hold Confirmation Dialog */}
        <Dialog
          open={skipDialogOpen}
          onClose={() => {
            if (busyAction !== 'skip') setSkipDialogOpen(false);
          }}
          title={
            state?.serving_token
              ? t(
                  `Skip token #${state.serving_token.token_number}?`,
                  `টোকেন #${n(state.serving_token.token_number)} স্কিপ করবেন?`,
                )
              : t('Skip or Hold Patient?', 'বর্তমান টোকেন স্কিপ করবেন?')
          }
          description={t(
            'Skipping marks this patient as skipped and immediately calls the next waiting token.',
            'স্কিপ করলে এই রোগী বাদ হিসেবে চিহ্নিত হবেন এবং সাথে সাথে পরবর্তী অপেক্ষমাণ রোগীকে ডাকা হবে।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={busyAction === 'skip'}
                onClick={() => setSkipDialogOpen(false)}
              >
                {t('Cancel', 'বাতিল')}
              </Button>
              <Button
                type="submit"
                form="skip-confirm-form"
                variant="destructive"
                loading={busyAction === 'skip'}
                disabled={busyAction === 'skip' || !state?.serving_token}
              >
                {t('Confirm Skip', 'স্কিপ নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <form
            id="skip-confirm-form"
            onSubmit={handleConfirmSkip}
            noValidate
            className="space-y-3"
          >
            <div className="flex items-start gap-2 rounded-xl bg-error-container/35 px-3 py-2.5 text-xs text-on-error-container">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {state?.serving_token?.label
                  ? t(
                      `Hold or skip ${state.serving_token.label} (#${state.serving_token.token_number})?`,
                      `${state.serving_token.label} (#${n(state.serving_token.token_number)})-কে স্কিপ বা হোল্ড করবেন?`,
                    )
                  : t(
                      'You can recall skipped patients back to the tail of the queue anytime.',
                      'স্কিপ করা রোগীদের যেকোনো সময় পুনরায় সিরিয়ালের শেষে যুক্ত করতে পারবেন।',
                    )}
              </span>
            </div>

            <div className="flex flex-col gap-1.5 bg-surface-container-low p-3 rounded-xl">
              {SKIP_PRESET_REASONS.map((preset) => {
                const label = t(preset.en, preset.bn);
                return (
                  <label
                    key={preset.en}
                    className="flex items-center gap-2 text-xs text-on-surface cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="skip-preset-reason"
                      checked={skipReason === label}
                      onChange={() => {
                        setSkipReason(label);
                        setSkipReasonError(null);
                      }}
                      disabled={busyAction === 'skip'}
                      className="h-4 w-4 accent-primary"
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>

            <Input
              id="desk-skip-reason"
              label={t('Optional Reason', 'কারণ (ঐচ্ছিক)')}
              value={skipReason}
              onChange={(e) => {
                setSkipReason(e.target.value);
                setSkipReasonError(null);
              }}
              placeholder={t(
                'e.g. Patient did not respond when called',
                'যেমন: ডাকার পর রোগী উপস্থিত ছিলেন না',
              )}
              maxLength={120}
              error={skipReasonError}
              disabled={busyAction === 'skip'}
            />
          </form>
        </Dialog>

        {/* Quick Reception Note Dialog */}
        <Dialog
          open={noteModalToken !== null}
          onClose={() => setNoteModalToken(null)}
          title={
            noteModalToken
              ? t(
                  `Reception Note: Token #${noteModalToken.token_number}`,
                  `রিসেপশন নোট: টোকেন #${n(noteModalToken.token_number)}`,
                )
              : t('Reception Note', 'রিসেপশন নোট')
          }
          description={t(
            'Attach a quick local desk note visible only to reception staff.',
            'শুধুমাত্র রিসেপশন ডেস্কের জন্য একটি দ্রুত নোট লিখুন।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setNoteModalToken(null)}
              >
                {t('Close', 'বন্ধ করুন')}
              </Button>
              <Button type="submit" form="token-note-form">
                {t('Save Note', 'নোট সংরক্ষণ করুন')}
              </Button>
            </>
          }
        >
          <form id="token-note-form" onSubmit={handleSaveTokenNote}>
            <label htmlFor="quick-note-textarea" className="sr-only">
              {t('Reception Note', 'রিসেপশন নোট')}
            </label>
            <textarea
              id="quick-note-textarea"
              rows={3}
              maxLength={120}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder={t(
                'e.g. Needs wheelchair assistance, ECG report checked at counter...',
                'যেমন: হুইলচেয়ার সহায়তা প্রয়োজন, কাউন্টারে ইসিজি রিপোর্ট দেখা হয়েছে...',
              )}
              className="w-full p-3 bg-surface-container-low rounded-xl text-sm text-on-surface border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </form>
        </Dialog>

        {/* Close Session Confirmation Dialog */}
        <Dialog
          open={closeConfirmOpen}
          onClose={() => {
            if (busyAction !== 'closed') setCloseConfirmOpen(false);
          }}
          title={t('Close active queue session?', 'চলমান কিউ সেশন বন্ধ করবেন?')}
          description={t(
            'Closing ends the session permanently, marks any currently serving token as interrupted, and cancels remaining waiting tokens.',
            'সেশন বন্ধ করলে এটি স্থায়ীভাবে শেষ হবে, চলমান সিরিয়াল স্থগিত হিসেবে চিহ্নিত হবে এবং বাকি অপেক্ষমাণ টোকেনগুলো বাতিল হবে।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={busyAction === 'closed'}
                onClick={() => setCloseConfirmOpen(false)}
              >
                {t('Keep Open', 'চালু রাখুন')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                loading={busyAction === 'closed'}
                disabled={busyAction === 'closed' || !state}
                onClick={() => handleStatusChange('closed')}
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

        {/* Cancel Waiting Token Confirmation Dialog */}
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
            'Cancelling permanently removes this patient from the waiting queue. They will need a new token slip to rejoin.',
            'বাতিল করলে এই রোগী অপেক্ষমাণ তালিকা থেকে স্থায়ীভাবে বাদ যাবেন। আবার যুক্ত হতে নতুন টোকেন স্লিপ লাগবে।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={Boolean(busyAction?.startsWith('cancel:'))}
                onClick={() => setCancelConfirmToken(null)}
              >
                {t('Keep Waiting', 'অপেক্ষায় রাখুন')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                loading={Boolean(busyAction?.startsWith('cancel:'))}
                disabled={
                  Boolean(busyAction?.startsWith('cancel:')) ||
                  !cancelConfirmToken
                }
                onClick={handleConfirmCancelToken}
              >
                {t('Confirm Cancel', 'বাতিল নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          {cancelConfirmToken ? (
            <p className="text-sm text-on-surface-variant">
              {cancelConfirmToken.label
                ? t(
                    `Patient note: ${cancelConfirmToken.label}. `,
                    `রোগীর নোট: ${cancelConfirmToken.label}। `,
                  )
                : ''}
              {t(
                'Their live link will immediately display “Token cancelled”.',
                'তাদের লাইভ লিংকে সাথে সাথেই “টোকেন বাতিল হয়েছে” দেখাবে।',
              )}
            </p>
          ) : null}
        </Dialog>

        {/* Recall Skipped Token Confirmation Dialog */}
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
            'Recalling places this skipped patient back into the waiting line at the end of the queue while keeping their original token number.',
            'আগের টোকেন নম্বর ঠিক রেখে এই রোগীকে পুনরায় অপেক্ষমাণ তালিকার শেষে যুক্ত করা হবে।',
          )}
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={Boolean(busyAction?.startsWith('recall:'))}
                onClick={() => setRecallConfirmToken(null)}
              >
                {t('Keep Skipped', 'স্কিপ রাখুন')}
              </Button>
              <Button
                type="button"
                loading={Boolean(busyAction?.startsWith('recall:'))}
                disabled={
                  Boolean(busyAction?.startsWith('recall:')) ||
                  !recallConfirmToken
                }
                onClick={handleConfirmRecallToken}
              >
                {t('Confirm Recall', 'পুনরায় যুক্ত নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          {recallConfirmToken ? (
            <p className="text-sm text-on-surface-variant">
              {t(
                `Token #${recallConfirmToken.token_number}${recallConfirmToken.label ? ` (${recallConfirmToken.label})` : ''} will move from skipped to waiting at the back of the line.`,
                `টোকেন #${n(recallConfirmToken.token_number)}${recallConfirmToken.label ? ` (${recallConfirmToken.label})` : ''} স্কিপ তালিকা থেকে লাইনের শেষে অপেক্ষমাণ হিসেবে যুক্ত হবে।`,
              )}
            </p>
          ) : null}
        </Dialog>

        {/* Undo (<=30s) Confirmation Dialog */}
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
                type="button"
                variant="ghost"
                disabled={busyAction === 'undo'}
                onClick={() => setUndoConfirmOpen(false)}
              >
                {t('Keep Current', 'বর্তমান অবস্থা রাখুন')}
              </Button>
              <Button
                type="button"
                loading={busyAction === 'undo'}
                disabled={busyAction === 'undo' || !state}
                onClick={handleConfirmUndo}
              >
                {t('Confirm Undo', 'পূর্বাবস্থায় ফেরানো নিশ্চিত করুন')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-on-surface-variant">
            {undoWindow?.tokenNumber
              ? t(
                  `Restores token #${undoWindow.tokenNumber} back to Now Serving.`,
                  `টোকেন #${n(undoWindow.tokenNumber)} পুনরায় এখন চলছে অবস্থায় ফিরিয়ে আনবে।`,
                )
              : t(
                  'The previous serving patient will be restored and any newly called waiting token will return to waiting.',
                  'আগের চলমান রোগী পুনরায় সক্রিয় হবে এবং নতুন ডাকা টোকেনটি আবার অপেক্ষমাণ তালিকায় ফিরে যাবে।',
                )}
          </p>
        </Dialog>
      </main>
    </RequireStaffAuth>
  );
}
