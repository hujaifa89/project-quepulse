// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HomePage from '../../app/page';
import { createDevMockSessionController } from '../../features/auth/mockAdapter';
import type { StaffAuthState } from '../../features/auth/useStaffAuth';
import { StaffAppShellProps } from '../../features/navigation/StaffAppShell';
import StaffAppShell from '../../features/navigation/StaffAppShell';
import { OnboardingScreen } from '../../features/staff/OnboardingScreen';
import { StaffAuthScreen } from '../../features/staff/StaffAuthScreen';
import { StaffDashboardScreen } from '../../features/staff/StaffDashboardScreen';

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
    mockMode: false,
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

describe('S1–S6 Screens: Auth Protection, Zod Forms, API Integration & Accessibility', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    window.localStorage.clear();
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('S1 Landing validates slip code with PublicCodeParamSchema, navigates cleanly, and passes axe-core', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const onNavigate = vi.fn();

    await act(async () => {
      root.render(React.createElement(HomePage, { onNavigate }));
    });

    // No fake statistics, testimonials, or prices on landing page
    const text = mountNode.textContent ?? '';
    expect(text).not.toMatch(/\$\d|৳\d|testimonial|pricing/i);

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    const input = mountNode.querySelector('#home-token-code') as HTMLInputElement;
    const form = input.closest('form')!;

    await act(async () => {
      setInputValue(input, 'bad-code');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mountNode.textContent).toContain('32-character');
    expect(onNavigate).not.toHaveBeenCalled();

    const validCode = 'aaaa0000000000000000000000000001';
    await act(async () => {
      setInputValue(input, validCode);
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onNavigate).toHaveBeenCalledWith(`/q/${validCode}`);

    await act(async () => {
      root.unmount();
    });
  });

  it('S3 Registration validates fullName, email, password, terms agreement, and passes axe-core in both states', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const onNavigate = vi.fn();
    const auth = makeAuthState();

    await act(async () => {
      root.render(
        React.createElement(StaffAuthScreen, {
          mode: 'signup',
          auth,
          onNavigate,
        }),
      );
    });

    expect(mountNode.textContent).toContain('Start Your Chamber Pilot');
    expect(mountNode.textContent).toContain('DGHS Privacy Ready');

    const cleanAudit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(cleanAudit.violations).toEqual([]);

    const nameInput = mountNode.querySelector('#staff-full-name') as HTMLInputElement;
    const emailInput = mountNode.querySelector('#staff-email') as HTMLInputElement;
    const passInput = mountNode.querySelector('#staff-password') as HTMLInputElement;
    const termsInput = mountNode.querySelector('#staff-terms') as HTMLInputElement;
    const form = emailInput.closest('form')!;

    // Trigger full validation view (empty name, invalid email, weak password, unchecked terms)
    await act(async () => {
      setInputValue(nameInput, '');
      setInputValue(emailInput, '01712');
      setInputValue(passInput, '123');
      termsInput.click();
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mountNode.textContent).toContain(
      'Please enter your professional name as registered.',
    );
    expect(mountNode.textContent).toContain('Weak (25%)');
    expect(form.textContent).not.toMatch(/[\u0980-\u09FF]/);
    expect(mountNode.textContent).toContain(
      'You must agree to the healthcare data protection terms to activate live serials.',
    );
    expect(onNavigate).not.toHaveBeenCalled();

    const errorAudit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(errorAudit.violations).toEqual([]);

    // Fill valid values and re-accept terms -> redirects to /onboarding
    await act(async () => {
      setInputValue(nameInput, 'Dr. Mahmudul Hasan');
      setInputValue(emailInput, 'doctor@chamber.bd');
      setInputValue(passInput, 'DhkMed2024!');
      termsInput.click();
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onNavigate).toHaveBeenCalledWith('/onboarding');

    await act(async () => {
      root.unmount();
    });
  });

  it('S2 Sign-In renders normal state, displays validation error banner on failed auth, and passes axe-core', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const onNavigate = vi.fn();
    const auth: StaffAuthState = {
      ...makeAuthState(),
      signIn: async () => ({
        error:
          'Please check your password or contact your chamber administrator.',
      }),
    };

    await act(async () => {
      root.render(
        React.createElement(StaffAuthScreen, {
          mode: 'signin',
          auth,
          onNavigate,
        }),
      );
    });

    expect(mountNode.textContent).toContain('Welcome back');
    expect(mountNode.textContent).toContain('Sign In to Chamber');

    const normalAudit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(normalAudit.violations).toEqual([]);

    const emailInput = mountNode.querySelector('#staff-email') as HTMLInputElement;
    const passInput = mountNode.querySelector('#staff-password') as HTMLInputElement;
    const form = emailInput.closest('form')!;

    await act(async () => {
      setInputValue(emailInput, 'receptionist@karimchamber.com.bd');
      setInputValue(passInput, 'wrongpass123');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mountNode.textContent).toContain('Invalid credentials');
    expect(mountNode.textContent).toContain(
      'Authentication failed for this chamber credentials.',
    );
    expect(onNavigate).not.toHaveBeenCalled();

    const errorAudit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(errorAudit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('Protected routes (/onboarding and /dashboard) redirect anonymous users to /sign-in?next=...', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const auth = makeAuthState();

    const onNavOnboarding = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(OnboardingScreen, { auth, onNavigate: onNavOnboarding }),
      );
    });
    expect(onNavOnboarding).toHaveBeenCalledWith('/sign-in?next=%2Fonboarding');

    const onNavDashboard = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(StaffDashboardScreen, {
          auth,
          onNavigate: onNavDashboard,
        }),
      );
    });
    expect(onNavDashboard).toHaveBeenCalledWith('/sign-in?next=%2Fdashboard');

    await act(async () => {
      root.unmount();
    });
  });

  it('S4 -> S5 -> S6 end-to-end UI state: onboarding creates org, dashboard shows empty state, StartQueueDialog opens real session', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const controller = createDevMockSessionController();
    const auth = makeAuthState(controller, 'owner@karimclinic.bd');
    const onNavOnboarding = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(OnboardingScreen, { auth, onNavigate: onNavOnboarding }),
      );
    });

    expect(mountNode.textContent).toContain('Configure Your Chamber');
    expect(mountNode.textContent).toContain('~42 mins (6 × 7 min pace)');

    const s4Audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(s4Audit.violations).toEqual([]);

    const pace10Btn = Array.from(mountNode.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('10 mins'),
    );
    await act(async () => {
      pace10Btn?.click();
    });
    expect(mountNode.textContent).toContain('~60 mins (6 × 10 min pace)');

    const orgInput = mountNode.querySelector('#onboarding-org-name') as HTMLInputElement;
    const orgForm = orgInput.closest('form')!;

    // Trigger CreateOrgInputSchema error first
    await act(async () => {
      setInputValue(orgInput, 'A');
      orgForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mountNode.textContent).toContain('at least 2 characters');

    // Valid chamber submit -> stores workspace org & redirects to /dashboard
    await act(async () => {
      setInputValue(orgInput, 'Dr. Karim Chamber');
      orgForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onNavOnboarding).toHaveBeenCalledWith('/dashboard');

    // Render S5 Dashboard -> Empty State + Start Queue Session button
    const onNavDash = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(StaffDashboardScreen, { auth, onNavigate: onNavDash }),
      );
    });

    expect(mountNode.textContent).toContain('No active queue session for Dr. Karim Chamber');
    expect(mountNode.textContent).toContain('No Active Queue Session Right Now');

    const emptyAudit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(emptyAudit.violations).toEqual([]);

    const startBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes("Start Today's Queue") ||
      b.textContent?.includes('Start Queue Session'),
    );
    expect(startBtn).toBeDefined();

    // Open S6 StartQueueDialog
    await act(async () => {
      startBtn?.click();
    });
    const dialog = mountNode.querySelector('[role="dialog"]') as HTMLElement | null;
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('Start New Queue Session');
    expect(dialog?.textContent).toContain('Confirm & Launch Queue');

    const s6Audit = await axe.run(dialog!, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(s6Audit.violations).toEqual([]);

    const sessionNameInput = mountNode.querySelector(
      '#start-queue-session-name',
    ) as HTMLInputElement;
    const sessionTimeInput = mountNode.querySelector(
      '#start-queue-session-time',
    ) as HTMLInputElement;
    const sessionLocationInput = mountNode.querySelector(
      '#start-queue-session-location',
    ) as HTMLInputElement;
    const tomorrowBtn = Array.from(dialog!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Tomorrow',
    );
    expect(tomorrowBtn).toBeDefined();
    expect(sessionTimeInput).not.toBeNull();
    expect(sessionLocationInput).not.toBeNull();

    const dialogForm = sessionNameInput.closest('form')!;

    await act(async () => {
      tomorrowBtn?.click();
      setInputValue(sessionNameInput, 'Morning Chamber');
      setInputValue(sessionTimeInput, '09:30');
      setInputValue(sessionLocationInput, 'Room 405, Uttara');
    });

    await act(async () => {
      dialogForm.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });

    // Dialog closes and Active-Session Summary renders from getSessionState
    expect(mountNode.querySelector('[role="dialog"]')).toBeNull();
    expect(mountNode.textContent).toContain('Morning Chamber');
    expect(mountNode.textContent).toContain('Tomorrow');
    expect(mountNode.textContent).toContain('09:30 AM');
    expect(mountNode.textContent).toContain('Room 405, Uttara');
    expect(mountNode.textContent).toContain('Open');
    expect(mountNode.textContent).toContain('Now Serving');
    expect(mountNode.textContent).toContain('Issue Token');

    // Edit active session time & location via header button
    const editScheduleBtn = Array.from(mountNode.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Time & Location'),
    );
    expect(editScheduleBtn).toBeDefined();
    await act(async () => {
      editScheduleBtn?.click();
    });
    const editDialog = mountNode.querySelector('[role="dialog"]') as HTMLElement | null;
    expect(editDialog).not.toBeNull();
    const editAudit = await axe.run(editDialog!, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(editAudit.violations).toEqual([]);

    const editTimeInput = editDialog!.querySelector(
      '#edit-session-time',
    ) as HTMLInputElement;
    const editLocationInput = editDialog!.querySelector(
      '#edit-session-location',
    ) as HTMLInputElement;
    const editForm = editTimeInput.closest('form')!;
    await act(async () => {
      setInputValue(editTimeInput, '10:15');
      setInputValue(editLocationInput, 'Room 501, Banani');
    });
    await act(async () => {
      editForm.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(mountNode.querySelector('[role="dialog"]')).toBeNull();
    expect(mountNode.textContent).toContain('10:15 AM');
    expect(mountNode.textContent).toContain('Room 501, Banani');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('renders marketing navbar links only on landing (/) and hides them on /sign-in and /sign-up', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);
    const onNavigate = vi.fn();

    const renderShell = async (props: StaffAppShellProps) => {
      await act(async () => {
        root.render(React.createElement(StaffAppShell, props));
      });
    };

    await renderShell({
      route: { kind: 'home' },
      pathname: '/',
      nextParam: null,
      onNavigate,
    });
    const homeHeader = mountNode.querySelector('header')?.textContent ?? '';
    expect(homeHeader).toContain('How It Works');
    expect(homeHeader).toContain('For Chambers');
    expect(homeHeader).toContain('Live Demo');
    expect(homeHeader).toContain('FAQ');

    await renderShell({
      route: { kind: 'staff_signin' },
      pathname: '/sign-in',
      nextParam: null,
      onNavigate,
    });
    const signInHeader = mountNode.querySelector('header')?.textContent ?? '';
    expect(signInHeader).not.toContain('How It Works');
    expect(signInHeader).not.toContain('For Chambers');
    expect(signInHeader).not.toContain('Live Demo');
    expect(signInHeader).not.toContain('FAQ');
    expect(signInHeader).toContain('Home');

    await renderShell({
      route: { kind: 'staff_signup' },
      pathname: '/sign-up',
      nextParam: null,
      onNavigate,
    });
    const signUpHeader = mountNode.querySelector('header')?.textContent ?? '';
    expect(signUpHeader).not.toContain('How It Works');
    expect(signUpHeader).not.toContain('For Chambers');
    expect(signUpHeader).not.toContain('Live Demo');
    expect(signUpHeader).not.toContain('FAQ');
    expect(signUpHeader).toContain('Home');

    await act(async () => {
      root.unmount();
    });
  });
});

