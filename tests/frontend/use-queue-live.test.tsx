// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDevMockSessionController } from '../../features/auth/mockAdapter';
import type { StaffAuthState } from '../../features/auth/useStaffAuth';
import { PublicTokenScreen } from '../../features/public/PublicTokenScreen';
import {
  computeJitteredPollDelayMs,
  createInitialQueueLiveState,
  queueLiveReducer,
  shouldPollWhenNotSubscribed,
  shouldRefetchOnSignal,
  shouldRefetchOnSubscriptionStatus,
  useQueueLive,
} from '../../features/queue/useQueueLive';
import { LiveQueueScreen } from '../../features/staff/LiveQueueScreen';
import type { PublicTokenStatusFound } from '../../lib/contracts/public';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const CODE_32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

function makeProjection(
  overrides: Partial<PublicTokenStatusFound> = {},
): PublicTokenStatusFound {
  return {
    found: true,
    org_name: 'Dhaka Care Chamber',
    channel: '00112233445566778899aabbccddeeff',
    session_status: 'open',
    session_version: 1,
    token_number: 5,
    token_status: 'waiting',
    serving_number: 2,
    serving_elapsed_seconds: 60,
    people_ahead: 2,
    sample_size: 3,
    avg_service_seconds: 300,
    service_stddev_seconds: 40,
    default_service_seconds: 420,
    near_turn_threshold: 3,
    server_time: '2026-11-28T10:00:00.000Z',
    ...overrides,
  };
}

function createFakeRealtimeHub() {
  type Listener = (msg: { payload?: unknown }) => void;
  type StatusCb = (status: string) => void;

  const channels = new Map<
    string,
    Set<{ listeners: Listener[]; statusCbs: StatusCb[] }>
  >();

  const makeClient = (): SupabaseClient =>
    ({
      channel: (topic: string) => {
        const entry = { listeners: [] as Listener[], statusCbs: [] as StatusCb[] };
        if (!channels.has(topic)) {
          channels.set(topic, new Set());
        }
        channels.get(topic)!.add(entry);

        const sub = {
          on: (
            _type: string,
            _filter: { event?: string },
            cb: Listener,
          ) => {
            entry.listeners.push(cb);
            return sub;
          },
          subscribe: (cb: StatusCb) => {
            entry.statusCbs.push(cb);
            queueMicrotask(() => cb('SUBSCRIBED'));
            return sub;
          },
        };
        return sub;
      },
      removeChannel: async (sub: unknown) => {
        for (const set of channels.values()) {
          for (const entry of set) {
            if (entry === sub) {
              set.delete(entry);
            }
          }
        }
        return 'ok';
      },
    }) as unknown as SupabaseClient;

  return {
    loadClient: async () => makeClient(),
    emitStatus: (topic: string, status: string) => {
      for (const entry of channels.get(topic) ?? []) {
        for (const cb of entry.statusCbs) cb(status);
      }
    },
    emitSignal: (topic: string, payload: unknown) => {
      for (const entry of channels.get(topic) ?? []) {
        for (const cb of entry.listeners) cb({ payload });
      }
    },
    getTopics: () => Array.from(channels.keys()),
  };
}

function makeStaffAuth(
  controller: ReturnType<typeof createDevMockSessionController>,
  email: string,
): StaffAuthState {
  const user = controller.signIn(email);
  return {
    configured: true,
    mockMode: true,
    configError: null,
    loading: false,
    user,
    accessToken: 'mock-jwt',
    apiClient: controller.apiClient,
    signIn: async () => ({ error: null }),
    signUp: async () => ({ error: null, hasSession: true }),
    signOut: async () => undefined,
  };
}

describe('UNIT-06: queueLiveReducer, signal filtering & live sync hook', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('UNIT-06 reducer: ignores duplicate/out-of-order signals & stale fetches, handles drop recovery and polling predicates', () => {
    expect(shouldRefetchOnSignal(5, { v: 6 })).toBe(true);
    expect(shouldRefetchOnSignal(5, { v: 5 })).toBe(false);
    expect(shouldRefetchOnSignal(5, { v: 4 })).toBe(false);
    expect(shouldRefetchOnSignal(5, { v: 'bad' })).toBe(false);
    expect(shouldRefetchOnSignal(5, null)).toBe(false);

    for (let i = 0; i < 20; i += 1) {
      const d = computeJitteredPollDelayMs(() => i / 20);
      expect(d).toBeGreaterThanOrEqual(10_000);
      expect(d).toBeLessThan(15_000);
    }

    let state = createInitialQueueLiveState<PublicTokenStatusFound>({
      loading: true,
    });
    expect(state.connection).toBe('reconnecting');

    state = queueLiveReducer(state, {
      type: 'FETCH_SUCCESS',
      data: makeProjection({ session_version: 5 }),
      version: 5,
      updatedIso: '2026-11-28T10:00:00.000Z',
    });
    expect(state.lastAppliedVersion).toBe(5);
    expect(state.loading).toBe(false);

    // Out-of-order stale HTTP response (v4 < v5) is ignored cleanly
    const staleIgnored = queueLiveReducer(state, {
      type: 'FETCH_SUCCESS',
      data: makeProjection({ session_version: 4, serving_number: 1 }),
      version: 4,
    });
    expect(staleIgnored.lastAppliedVersion).toBe(5);
    expect(staleIgnored.data?.serving_number).toBe(2);

    // Initial SUBSCRIBED does NOT trigger drop-recovery refetch
    expect(shouldRefetchOnSubscriptionStatus(state, 'SUBSCRIBED')).toBe(false);
    state = queueLiveReducer(state, {
      type: 'REALTIME_STATUS',
      status: 'SUBSCRIBED',
    });
    expect(state.connection).toBe('live');
    expect(state.isSubscribed).toBe(true);
    expect(shouldPollWhenNotSubscribed(state, true, false)).toBe(false);
    expect(shouldPollWhenNotSubscribed(state, true, true)).toBe(true);

    // Drop marks wasDropped & starts reconnecting + enables polling
    state = queueLiveReducer(state, {
      type: 'REALTIME_STATUS',
      status: 'CHANNEL_ERROR',
    });
    expect(state.connection).toBe('reconnecting');
    expect(state.isSubscribed).toBe(false);
    expect(state.wasDropped).toBe(true);
    expect(shouldPollWhenNotSubscribed(state, true, false)).toBe(true);
    expect(shouldPollWhenNotSubscribed(state, false, false)).toBe(false);

    // SUBSCRIBED after drop signals immediate reconcile refetch
    expect(shouldRefetchOnSubscriptionStatus(state, 'SUBSCRIBED')).toBe(true);
    state = queueLiveReducer(state, {
      type: 'REALTIME_STATUS',
      status: 'SUBSCRIBED',
    });
    expect(state.connection).toBe('live');
    expect(state.wasDropped).toBe(false);

    // Offline preserves cached data, marks stale, disables polling
    state = queueLiveReducer(state, { type: 'NETWORK_CHANGE', online: false });
    expect(state.connection).toBe('offline');
    expect(state.isStale).toBe(true);
    expect(state.data?.token_number).toBe(5);
    expect(shouldPollWhenNotSubscribed(state, true, true)).toBe(false);
  });

  it('recovers from Realtime drops, visibilitychange, and supports polling-only mode when realtime is disabled', async () => {
    vi.useFakeTimers();
    const hub = createFakeRealtimeHub();
    let currentProj = makeProjection({ session_version: 1, serving_number: 1 });
    const fetcher = vi.fn(async () => currentProj);

    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    function Harness({ realtimeDisabled }: { realtimeDisabled: boolean }) {
      const live = useQueueLive<PublicTokenStatusFound>({
        resourceKey: CODE_32,
        fetcher,
        getVersion: (p) => p.session_version,
        getChannel: (p) => p.channel,
        getUpdatedIso: (p) => p.server_time,
        realtimeDisabled,
        loadSupabaseClient: hub.loadClient,
      });
      return React.createElement(
        'div',
        null,
        `${live.state.connection}:v${live.state.lastAppliedVersion}:s${live.state.data?.serving_number ?? 0}`,
      );
    }

    await act(async () => {
      root.render(React.createElement(Harness, { realtimeDisabled: false }));
    });
    expect(mountNode.textContent).toBe('live:v1:s1');
    expect(fetcher).toHaveBeenCalledTimes(1);

    const topic = `q:${currentProj.channel}`;
    // Duplicate & out-of-order signals ignored (no extra fetch)
    await act(async () => {
      hub.emitSignal(topic, { v: 1 });
      hub.emitSignal(topic, { v: 0 });
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Higher version triggers immediate refetch
    currentProj = makeProjection({ session_version: 2, serving_number: 2 });
    await act(async () => {
      hub.emitSignal(topic, { v: 2 });
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(mountNode.textContent).toBe('live:v2:s2');

    // Advance 30s while subscribed -> no polling refetches
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);

    // Drop -> reconnect -> SUBSCRIBED triggers immediate reconcile fetch
    currentProj = makeProjection({ session_version: 3, serving_number: 3 });
    await act(async () => {
      hub.emitStatus(topic, 'CHANNEL_ERROR');
    });
    expect(mountNode.textContent).toContain('reconnecting:');
    await act(async () => {
      hub.emitStatus(topic, 'SUBSCRIBED');
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(mountNode.textContent).toBe('live:v3:s3');

    // Tab visibilitychange -> visible triggers reconcile fetch
    currentProj = makeProjection({ session_version: 4, serving_number: 4 });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(mountNode.textContent).toBe('live:v4:s4');

    // Acceptance: works with realtime disabled (polling only)
    currentProj = makeProjection({ session_version: 5, serving_number: 5 });
    await act(async () => {
      root.render(React.createElement(Harness, { realtimeDisabled: true }));
    });
    expect(mountNode.textContent).toContain('polling:');
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(fetcher.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(mountNode.textContent).toBe('polling:v5:s5');

    await act(async () => {
      root.unmount();
    });
  });

  it('keeps Staff LiveQueueScreen (RLS fetch) and Patient PublicTokenScreen synchronized live and under polling-only fallback', async () => {
    const hub = createFakeRealtimeHub();
    const controller = createDevMockSessionController();
    controller.signIn('desk@karimclinic.bd');
    const { org } = await controller.apiClient.createOrg({
      name: 'Dr. Karim Chamber',
      timezone: 'Asia/Dhaka',
      defaultServiceMinutes: 7,
      nearTurnThreshold: 3,
    });
    const { session } = await controller.apiClient.openSession(org.id, {
      name: 'Morning Chamber',
      idempotencyKey: '00000000-0000-4000-8000-000000000010',
    });
    const t1 = await controller.apiClient.issueToken(session.id, {
      label: 'Patient 1',
      idempotencyKey: '00000000-0000-4000-8000-000000000011',
    });
    const t2 = await controller.apiClient.issueToken(session.id, {
      label: 'Patient 2',
      idempotencyKey: '00000000-0000-4000-8000-000000000012',
    });

    const staffAuth = makeStaffAuth(controller, 'desk@karimclinic.bd');
    const topic = `q:${session.public_channel}`;

    const staffRootEl = document.createElement('div');
    const patientRootEl = document.createElement('div');
    document.body.appendChild(staffRootEl);
    document.body.appendChild(patientRootEl);
    const staffRoot = createRoot(staffRootEl);
    const patientRoot = createRoot(patientRootEl);

    await act(async () => {
      staffRoot.render(
        React.createElement(LiveQueueScreen, {
          sessionId: session.id,
          auth: staffAuth,
          onNavigate: vi.fn(),
          realtimeDisabled: false,
          loadSupabaseClient: hub.loadClient,
        }),
      );
      patientRoot.render(
        React.createElement(PublicTokenScreen, {
          code: t2.token.public_code,
          onNavigate: vi.fn(),
          client: controller.apiClient,
          realtimeDisabled: false,
          loadSupabaseClient: hub.loadClient,
        }),
      );
    });

    expect(staffRootEl.textContent).toContain('Live');
    expect(patientRootEl.textContent).toContain('#2');
    expect(patientRootEl.textContent).toContain('1 person ahead');

    // Staff clicks NEXT -> calls #1, broadcast triggers Patient #2 update to "You're next!" (0 ahead)
    const nextBtn = Array.from(staffRootEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('NEXT'),
    )!;
    await act(async () => {
      nextBtn.click();
    });
    const latestAfter1 = await controller.apiClient.getSessionState(session.id);
    await act(async () => {
      hub.emitSignal(topic, { v: latestAfter1.session.version });
    });
    expect(patientRootEl.textContent).toContain("You're next!");

    // Staff clicks NEXT again -> Patient #2 sees "Your turn now"
    await act(async () => {
      nextBtn.click();
    });
    const latestAfter2 = await controller.apiClient.getSessionState(session.id);
    await act(async () => {
      hub.emitSignal(topic, { v: latestAfter2.session.version });
    });
    expect(patientRootEl.textContent).toContain(
      'Your turn now — please enter the chamber.',
    );

    // Also verify a patient mounted with realtimeDisabled=true shows Auto-refresh (polling)
    const pollingEl = document.createElement('div');
    document.body.appendChild(pollingEl);
    const pollingRoot = createRoot(pollingEl);
    await act(async () => {
      pollingRoot.render(
        React.createElement(PublicTokenScreen, {
          code: t2.token.public_code,
          onNavigate: vi.fn(),
          client: controller.apiClient,
          realtimeDisabled: true,
        }),
      );
    });
    expect(pollingEl.textContent).toContain('Auto-refresh');
    expect(pollingEl.textContent).toContain(
      'Your turn now — please enter the chamber.',
    );

    await act(async () => {
      staffRoot.unmount();
      patientRoot.unmount();
      pollingRoot.unmount();
    });
    staffRootEl.remove();
    patientRootEl.remove();
    pollingEl.remove();
  });

  it('measures signal -> UI latency across 50 runs and reports p50 / p95', async () => {
    const hub = createFakeRealtimeHub();
    let version = 1;
    let serving = 1;

    const benchClient = {
      getPublicTokenStatus: async () =>
        makeProjection({
          session_version: version,
          serving_number: serving,
          token_number: 100,
          people_ahead: Math.max(0, 99 - serving),
        }),
    };

    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: CODE_32,
          onNavigate: vi.fn(),
          client: benchClient,
          loadSupabaseClient: hub.loadClient,
        }),
      );
    });

    const topic = `q:${makeProjection().channel}`;
    const latenciesMs: number[] = [];

    for (let run = 1; run <= 50; run += 1) {
      version = run + 1;
      serving = run + 1;
      const start = performance.now();
      await act(async () => {
        hub.emitSignal(topic, { v: version });
      });
      const elapsed = performance.now() - start;
      expect(mountNode.textContent).toContain(`v${version}`);
      expect(mountNode.textContent).toContain(`#${serving}`);
      latenciesMs.push(elapsed);
    }

    const sorted = [...latenciesMs].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)]!;
    const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
    const max = sorted[sorted.length - 1]!;

    console.info(
      JSON.stringify({
        benchmark: 'signal-to-ui-latency',
        runs: sorted.length,
        p50Ms: Number(p50.toFixed(3)),
        p95Ms: Number(p95.toFixed(3)),
        maxMs: Number(max.toFixed(3)),
      }),
    );

    expect(sorted).toHaveLength(50);
    expect(p95).toBeLessThan(process.env.CI ? 500 : 150);

    await act(async () => {
      root.unmount();
    });
  });
});
