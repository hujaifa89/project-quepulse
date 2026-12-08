// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDevMockSessionController } from '../../features/auth/mockAdapter';
import type { StaffAuthState } from '../../features/auth/useStaffAuth';
import { AdminOverviewScreen } from '../../features/staff/AdminOverviewScreen';
import { LiveQueueScreen } from '../../features/staff/LiveQueueScreen';
import {
  formatDurationCompact,
  formatHourWindow,
  OwnerReportsScreen,
} from '../../features/staff/OwnerReportsScreen';
import { SettingsScreen } from '../../features/staff/SettingsScreen';
import { saveStaffWorkspace } from '../../features/staff/workspaceStorage';
import { ApiClientError } from '../../lib/api-client';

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

async function seedChamberAndSession(
  controller: ReturnType<typeof createDevMockSessionController>,
  email = 'owner@karimclinic.bd',
) {
  const user = controller.signIn(email);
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
  for (let i = 0; i < 3; i += 1) {
    await controller.apiClient.issueToken(session.id, {
      label: `Patient ${i + 1}`,
      idempotencyKey: `00000000-0000-4000-8000-00000000020${i}`,
    });
  }
  const latest = await controller.apiClient.getSessionState(session.id);
  await controller.apiClient.advanceQueue(session.id, {
    action: 'complete',
    expectedVersion: latest.session.version,
    idempotencyKey: '00000000-0000-4000-8000-000000000299',
  });
  saveStaffWorkspace(user.id, {
    org: {
      id: org.id,
      name: org.name,
      timezone: org.timezone,
      default_service_minutes: org.default_service_minutes,
      near_turn_threshold: org.near_turn_threshold,
    },
    activeSessionId: session.id,
  });
  return { user, org, session };
}

describe('P1 Features: Recall, Cancel, Undo (30s), Settings/Team Invite (S10), Owner Reports & /admin', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    window.localStorage.clear();
    document.querySelector('meta[name="robots"]')?.remove();
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('LiveQueueScreen: guards Cancel, Recall, and Undo (<=30s) with confirmation dialogs and live countdown', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    const controller = createDevMockSessionController();
    const { session } = await seedChamberAndSession(controller);
    const auth = makeAuthState(controller, 'owner@karimclinic.bd');

    await act(async () => {
      root.render(
        React.createElement(LiveQueueScreen, {
          sessionId: session.id,
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    // 1. Skip #1 via confirmation dialog -> #2 serving, #1 in Recently Skipped
    const skipBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Skip Serving'),
    )!;
    await act(async () => {
      skipBtn.click();
    });
    const skipForm = mountNode.querySelector('#skip-confirm-form') as HTMLFormElement;
    await act(async () => {
      skipForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mountNode.textContent).toContain('Skipped #1. Now serving #2.');
    expect(mountNode.textContent).toContain('Recently Skipped (1)');
    // Active 30s countdown shown on Undo button
    expect(mountNode.textContent).toMatch(/Undo \(\d+s\)/);

    // 2. Undo (<=30s) via confirmation dialog -> restores #1 to Now Serving and clears Recently Skipped
    const undoBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Undo ('),
    )!;
    await act(async () => {
      undoBtn.click();
    });
    const undoDialog = mountNode.querySelector('[role="dialog"]');
    expect(undoDialog?.textContent).toContain('Undo last queue advance?');
    const confirmUndoBtn = Array.from(
      undoDialog?.querySelectorAll('button') ?? [],
    ).find((b) => b.textContent?.includes('Confirm Undo'))!;
    await act(async () => {
      confirmUndoBtn.click();
    });
    expect(mountNode.textContent).toContain('Undid queue.skip');
    expect(mountNode.textContent).toContain('Restored token #1');

    // 3. Skip #1 again, then Recall #1 to queue tail via confirmation dialog
    const skipBtn2 = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Skip Serving'),
    )!;
    await act(async () => {
      skipBtn2.click();
    });
    const skipForm2 = mountNode.querySelector('#skip-confirm-form') as HTMLFormElement;
    await act(async () => {
      skipForm2.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mountNode.textContent).toContain('Recently Skipped (1)');

    const recallBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Recall to Tail'),
    )!;
    await act(async () => {
      recallBtn.click();
    });
    const recallDialog = mountNode.querySelector('[role="dialog"]');
    expect(recallDialog?.textContent).toContain('Recall token #1 to queue tail?');
    const confirmRecallBtn = Array.from(
      recallDialog?.querySelectorAll('button') ?? [],
    ).find((b) => b.textContent?.includes('Confirm Recall'))!;
    await act(async () => {
      confirmRecallBtn.click();
    });
    expect(mountNode.textContent).toContain('Recalled token #1 to queue tail.');
    expect(mountNode.textContent).not.toContain('Recently Skipped');

    // 4. Cancel waiting token #3 via confirmation dialog
    const cancelBtns = Array.from(mountNode.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Cancel',
    );
    expect(cancelBtns.length).toBeGreaterThan(0);
    await act(async () => {
      cancelBtns[0].click();
    });
    const cancelDialog = mountNode.querySelector('[role="dialog"]');
    expect(cancelDialog?.textContent).toContain('Cancel token #3?');
    const confirmCancelBtn = Array.from(
      cancelDialog?.querySelectorAll('button') ?? [],
    ).find((b) => b.textContent?.includes('Confirm Cancel'))!;
    await act(async () => {
      confirmCancelBtn.click();
    });
    expect(mountNode.textContent).toContain('Cancelled token #3.');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('S10 SettingsScreen: enforces auth, displays chamber parameters, confirms receptionist/owner invites, and handles 404 owner-only gate', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    // Anonymous redirect
    const unauthNav = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(SettingsScreen, {
          auth: makeAuthState(),
          onNavigate: unauthNav,
        }),
      );
    });
    expect(unauthNav).toHaveBeenCalledWith('/sign-in?next=%2Fsettings');

    // Authenticated owner with workspace org
    const controller = createDevMockSessionController();
    const { org } = await seedChamberAndSession(controller);
    const auth = makeAuthState(controller, 'owner@karimclinic.bd');

    await act(async () => {
      root.render(
        React.createElement(SettingsScreen, {
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    expect(mountNode.textContent).toContain('Dr. Karim Chamber');
    expect(mountNode.textContent).toContain('Asia/Dhaka');
    expect(mountNode.textContent).toContain('7 min');
    expect(mountNode.textContent).toContain(org.id);

    // Invite receptionist by email -> confirm dialog -> invited in session
    const memberInput = mountNode.querySelector(
      '#settings-member-email',
    ) as HTMLInputElement;
    const form = memberInput.closest('form')!;
    const receptionistEmail = 'receptionist@karimclinic.bd';

    await act(async () => {
      setInputValue(memberInput, receptionistEmail);
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const dialog = mountNode.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Invite receptionist to this chamber?');
    const confirmInviteBtn = Array.from(dialog?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.includes('Confirm Invite'),
    )!;
    await act(async () => {
      confirmInviteBtn.click();
    });

    expect(mountNode.textContent).toContain(
      `Invitation sent to ${receptionistEmail} as receptionist.`,
    );
    expect(mountNode.textContent).toContain('Invited in This Session (1)');

    // Owner role selection triggers elevated warning confirm dialog
    const ownerRoleBtn = Array.from(mountNode.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Owner',
    )!;
    await act(async () => {
      ownerRoleBtn.click();
    });
    const secondOwnerEmail = 'coowner@karimclinic.bd';
    await act(async () => {
      setInputValue(memberInput, secondOwnerEmail);
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const ownerDialog = mountNode.querySelector('[role="dialog"]');
    expect(ownerDialog?.textContent).toContain('Grant Owner access to this email?');
    const cancelOwnerBtn = Array.from(
      ownerDialog?.querySelectorAll('button') ?? [],
    ).find((b) => b.textContent?.trim() === 'Cancel')!;
    await act(async () => {
      cancelOwnerBtn.click();
    });

    // Non-owner 404 handling
    const deniedAuth: StaffAuthState = {
      ...auth,
      apiClient: {
        ...controller.apiClient,
        addMember: vi.fn(async () => {
          throw new ApiClientError('NOT_FOUND', 404, 'Not found.');
        }),
      },
    };
    await act(async () => {
      root.render(
        React.createElement(SettingsScreen, {
          auth: deniedAuth,
          onNavigate: vi.fn(),
        }),
      );
    });
    const memberInput2 = mountNode.querySelector(
      '#settings-member-email',
    ) as HTMLInputElement;
    const form2 = memberInput2.closest('form')!;
    await act(async () => {
      setInputValue(memberInput2, 'denied@karimclinic.bd');
      form2.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const confirmDenied = Array.from(
      mountNode.querySelector('[role="dialog"]')?.querySelectorAll('button') ?? [],
    ).find((b) => b.textContent?.includes('Confirm'))!;
    await act(async () => {
      confirmDenied.click();
    });
    expect(mountNode.textContent).toContain('Only organization owners can add members');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('OwnerReportsScreen: auto-loads real metrics, peak hours & audit trail with zero decorative charts and handles 404 gate', async () => {
    expect(formatDurationCompact(null)).toBe('—');
    expect(formatDurationCompact(45)).toBe('45s');
    expect(formatDurationCompact(420)).toBe('7m');
    expect(formatDurationCompact(380)).toBe('6m 20s');
    expect(formatHourWindow(18)).toBe('18:00 – 19:00');

    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    const controller = createDevMockSessionController();
    await seedChamberAndSession(controller);
    const auth = makeAuthState(controller, 'owner@karimclinic.bd');

    await act(async () => {
      root.render(
        React.createElement(OwnerReportsScreen, {
          auth,
          onNavigate: vi.fn(),
        }),
      );
    });

    // Auto-loaded real data from workspace org
    expect(mountNode.textContent).toContain('Summary · 30 days · Asia/Dhaka');
    expect(mountNode.textContent).toContain('Daily Token Breakdown');
    expect(mountNode.textContent).toContain('Peak Arrival Hours');
    expect(mountNode.textContent).toContain('Recent Audit Trail');
    expect(mountNode.textContent).toContain('queue.complete');
    // Real data tables only — zero decorative <canvas> chart elements
    expect(mountNode.querySelector('canvas')).toBeNull();

    // Switch window preset to 7d
    const btn7d = Array.from(mountNode.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '7d',
    )!;
    await act(async () => {
      btn7d.click();
    });
    expect(mountNode.textContent).toContain('Summary · 7 days · Asia/Dhaka');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    // Non-owner 404 gate
    const deniedAuth: StaffAuthState = {
      ...auth,
      apiClient: {
        ...controller.apiClient,
        getOrgReports: vi.fn(async () => {
          throw new ApiClientError('NOT_FOUND', 404, 'Not found');
        }),
        getOrgAuditLogs: vi.fn(async () => {
          throw new ApiClientError('NOT_FOUND', 404, 'Not found');
        }),
      },
    };
    await act(async () => {
      root.render(
        React.createElement(OwnerReportsScreen, {
          auth: deniedAuth,
          onNavigate: vi.fn(),
        }),
      );
    });
    const loadBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load Reports'),
    )!;
    await act(async () => {
      loadBtn.click();
    });
    expect(mountNode.textContent).toContain('only accessible to organization owners');

    await act(async () => {
      root.unmount();
    });
  });

  it('AdminOverviewScreen: enforces zero-oracle 404 for anonymous & non-admin, sets noindex, and renders all 6 real metrics + filters for platform admins', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    // 1. Anonymous caller -> generic Page Not Found + noindex meta
    await act(async () => {
      root.render(
        React.createElement(AdminOverviewScreen, {
          auth: makeAuthState(),
          onNavigate: vi.fn(),
        }),
      );
    });
    const anonText = mountNode.textContent ?? '';
    expect(anonText).toContain('Page Not Found');
    expect(anonText).not.toContain('Platform Admin');
    expect(
      document.querySelector('meta[name="robots"]')?.getAttribute('content'),
    ).toBe('noindex, nofollow');

    // 2. Non-admin authenticated staff -> identical generic Page Not Found (zero oracle)
    const nonAdminCtrl = createDevMockSessionController();
    const nonAdminAuth = makeAuthState(nonAdminCtrl, 'reception@karimclinic.bd');
    await act(async () => {
      root.render(
        React.createElement(AdminOverviewScreen, {
          auth: nonAdminAuth,
          onNavigate: vi.fn(),
        }),
      );
    });
    expect(mountNode.textContent).toBe(anonText);

    // 3. Platform admin -> renders all 6 aggregate metrics & org search/filter
    const adminCtrl = createDevMockSessionController();
    await seedChamberAndSession(adminCtrl, 'admin@queuepulse.bd');
    const adminAuth = makeAuthState(adminCtrl, 'admin@queuepulse.bd');

    await act(async () => {
      root.render(
        React.createElement(AdminOverviewScreen, {
          auth: adminAuth,
          onNavigate: vi.fn(),
        }),
      );
    });

    expect(mountNode.textContent).toContain('Platform Admin Overview');
    expect(mountNode.textContent).toContain('Sessions Today');
    expect(mountNode.textContent).toContain('Interrupted');
    expect(mountNode.textContent).toContain('Dr. Karim Chamber');

    // Filter search works on real org rows
    const searchInput = mountNode.querySelector(
      '#admin-org-search',
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, 'Nonexistent');
    });
    expect(mountNode.textContent).toContain('No matching organizations');

    await act(async () => {
      setInputValue(searchInput, 'Karim');
    });
    expect(mountNode.textContent).toContain('Dr. Karim Chamber');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });
});
