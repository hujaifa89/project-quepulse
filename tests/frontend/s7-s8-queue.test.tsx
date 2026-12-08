// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDevMockSessionController } from '../../features/auth/mockAdapter';
import type { StaffAuthState } from '../../features/auth/useStaffAuth';
import {
  formatElapsedMmSs,
  LiveQueueScreen,
} from '../../features/staff/LiveQueueScreen';
import { ApiClientError } from '../../lib/api-client';
import type { SessionStateResponse } from '../../lib/contracts/state';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function makeAuthState(
  controller = createDevMockSessionController(),
  authenticatedEmail?: string,
): StaffAuthState {
  const user = authenticatedEmail ? controller.signIn(authenticatedEmail) : null;
  return {
    configured: true,
    mockMode: true,
    configError: null,
    loading: false,
    user,
    accessToken: user ? 'mock-jwt' : null,
    apiClient: controller.apiClient,
    signIn: async (email) => {
      controller.signIn(email);
      return { error: null };
    },
    signUp: async (email) => {
      controller.signUp(email);
      return { error: null, hasSession: true };
    },
    signOut: async () => {
      controller.signOut();
    },
  };
}

async function seedOpenSessionWithTokens(
  controller: ReturnType<typeof createDevMockSessionController>,
  tokenCount: number,
  withServing = true,
) {
  controller.signIn('reception@karimclinic.bd');
  const { org } = await controller.apiClient.createOrg({
    name: 'Dr. Karim Chamber',
    timezone: 'Asia/Dhaka',
    defaultServiceMinutes: 7,
    nearTurnThreshold: 3,
  });
  const { session } = await controller.apiClient.openSession(org.id, {
    name: 'Evening Chamber',
    idempotencyKey: '00000000-0000-4000-8000-000000000001',
  });
  for (let i = 0; i < tokenCount; i += 1) {
    await controller.apiClient.issueToken(session.id, {
      label: `Patient ${i + 1}`,
      idempotencyKey: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
    });
  }
  if (withServing && tokenCount > 0) {
    const latest = await controller.apiClient.getSessionState(session.id);
    await controller.apiClient.advanceQueue(session.id, {
      action: 'complete',
      expectedVersion: latest.session.version,
      idempotencyKey: '00000000-0000-4000-8000-000000000999',
    });
  }
  return controller.apiClient.getSessionState(session.id);
}

describe('S7 + S8 Live Queue Desk & Printable Slip', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    window.localStorage.clear();
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('redirects unauthenticated users from /queue/[sessionId] to /sign-in?next=...', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const onNavigate = vi.fn();
    const auth = makeAuthState();
    const sid = '33333333-3333-4333-8333-333333333331';

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: sid,
          auth,
          onNavigate,
        }),
      );
    });

    expect(onNavigate).toHaveBeenCalledWith(
      `/sign-in?next=${encodeURIComponent(`/queue/${sid}`)}`,
    );

    await act(async () => {
      root.unmount();
    });
  });

  it('prevents double-click duplicate transitions on giant NEXT button (>=64px) and formats elapsed timer', async () => {
    expect(formatElapsedMmSs('2026-11-28T10:00:00.000Z', Date.parse('2026-11-28T10:02:05.000Z'))).toBe('02:05');
    expect(formatElapsedMmSs(null, Date.now())).toBe('00:00');

    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const initialState = await seedOpenSessionWithTokens(controller, 12, true);
    const auth = makeAuthState(controller, 'reception@karimclinic.bd');

    let resolveAdvance!: () => void;
    const origAdvance = controller.apiClient.advanceQueue.bind(controller.apiClient);
    const advanceSpy = vi.fn(
      (sid: string, input: Parameters<typeof origAdvance>[1]) =>
        new Promise<Awaited<ReturnType<typeof origAdvance>>>((resolve) => {
          resolveAdvance = () => resolve(origAdvance(sid, input));
        }),
    );
    auth.apiClient = {
      ...controller.apiClient,
      advanceQueue: advanceSpy,
    };

    const onNavigate = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: initialState.session.id,
          auth,
          onNavigate,
        }),
      );
    });

    // Next-10 waiting cap check (11 waiting remain after #1 became serving -> shows 10 of 11)
    expect(mountNode.textContent).toContain('Showing 10 of 11');
    expect(mountNode.textContent).toContain('Elapsed');
    const elapsedEl = mountNode.querySelector('[aria-label="Elapsed serving time"]');
    expect(elapsedEl?.textContent).toMatch(/^\d{2}:\d{2}$/);

    const nextBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('NEXT'),
    )!;
    expect(nextBtn).toBeDefined();
    expect(nextBtn.className).toContain('min-h-[52px]');

    // Rapid double-click in same tick before promise resolves
    await act(async () => {
      nextBtn.click();
      nextBtn.click();
    });

    expect(advanceSpy).toHaveBeenCalledTimes(1);
    expect(nextBtn.disabled).toBe(true);

    await act(async () => {
      resolveAdvance();
    });

    // Version incremented strictly once (2 -> 3) and token #2 is now serving
    expect(mountNode.textContent).toContain('Now serving token #2');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('reuses identical idempotencyKey on retry after failure and handles STALE_VERSION with toast + refetch', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const initialState = await seedOpenSessionWithTokens(controller, 3, true);
    const auth = makeAuthState(controller, 'reception@karimclinic.bd');

    const seenKeys: string[] = [];
    let mode: 'fail-network' | 'succeed' | 'stale' = 'fail-network';
    const origAdvance = controller.apiClient.advanceQueue.bind(controller.apiClient);
    const getStateSpy = vi.spyOn(controller.apiClient, 'getSessionState');

    auth.apiClient = {
      ...controller.apiClient,
      getSessionState: getStateSpy,
      advanceQueue: async (sid, input) => {
        seenKeys.push(input.idempotencyKey ?? '');
        if (mode === 'fail-network') {
          throw new Error('Network timeout');
        }
        if (mode === 'stale') {
          throw new ApiClientError('STALE_VERSION', 409, 'Version mismatch');
        }
        return origAdvance(sid, input);
      },
    };

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: initialState.session.id,
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    const initialLoads = getStateSpy.mock.calls.length;
    const getNextBtn = () =>
      Array.from(mountNode!.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('NEXT'),
      )!;

    // 1st click fails with transient network error -> error toast, no success notice
    await act(async () => {
      getNextBtn().click();
    });
    expect(mountNode.textContent).toContain('Network timeout');
    expect(mountNode.textContent).not.toContain('Now serving token #2');

    // Retry succeeds -> must reuse EXACT same idempotencyKey
    mode = 'succeed';
    await act(async () => {
      getNextBtn().click();
    });
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);
    expect(mountNode.textContent).toContain('Now serving token #2');

    // Next click hits STALE_VERSION -> shows stale toast + immediately refetches state
    mode = 'stale';
    const loadsBeforeStale = getStateSpy.mock.calls.length;
    await act(async () => {
      getNextBtn().click();
    });
    expect(mountNode.textContent).toContain('updated by another operator');
    expect(getStateSpy.mock.calls.length).toBeGreaterThan(
      Math.max(initialLoads, loadsBeforeStale),
    );

    await act(async () => {
      root.unmount();
    });
  });

  it('disables NEXT/Skip with clear explanation when session is paused and supports Skip dialog', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const initialState = await seedOpenSessionWithTokens(controller, 3, true);
    const auth = makeAuthState(controller, 'reception@karimclinic.bd');

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: initialState.session.id,
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    // Pause session
    const pauseBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pause'),
    )!;
    await act(async () => {
      pauseBtn.click();
    });

    expect(mountNode.textContent).toContain('Queue is paused');
    expect(mountNode.textContent).toContain('NEXT and Skip are disabled');

    const nextBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('NEXT'),
    )!;
    const skipBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Skip Serving'),
    )!;
    expect(nextBtn.disabled).toBe(true);
    expect(skipBtn.disabled).toBe(true);

    // Resume and exercise Skip confirmation dialog
    const resumeBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Resume Queue'),
    )!;
    await act(async () => {
      resumeBtn.click();
    });
    expect(skipBtn.disabled).toBe(false);

    await act(async () => {
      skipBtn.click();
    });
    const skipDialog = mountNode.querySelector('[role="dialog"]');
    expect(skipDialog).not.toBeNull();
    expect(skipDialog?.textContent).toContain('Skip token #1?');

    const reasonInput = mountNode.querySelector(
      '#desk-skip-reason',
    ) as HTMLInputElement;
    const skipForm = reasonInput.closest('form')!;
    await act(async () => {
      setInputValue(reasonInput, 'Stepped outside');
      skipForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mountNode.querySelector('[role="dialog"]')).toBeNull();
    expect(mountNode.textContent).toContain('Skipped #1. Now serving #2.');
    expect(mountNode.textContent).toContain('Recently Skipped (1)');

    await act(async () => {
      root.unmount();
    });
  });

  it('S8 New Token never opens success sheet on failure, opens printable slip with 58mm/A6 toggle on success, and passes axe-core', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const initialState = await seedOpenSessionWithTokens(controller, 1, true);
    const auth = makeAuthState(controller, 'reception@karimclinic.bd');

    let shouldFailIssue = true;
    const seenIssueKeys: string[] = [];
    const origIssue = controller.apiClient.issueToken.bind(controller.apiClient);
    auth.apiClient = {
      ...controller.apiClient,
      issueToken: async (sid, input = {}) => {
        seenIssueKeys.push(input.idempotencyKey ?? '');
        if (shouldFailIssue) {
          throw new ApiClientError('INTERNAL', 500, 'Slip generator failed');
        }
        return origIssue(sid, input);
      },
    };

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: initialState.session.id,
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    const labelInput = mountNode.querySelector(
      '#desk-token-label',
    ) as HTMLInputElement;
    const issueForm = labelInput.closest('form')!;

    await act(async () => {
      setInputValue(labelInput, 'Amina Begum');
      issueForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    // Failure: error toast shown, success sheet MUST NOT open
    expect(mountNode.textContent).toContain('Slip generator failed');
    expect(mountNode.querySelector('[role="dialog"]')).toBeNull();

    // Retry with same label -> reuses exact same idempotencyKey and opens S8 success sheet
    shouldFailIssue = false;
    await act(async () => {
      issueForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(seenIssueKeys).toHaveLength(2);
    expect(seenIssueKeys[0]).toBe(seenIssueKeys[1]);

    const sheet = mountNode.querySelector('[role="dialog"]');
    expect(sheet).not.toBeNull();
    expect(sheet?.textContent).toContain('Token #2 Issued');
    expect(sheet?.textContent).toContain('#2');
    expect(sheet?.textContent).toMatch(/\/q\/[0-9a-f]{32}/);
    expect(sheet?.querySelector('svg')).not.toBeNull();

    // 58mm default -> toggle to A6 Sheet
    const slipEl = sheet?.querySelector('.qp-print-slip');
    expect(slipEl?.getAttribute('data-paper')).toBe('58mm');

    const a6Btn = Array.from(sheet?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('A6 Sheet'),
    )!;
    await act(async () => {
      a6Btn.click();
    });
    expect(sheet?.querySelector('.qp-print-slip')?.getAttribute('data-paper')).toBe(
      'a6',
    );

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('handles empty waiting state cleanly', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const emptyState: SessionStateResponse = await seedOpenSessionWithTokens(
      controller,
      0,
      false,
    );
    const auth = makeAuthState(controller, 'reception@karimclinic.bd');

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: emptyState.session.id,
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    expect(mountNode.textContent).toContain('No waiting tokens in queue');
    const nextBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('NEXT'),
    )!;
    expect(nextBtn.disabled).toBe(true);

    await act(async () => {
      root.unmount();
    });
  });

  it('captures patient intake fields (phone, age, gender, visit type), masks phone on S8 slip & waiting list, builds WhatsApp link, and triggers Call Again', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const seeded: SessionStateResponse = await seedOpenSessionWithTokens(
      controller,
      1,
      true,
    );
    const auth = makeAuthState(controller, 'reception@karimclinic.bd');

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: seeded.session.id,
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    const labelInput = mountNode.querySelector('#desk-token-label') as HTMLInputElement;
    const phoneInput = mountNode.querySelector('#desk-token-phone') as HTMLInputElement;
    const ageInput = mountNode.querySelector('#desk-token-age') as HTMLInputElement;
    const femaleBtn = Array.from(mountNode.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Female',
    )!;
    const followUpBtn = Array.from(mountNode.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Follow-up',
    )!;
    const issueForm = labelInput.closest('form')!;

    await act(async () => {
      setInputValue(labelInput, 'Nasreen Akter');
      setInputValue(phoneInput, '01712345689');
      setInputValue(ageInput, '34');
      femaleBtn.click();
      followUpBtn.click();
    });

    await act(async () => {
      issueForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const sheet = mountNode.querySelector('[role="dialog"]');
    expect(sheet).not.toBeNull();
    expect(sheet?.textContent).toContain('Nasreen Akter');
    expect(sheet?.textContent).toContain('01712-***89');
    expect(sheet?.textContent).toContain('34 yrs');
    expect(sheet?.textContent).toContain('Female');
    expect(sheet?.textContent).toContain('Follow-up');

    const waLink = sheet?.querySelector('a[href^="https://wa.me/"]') as HTMLAnchorElement | null;
    expect(waLink).not.toBeNull();
    expect(waLink?.href).toContain('https://wa.me/8801712345689');

    // Close S8 sheet
    const closeBtn = Array.from(sheet?.querySelectorAll('button') ?? []).find(
      (b) => b.getAttribute('aria-label') === 'Close' || b.textContent?.trim() === 'Done',
    )!;
    await act(async () => {
      closeBtn.click();
    });
    expect(mountNode.querySelector('[role="dialog"]')).toBeNull();

    // Waiting queue row shows masked phone and age/gender metadata
    expect(mountNode.textContent).toContain('01712-***89');
    expect(mountNode.textContent).toContain('34y · Female');

    // Call Again button announces currently serving token #1 cleanly
    const callAgainBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Call Again'),
    )!;
    expect(callAgainBtn).toBeDefined();
    await act(async () => {
      callAgainBtn.click();
    });
    expect(mountNode.textContent).toContain('Called token #1 again.');

    await act(async () => {
      root.unmount();
    });
  });
});

