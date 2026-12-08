// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDevMockSessionController } from '../../features/auth/mockAdapter';
import type { StaffAuthState } from '../../features/auth/useStaffAuth';
import { matchRoute } from '../../features/navigation/router';
import { SystemStatesScreen } from '../../features/staff/SystemStatesScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function makeAuthState(authenticatedEmail?: string): StaffAuthState {
  const controller = createDevMockSessionController();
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

describe('S11 SystemStatesScreen: Operational Edge States, Filters & Accessibility', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    window.localStorage.clear();
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('matches /system-states route, enforces staff auth, filters 4 edge states, and passes axe-core WCAG 2A/2AA', async () => {
    expect(matchRoute('/system-states')).toEqual({
      kind: 'staff_system_states',
    });
    expect(matchRoute('/states')).toEqual({
      kind: 'staff_system_states',
    });

    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    // Anonymous redirect
    const unauthNav = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(SystemStatesScreen, {
          auth: makeAuthState(),
          onNavigate: unauthNav,
        }),
      );
    });
    expect(unauthNav).toHaveBeenCalledWith('/sign-in?next=%2Fsystem-states');

    // Authenticated render
    await act(async () => {
      root.render(
        React.createElement(SystemStatesScreen, {
          auth: makeAuthState('reception@karimclinic.bd'),
          onNavigate: vi.fn(),
        }),
      );
    });

    expect(mountNode.textContent).toContain(
      'System Edge States & Fallback Behavior',
    );
    expect(mountNode.textContent).toContain('SYS_OFFLINE_CACHE');
    expect(mountNode.textContent).toContain('DOC_SESSION_PAUSED');
    expect(mountNode.textContent).toContain('HARDWARE_&_NET_ERRORS');
    expect(mountNode.textContent).toContain('ZERO_CLS_SKELETONS');

    // Interactive filter pill isolates Paused state
    const pausedFilterBtn = Array.from(
      mountNode.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('2. Paused / Doctor Break'))!;
    await act(async () => {
      pausedFilterBtn.click();
    });
    expect(mountNode.textContent).toContain('DOC_SESSION_PAUSED');
    expect(mountNode.textContent).not.toContain('SYS_OFFLINE_CACHE');

    // Reset back to All States
    const allBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('All States'),
    )!;
    await act(async () => {
      allBtn.click();
    });
    expect(mountNode.textContent).toContain('SYS_OFFLINE_CACHE');

    // WCAG 2A/2AA accessibility audit
    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });
});
