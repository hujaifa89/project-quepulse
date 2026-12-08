// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicTokenScreen } from '../../features/public/PublicTokenScreen';
import { LanguageProvider } from '../../features/i18n/LanguageContext';
import { TopNav } from '../../components/layout/TopNav';
import HomePage from '../../app/page';
import {
  ESTIMATE_MESSAGES,
  toBanglaDigits,
  formatWaitEstimateMessage,
} from '../../lib/domain';
import type { PublicTokenStatusFound } from '../../lib/contracts/public';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const VALID_CODE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

function makeProjection(
  overrides: Partial<PublicTokenStatusFound> = {},
): PublicTokenStatusFound {
  return {
    found: true,
    org_name: 'Dhaka Care Chamber',
    channel: '00112233445566778899aabbccddeeff',
    session_status: 'open',
    session_version: 1,
    token_number: 14,
    token_status: 'waiting',
    serving_number: 11,
    serving_elapsed_seconds: 120,
    people_ahead: 2,
    sample_size: 4,
    avg_service_seconds: 300,
    service_stddev_seconds: 45,
    default_service_seconds: 420,
    near_turn_threshold: 3,
    server_time: '2026-11-28T10:00:00.000Z',
    ...overrides,
  };
}

describe('S10 Bilingual Dictionaries, Bangla Numerals, Paused Banner & Near-Turn Alerts (UNIT-04 / UNIT-05)', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    window.localStorage.removeItem('qp_locale');
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('UNIT-04: verifies bilingual translation completeness and Bangla digit conversion', () => {
    expect(toBanglaDigits(14)).toBe('১৪');
    expect(toBanglaDigits('Token 99')).toBe('Token ৯৯');

    const enDict = ESTIMATE_MESSAGES.en;
    const bnDict = ESTIMATE_MESSAGES.bn;

    expect(enDict.serving_now).toBeTruthy();
    expect(bnDict.serving_now).toBeTruthy();
    expect(bnDict.near_turn_alert(2)).toContain(toBanglaDigits(2));
    expect(enDict.session_paused).toBeTruthy();
    expect(bnDict.session_paused).toBeTruthy();

    const est = {
      kind: 'range' as const,
      loMin: 10,
      hiMin: 20,
      source: 'observed' as const,
      mu: 300,
      ahead: 2,
    };
    const fmtEn = formatWaitEstimateMessage(est, 'en');
    const fmtBn = formatWaitEstimateMessage(est, 'bn');

    expect(fmtEn.headline).toContain('10–20');
    expect(fmtBn.headline).toContain('১০–২০');
  });

  it('UNIT-05: verifies EN/বাংলা toggle, Hind Siliguri font class, near-turn alert deduplication, sound/vibrate opt-in, and paused banner', async () => {
    const projection = makeProjection({ people_ahead: 2 });
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    const vibrateSpy = vi.fn();
    (navigator as unknown as { vibrate?: (pattern: number[]) => void }).vibrate =
      vibrateSpy;

    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: VALID_CODE,
          onNavigate: vi.fn(),
          initialData: projection,
        }),
      );
    });

    expect(mountNode.textContent).toContain('Your Token');
    expect(mountNode.textContent).toContain('Estimated wait:');
    // Sound/vibration is opt-in only -> must not vibrate before user opts in
    expect(vibrateSpy).not.toHaveBeenCalled();

    // Toggle to Bangla
    const bnBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('বাংলা'),
    )!;
    await act(async () => {
      bnBtn.click();
    });

    const mainEl = mountNode.querySelector('main');
    expect(mainEl?.getAttribute('lang')).toBe('bn');
    expect(mainEl?.className).toContain('font-bengali');
    expect(mountNode.textContent).toContain('আপনার সিরিয়াল');
    expect(mountNode.textContent).toContain('আনুমানিক অপেক্ষা');

    // Opt-in to sound/vibration alerts -> triggers vibration once for near-turn state
    const soundBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('শব্দ ও কম্পন'),
    )!;
    expect(soundBtn).toBeDefined();
    expect(soundBtn.textContent).toContain('বন্ধ');

    await act(async () => {
      soundBtn.click();
    });
    expect(soundBtn.textContent).toContain('চালু');
    expect(vibrateSpy).toHaveBeenCalledTimes(1);

    // Re-rendering with same version must NOT duplicate vibration
    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: VALID_CODE,
          onNavigate: vi.fn(),
          initialData: { ...projection },
        }),
      );
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(1);

    // Paused session shows prominent paused banner (even if token_status is serving)
    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: VALID_CODE,
          onNavigate: vi.fn(),
          initialData: makeProjection({
            session_status: 'paused',
            token_status: 'serving',
            serving_number: null,
            serving_elapsed_seconds: null,
            session_version: 2,
          }),
        }),
      );
    });
    expect(mountNode.textContent).toContain('সিরিয়াল সাময়িকভাবে বিরতিতে');
    expect(mountNode.textContent).not.toContain('চেম্বারে প্রবেশ করুন');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('Top-bar EN / বাংলা toggle switches S1 landing + header strictly between English and Bangla', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    await act(async () => {
      root.render(
        <LanguageProvider initialLocale="en">
          <TopNav
            currentPath="/"
            isAuthenticated={false}
            onNavigate={vi.fn()}
          />
          <HomePage onNavigate={vi.fn()} />
        </LanguageProvider>,
      );
    });

    const mainTextEn = mountNode.querySelector('main')?.textContent ?? '';
    expect(mainTextEn).toContain('Know your turn before you leave home.');
    expect(mainTextEn).not.toMatch(/[\u0980-\u09FF]/);
    expect(mountNode.querySelector('header')?.textContent).toContain('Receptionist Login');

    // Click top-bar বাংলা button
    const bnToggle = Array.from(
      mountNode.querySelectorAll<HTMLButtonElement>('header button'),
    ).find((b) => b.textContent?.trim() === 'বাংলা');
    expect(bnToggle).toBeDefined();

    await act(async () => {
      bnToggle!.click();
    });

    const mainElBn = mountNode.querySelector('main');
    const mainTextBn = mainElBn?.textContent ?? '';
    expect(mainElBn?.getAttribute('lang')).toBe('bn');
    expect(mainElBn?.className).toContain('font-bengali');
    expect(mainTextBn).toContain('বাড়ি থেকে বের হওয়ার আগেই জানুন আপনার সিরিয়াল।');
    expect(mainTextBn).not.toContain('Know your turn before you leave home.');
    expect(mountNode.querySelector('header')?.textContent).toContain('রিসেপশনিস্ট লগইন');

    // Switch back to EN
    const enToggle = Array.from(
      mountNode.querySelectorAll<HTMLButtonElement>('header button'),
    ).find((b) => b.textContent?.trim() === 'EN');
    expect(enToggle).toBeDefined();

    await act(async () => {
      enToggle!.click();
    });

    const mainTextBackEn = mountNode.querySelector('main')?.textContent ?? '';
    expect(mainTextBackEn).toContain('Know your turn before you leave home.');
    expect(mainTextBackEn).not.toMatch(/[\u0980-\u09FF]/);

    await act(async () => {
      root.unmount();
    });
  });
});
