import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { ConnectionStateKind } from '../../components/queue/ConnectionBadge';

export type QueueRealtimeSubscribeStatus =
  | 'SUBSCRIBED'
  | 'CHANNEL_ERROR'
  | 'TIMED_OUT'
  | 'CLOSED'
  | 'POLLING_ONLY';

export interface QueueLiveState<TData> {
  data: TData | null;
  lastAppliedVersion: number;
  lastUpdatedIso: string | null;
  connection: ConnectionStateKind;
  isSubscribed: boolean;
  hasSubscribedOnce: boolean;
  wasDropped: boolean;
  isOffline: boolean;
  isStale: boolean;
  notFound: boolean;
  loading: boolean;
  error: string | null;
}

export type QueueLiveAction<TData> =
  | {
      type: 'RESET';
      initialData?: TData | null;
      initialVersion?: number;
      initialUpdatedIso?: string | null;
      initialNotFound?: boolean;
      loading?: boolean;
      isOffline?: boolean;
      realtimeDisabled?: boolean;
    }
  | { type: 'FETCH_START' }
  | {
      type: 'FETCH_SUCCESS';
      data: TData;
      version: number;
      updatedIso?: string | null;
      force?: boolean;
    }
  | { type: 'FETCH_NOT_FOUND' }
  | { type: 'FETCH_ERROR'; message: string; isOffline?: boolean }
  | { type: 'CLEAR_ERROR' }
  | { type: 'NETWORK_CHANGE'; online: boolean; realtimeDisabled?: boolean }
  | {
      type: 'REALTIME_STATUS';
      status: QueueRealtimeSubscribeStatus;
      isOffline?: boolean;
    };

export function createInitialQueueLiveState<TData>(options: {
  initialData?: TData | null;
  initialVersion?: number;
  initialUpdatedIso?: string | null;
  initialNotFound?: boolean;
  loading?: boolean;
  isOffline?: boolean;
  realtimeDisabled?: boolean;
} = {}): QueueLiveState<TData> {
  const hasInitial = options.initialData != null;
  const offline = Boolean(options.isOffline);
  const pollingOnly = Boolean(options.realtimeDisabled);

  return {
    data: options.initialData ?? null,
    lastAppliedVersion: hasInitial ? (options.initialVersion ?? 0) : 0,
    lastUpdatedIso: hasInitial ? (options.initialUpdatedIso ?? null) : null,
    connection: offline ? 'offline' : pollingOnly ? 'polling' : 'reconnecting',
    isSubscribed: false,
    hasSubscribedOnce: false,
    wasDropped: false,
    isOffline: offline,
    isStale: offline && hasInitial,
    notFound: Boolean(options.initialNotFound),
    loading: Boolean(options.loading),
    error: null,
  };
}

/**
 * Signal is only a wake-up hint: refetch ONLY when payload has numeric v > lastAppliedVersion.
 * Duplicate (v === lastAppliedVersion), out-of-order (v < lastAppliedVersion), or malformed payloads are ignored.
 */
export function shouldRefetchOnSignal(
  lastAppliedVersion: number,
  payload: unknown,
): boolean {
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  const v = (payload as Record<string, unknown>).v;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    return false;
  }
  return v > lastAppliedVersion;
}

/**
 * Reconcile authoritative state whenever Realtime reaches SUBSCRIBED after a drop
 * (CHANNEL_ERROR / TIMED_OUT / CLOSED / offline transition). Avoids double-fetching
 * on the clean initial SUBSCRIBED handshake right after initial load.
 */
export function shouldRefetchOnSubscriptionStatus(
  state: Pick<QueueLiveState<unknown>, 'wasDropped' | 'isOffline'>,
  status: string,
): boolean {
  return status === 'SUBSCRIBED' && !state.isOffline && state.wasDropped;
}

/**
 * Jittered 10-15s fallback polling is active ONLY when not subscribed to Realtime
 * (or when Realtime is explicitly disabled), online, and tab is visible.
 */
export function shouldPollWhenNotSubscribed(
  state: Pick<QueueLiveState<unknown>, 'isSubscribed' | 'isOffline'>,
  isVisible: boolean,
  realtimeDisabled: boolean,
): boolean {
  if (state.isOffline || !isVisible) {
    return false;
  }
  return realtimeDisabled || !state.isSubscribed;
}

export function computeJitteredPollDelayMs(
  randomFn: () => number = Math.random,
  minMs = 10_000,
  maxMs = 15_000,
): number {
  const span = Math.max(0, maxMs - minMs);
  const clamped = Math.min(0.999999, Math.max(0, randomFn()));
  return minMs + Math.floor(clamped * span);
}

export function isRealtimeDisabledByEnv(): boolean {
  const metaEnv = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env;
  const envDisabled =
    metaEnv?.VITE_DISABLE_REALTIME === 'true' ||
    metaEnv?.NEXT_PUBLIC_DISABLE_REALTIME === 'true';
  const windowDisabled =
    typeof window !== 'undefined' &&
    (window as unknown as { __QP_DISABLE_REALTIME__?: boolean })
      .__QP_DISABLE_REALTIME__ === true;
  return Boolean(envDisabled || windowDisabled);
}

export function queueLiveReducer<TData>(
  state: QueueLiveState<TData>,
  action: QueueLiveAction<TData>,
): QueueLiveState<TData> {
  switch (action.type) {
    case 'RESET':
      return createInitialQueueLiveState({
        initialData: action.initialData,
        initialVersion: action.initialVersion,
        initialUpdatedIso: action.initialUpdatedIso,
        initialNotFound: action.initialNotFound,
        loading: action.loading,
        isOffline: action.isOffline,
        realtimeDisabled: action.realtimeDisabled,
      });

    case 'FETCH_START':
      return {
        ...state,
        loading: state.data === null && !state.notFound,
        error: null,
      };

    case 'FETCH_SUCCESS': {
      if (
        !action.force &&
        state.data !== null &&
        action.version < state.lastAppliedVersion
      ) {
        return state;
      }
      return {
        ...state,
        data: action.data,
        lastAppliedVersion: action.version,
        lastUpdatedIso: action.updatedIso ?? state.lastUpdatedIso,
        loading: false,
        notFound: false,
        error: null,
        isStale: false,
        isOffline: false,
        connection: state.isSubscribed
          ? 'live'
          : state.connection === 'offline'
            ? 'reconnecting'
            : state.connection,
      };
    }

    case 'FETCH_NOT_FOUND':
      return {
        ...state,
        data: null,
        notFound: true,
        loading: false,
        error: null,
        isStale: false,
      };

    case 'FETCH_ERROR': {
      const offline = Boolean(action.isOffline);
      return {
        ...state,
        loading: false,
        error: action.message,
        isStale: Boolean(state.data),
        isOffline: offline ? true : state.isOffline,
        isSubscribed: offline ? false : state.isSubscribed,
        wasDropped: offline
          ? state.hasSubscribedOnce || state.data !== null
          : state.wasDropped,
        connection: offline ? 'offline' : state.connection,
      };
    }

    case 'CLEAR_ERROR':
      return state.error === null ? state : { ...state, error: null };

    case 'NETWORK_CHANGE': {
      if (!action.online) {
        return {
          ...state,
          isOffline: true,
          isSubscribed: false,
          isStale: Boolean(state.data),
          wasDropped:
            state.hasSubscribedOnce || state.data !== null
              ? true
              : state.wasDropped,
          connection: 'offline',
        };
      }
      return {
        ...state,
        isOffline: false,
        connection: action.realtimeDisabled
          ? 'polling'
          : state.isSubscribed
            ? 'live'
            : 'reconnecting',
      };
    }

    case 'REALTIME_STATUS': {
      const offline = Boolean(action.isOffline) || state.isOffline;
      if (action.status === 'SUBSCRIBED') {
        return {
          ...state,
          isSubscribed: !offline,
          hasSubscribedOnce: true,
          wasDropped: offline ? true : false,
          connection: offline ? 'offline' : 'live',
        };
      }
      if (action.status === 'POLLING_ONLY') {
        return {
          ...state,
          isSubscribed: false,
          connection: offline ? 'offline' : 'polling',
        };
      }
      return {
        ...state,
        isSubscribed: false,
        wasDropped: true,
        connection: offline ? 'offline' : 'reconnecting',
      };
    }
  }
}

export interface UseQueueLiveOptions<TData> {
  resourceKey: string | null | undefined;
  channel?: string | null | undefined;
  closed?: boolean;
  fetcher: (key: string) => Promise<TData>;
  getVersion: (data: TData) => number;
  getChannel?: (data: TData) => string | null | undefined;
  getUpdatedIso?: (data: TData) => string | null | undefined;
  isClosed?: (data: TData) => boolean;
  isNotFoundError?: (err: unknown) => boolean;
  initialData?: TData | null;
  initialNotFound?: boolean;
  realtimeDisabled?: boolean;
  loadSupabaseClient?: () => Promise<SupabaseClient>;
  pollRangeMs?: [number, number];
  onDataApplied?: (data: TData) => void;
}

export interface RefetchOptions {
  force?: boolean;
  throwOnError?: boolean;
}

export interface UseQueueLiveResult<TData> {
  state: QueueLiveState<TData>;
  refetch: (options?: RefetchOptions) => Promise<TData | null>;
  clearError: () => void;
}

async function defaultLoadSupabaseClient(): Promise<SupabaseClient> {
  const mod = await import('../../lib/supabase/browser');
  return mod.createSupabaseBrowserClient() as unknown as SupabaseClient;
}

function getBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function normalizeRealtimeStatus(status: string): QueueRealtimeSubscribeStatus {
  if (status === 'SUBSCRIBED') return 'SUBSCRIBED';
  if (status === 'TIMED_OUT') return 'TIMED_OUT';
  if (status === 'CLOSED') return 'CLOSED';
  return 'CHANNEL_ERROR';
}

/**
 * Shared live synchronization hook for both patient (/q/[code]) and staff (/queue/[sessionId], /dashboard) views:
 * - Subscribes to Supabase Broadcast topic `q:<channel>` (`queue_changed`)
 * - Refetches authoritative state ONLY when event `v > lastAppliedVersion`
 * - Immediately reconciles on `SUBSCRIBED` after drop, tab `visibilitychange`, and browser `online`
 * - Runs jittered 10-15s polling ONLY when not subscribed (or when realtimeDisabled=true)
 */
export function useQueueLive<TData>({
  resourceKey,
  channel,
  closed = false,
  fetcher,
  getVersion,
  getChannel,
  getUpdatedIso,
  isClosed,
  isNotFoundError,
  initialData = null,
  initialNotFound = false,
  realtimeDisabled = false,
  loadSupabaseClient = defaultLoadSupabaseClient,
  pollRangeMs = [10_000, 15_000],
  onDataApplied,
}: UseQueueLiveOptions<TData>): UseQueueLiveResult<TData> {
  const effectiveRealtimeDisabled = realtimeDisabled || isRealtimeDisabledByEnv();

  const [state, dispatch] = useReducer(
    queueLiveReducer<TData>,
    undefined,
    () =>
      createInitialQueueLiveState<TData>({
        initialData,
        initialVersion: initialData ? getVersion(initialData) : 0,
        initialUpdatedIso: initialData ? (getUpdatedIso?.(initialData) ?? null) : null,
        initialNotFound,
        loading: Boolean(resourceKey) && !initialData && !initialNotFound,
        isOffline: !getBrowserOnline(),
        realtimeDisabled: effectiveRealtimeDisabled,
      }),
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const getVersionRef = useRef(getVersion);
  getVersionRef.current = getVersion;
  const getUpdatedIsoRef = useRef(getUpdatedIso);
  getUpdatedIsoRef.current = getUpdatedIso;
  const isNotFoundRef = useRef(isNotFoundError);
  isNotFoundRef.current = isNotFoundError;
  const onDataAppliedRef = useRef(onDataApplied);
  onDataAppliedRef.current = onDataApplied;
  const loadSupabaseRef = useRef(loadSupabaseClient);
  loadSupabaseRef.current = loadSupabaseClient;
  const initialNotFoundRef = useRef(initialNotFound);
  initialNotFoundRef.current = initialNotFound;

  const inFlightGenRef = useRef<number | null>(null);
  const nextGenRef = useRef(0);
  const queuedForceRef = useRef<boolean | null>(null);
  const mountedKeyRef = useRef<string | null>(resourceKey ?? null);
  mountedKeyRef.current = resourceKey ?? null;

  const refetch = useCallback(
    async (options: RefetchOptions = {}): Promise<TData | null> => {
      const activeKey = resourceKey;
      if (!activeKey) {
        return null;
      }

      if (!getBrowserOnline()) {
        dispatch({
          type: 'NETWORK_CHANGE',
          online: false,
          realtimeDisabled: effectiveRealtimeDisabled,
        });
        return null;
      }

      if (inFlightGenRef.current !== null) {
        queuedForceRef.current =
          Boolean(queuedForceRef.current) || Boolean(options.force);
        return null;
      }

      nextGenRef.current += 1;
      const gen = nextGenRef.current;
      inFlightGenRef.current = gen;
      if (stateRef.current.data === null && !stateRef.current.notFound) {
        dispatch({ type: 'FETCH_START' });
      }

      try {
        const result = await fetcherRef.current(activeKey);
        if (mountedKeyRef.current !== activeKey || gen !== nextGenRef.current) {
          return null;
        }
        const version = getVersionRef.current(result);
        const updatedIso = getUpdatedIsoRef.current?.(result) ?? null;

        if (
          options.force ||
          stateRef.current.data === null ||
          version >= stateRef.current.lastAppliedVersion
        ) {
          dispatch({
            type: 'FETCH_SUCCESS',
            data: result,
            version,
            updatedIso,
            force: options.force,
          });
          onDataAppliedRef.current?.(result);
        }
        return result;
      } catch (err) {
        if (mountedKeyRef.current !== activeKey || gen !== nextGenRef.current) {
          return null;
        }
        if (isNotFoundRef.current?.(err)) {
          dispatch({ type: 'FETCH_NOT_FOUND' });
          if (options.throwOnError) {
            throw err;
          }
          return null;
        }
        const offlineNow = !getBrowserOnline();
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to refresh queue state right now.';
        dispatch({
          type: 'FETCH_ERROR',
          message,
          isOffline: offlineNow,
        });
        if (options.throwOnError) {
          throw err;
        }
        return null;
      } finally {
        if (inFlightGenRef.current === gen) {
          inFlightGenRef.current = null;
          const queuedForce = queuedForceRef.current;
          if (queuedForce !== null && mountedKeyRef.current === activeKey) {
            queuedForceRef.current = null;
            void refetch({ force: queuedForce });
          }
        }
      }
    },
    [resourceKey, effectiveRealtimeDisabled],
  );

  // Sync SSR/initial props and perform initial authoritative fetch when needed
  useEffect(() => {
    inFlightGenRef.current = null;
    nextGenRef.current += 1;
    queuedForceRef.current = null;

    if (!resourceKey) {
      dispatch({
        type: 'RESET',
        initialData: null,
        initialNotFound: Boolean(initialNotFoundRef.current),
        loading: false,
        isOffline: !getBrowserOnline(),
        realtimeDisabled: effectiveRealtimeDisabled,
      });
      return;
    }

    if (initialData) {
      dispatch({
        type: 'RESET',
        initialData,
        initialVersion: getVersionRef.current(initialData),
        initialUpdatedIso: getUpdatedIsoRef.current?.(initialData) ?? null,
        initialNotFound: false,
        loading: false,
        isOffline: !getBrowserOnline(),
        realtimeDisabled: effectiveRealtimeDisabled,
      });
      onDataAppliedRef.current?.(initialData);
      return;
    }

    if (initialNotFound) {
      dispatch({
        type: 'RESET',
        initialData: null,
        initialNotFound: true,
        loading: false,
        isOffline: !getBrowserOnline(),
        realtimeDisabled: effectiveRealtimeDisabled,
      });
      return;
    }

    dispatch({
      type: 'RESET',
      initialData: null,
      initialNotFound: false,
      loading: true,
      isOffline: !getBrowserOnline(),
      realtimeDisabled: effectiveRealtimeDisabled,
    });
    void refetch({ force: true });
  }, [
    resourceKey,
    initialData,
    initialNotFound,
    effectiveRealtimeDisabled,
    refetch,
  ]);

  const resolvedChannel =
    channel ?? (state.data ? getChannel?.(state.data) ?? null : null);
  const resolvedClosed =
    closed || (state.data ? Boolean(isClosed?.(state.data)) : false);

  // Network online/offline + tab visibilitychange reconcile
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOffline = () => {
      dispatch({
        type: 'NETWORK_CHANGE',
        online: false,
        realtimeDisabled: effectiveRealtimeDisabled,
      });
    };

    const handleOnline = () => {
      dispatch({
        type: 'NETWORK_CHANGE',
        online: true,
        realtimeDisabled: effectiveRealtimeDisabled,
      });
      if (resourceKey && !resolvedClosed) {
        void refetch();
      }
    };

    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        getBrowserOnline() &&
        resourceKey &&
        !resolvedClosed
      ) {
        void refetch();
      }
    };

    if (!getBrowserOnline()) {
      handleOffline();
    }

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [resourceKey, resolvedClosed, effectiveRealtimeDisabled, refetch]);

  // Supabase Realtime Broadcast subscription on q:<channel>
  useEffect(() => {
    if (!resourceKey || !resolvedChannel || resolvedClosed) {
      return;
    }

    if (effectiveRealtimeDisabled) {
      dispatch({
        type: 'REALTIME_STATUS',
        status: 'POLLING_ONLY',
        isOffline: !getBrowserOnline(),
      });
      return;
    }

    let cancelled = false;
    let supabaseClient: SupabaseClient | null = null;
    let channelSub: RealtimeChannel | null = null;

    void loadSupabaseRef
      .current()
      .then((client) => {
        if (cancelled) return;
        supabaseClient = client;
        const topic = `q:${resolvedChannel}`;
        channelSub = client
          .channel(topic)
          .on('broadcast', { event: 'queue_changed' }, (msg) => {
            if (cancelled) return;
            if (
              shouldRefetchOnSignal(
                stateRef.current.lastAppliedVersion,
                msg?.payload,
              )
            ) {
              void refetch();
            }
          })
          .subscribe((rawStatus) => {
            if (cancelled) return;
            const status = normalizeRealtimeStatus(String(rawStatus));
            const shouldReconcile = shouldRefetchOnSubscriptionStatus(
              stateRef.current,
              status,
            );
            dispatch({
              type: 'REALTIME_STATUS',
              status,
              isOffline: !getBrowserOnline(),
            });
            if (shouldReconcile) {
              void refetch();
            }
          });
      })
      .catch(() => {
        if (!cancelled) {
          dispatch({
            type: 'REALTIME_STATUS',
            status: 'POLLING_ONLY',
            isOffline: !getBrowserOnline(),
          });
        }
      });

    return () => {
      cancelled = true;
      if (supabaseClient && channelSub) {
        void supabaseClient.removeChannel(channelSub);
      }
    };
  }, [
    resourceKey,
    resolvedChannel,
    resolvedClosed,
    effectiveRealtimeDisabled,
    refetch,
  ]);

  // Jittered 10-15s fallback polling active ONLY when not subscribed (or realtimeDisabled)
  const needsPolling =
    Boolean(resourceKey) &&
    Boolean(resolvedChannel) &&
    !resolvedClosed &&
    !state.isOffline &&
    (effectiveRealtimeDisabled || !state.isSubscribed);

  const [pollMinMs, pollMaxMs] = pollRangeMs;

  useEffect(() => {
    if (!needsPolling || typeof window === 'undefined') {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      const delayMs = computeJitteredPollDelayMs(
        Math.random,
        pollMinMs,
        pollMaxMs,
      );
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        const visible =
          typeof document === 'undefined' ||
          document.visibilityState === 'visible';
        if (
          shouldPollWhenNotSubscribed(
            stateRef.current,
            visible,
            effectiveRealtimeDisabled,
          )
        ) {
          void refetch().finally(scheduleNext);
        } else {
          scheduleNext();
        }
      }, delayMs);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [needsPolling, effectiveRealtimeDisabled, pollMinMs, pollMaxMs, refetch]);

  const clearError = useCallback(() => {
    dispatch({ type: 'CLEAR_ERROR' });
  }, []);

  return {
    state,
    refetch,
    clearError,
  };
}
