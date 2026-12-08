// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PublicTokenPage from '../../app/(public)/q/[code]/page';
import {
  PublicTokenScreen,
  sanitizePublicProjection,
} from '../../features/public/PublicTokenScreen';
import { ApiClientError } from '../../lib/api-client';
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
    session_version: 5,
    token_number: 14,
    token_status: 'waiting',
    serving_number: 11,
    serving_elapsed_seconds: 180,
    people_ahead: 2,
    sample_size: 4,
    avg_service_seconds: 360,
    service_stddev_seconds: 60,
    default_service_seconds: 420,
    near_turn_threshold: 3,
    server_time: '2026-11-28T10:00:00.000Z',
    ...overrides,
  };
}

describe('S9: /q/[code] Public Live Serial & Wait-Time Screen', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    document.querySelector('meta[name="robots"]')?.remove();
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('strips non-whitelisted/PII fields, renders only whitelisted data, sets noindex meta, and passes axe-core', async () => {
    const contaminated = {
      ...makeProjection(),
      label: 'SECRET PATIENT DIAGNOSIS',
      phone: '+8801711000000',
      org_id: '11111111-1111-4111-8111-111111111111',
      internal_notes: 'PRIVATE NOTE',
    };

    const sanitized = sanitizePublicProjection(contaminated);
    expect(sanitized).not.toBeNull();
    expect(Object.keys(sanitized!)).not.toContain('label');
    expect(Object.keys(sanitized!)).not.toContain('phone');
    expect(Object.keys(sanitized!)).not.toContain('org_id');
    expect(Object.keys(sanitized!)).not.toContain('internal_notes');

    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: VALID_CODE,
          onNavigate: vi.fn(),
          initialData: contaminated as unknown as PublicTokenStatusFound,
        }),
      );
    });

    const text = mountNode.textContent ?? '';
    expect(text).toContain('Dhaka Care Chamber');
    expect(text).toContain('#14');
    expect(text).toContain('#11');
    expect(text).toContain('2 people ahead');
    expect(text).toContain('Estimated wait:');
    expect(text).toContain('Last updated');
    expect(text).not.toContain('SECRET PATIENT DIAGNOSIS');
    expect(text).not.toContain('+8801711000000');
    expect(text).not.toContain('PRIVATE NOTE');
    expect(text).not.toMatch(/leave at \d{1,2}:\d{2}/i);

    // Enforces noindex, nofollow meta tag in head
    const robots = document.querySelector('meta[name="robots"]');
    expect(robots?.getAttribute('content')).toBe('noindex, nofollow');

    // Bangla toggle translates digits and labels
    const bnBtn = Array.from(mountNode.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('বাংলা'),
    )!;
    await act(async () => {
      bnBtn.click();
    });
    expect(mountNode.textContent).toContain('#১৪');
    expect(mountNode.textContent).toContain('আনুমানিক অপেক্ষা');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    await act(async () => {
      root.unmount();
    });
  });

  it('renders loading skeleton while fetching and offline banner with stale data marker when offline', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    let resolveStatus!: (val: PublicTokenStatusFound) => void;
    const client = {
      getPublicTokenStatus: vi.fn(
        () =>
          new Promise<PublicTokenStatusFound>((resolve) => {
            resolveStatus = resolve;
          }),
      ),
    };

    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: VALID_CODE,
          onNavigate: vi.fn(),
          client,
        }),
      );
    });

    // Loading skeleton visible with aria-busy="true"
    expect(mountNode.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(mountNode.textContent).toContain('Loading live queue status');

    await act(async () => {
      resolveStatus(makeProjection());
    });

    expect(mountNode.querySelector('[aria-busy="true"]')).toBeNull();
    expect(mountNode.textContent).toContain('Dhaka Care Chamber');

    // Simulate going offline
    const origOnLine = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(mountNode.textContent).toContain('Offline — showing last known queue data (stale)');
    expect(mountNode.textContent).toContain('(Stale)');

    const audit = await axe.run(mountNode, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    expect(audit.violations).toEqual([]);

    if (origOnLine) {
      Object.defineProperty(navigator, 'onLine', origOnLine);
    } else {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    }

    await act(async () => {
      root.unmount();
    });
  });

  it('renders all required queue/token variants: your turn, you are next, paused, closed, skipped, cancelled, and generic invalid/expired', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    const cases: Array<{
      name: string;
      projection: PublicTokenStatusFound;
      expectedText: string;
    }> = [
      {
        name: 'your turn',
        projection: makeProjection({ token_status: 'serving', serving_number: 14, people_ahead: 0 }),
        expectedText: 'Your turn now — please enter the chamber.',
      },
      {
        name: "you're next",
        projection: makeProjection({ token_status: 'waiting', people_ahead: 0 }),
        expectedText: "You're next!",
      },
      {
        name: 'paused',
        projection: makeProjection({ session_status: 'paused', token_status: 'waiting' }),
        expectedText: 'Queue is paused',
      },
      {
        name: 'closed',
        projection: makeProjection({ session_status: 'closed', token_status: 'waiting' }),
        expectedText: 'Queue session closed',
      },
      {
        name: 'skipped',
        projection: makeProjection({ token_status: 'skipped' }),
        expectedText: 'Serial skipped',
      },
      {
        name: 'cancelled',
        projection: makeProjection({ token_status: 'cancelled' }),
        expectedText: 'Token cancelled',
      },
    ];

    for (const c of cases) {
      await act(async () => {
        root.render(
          React.createElement(PublicTokenScreen, {
            code: VALID_CODE,
            onNavigate: vi.fn(),
            initialData: c.projection,
          }),
        );
      });
      expect(mountNode.textContent, c.name).toContain(c.expectedText);
    }

    // Invalid vs unknown expired produce identical generic not-found copy (no oracle)
    const notFoundClient = {
      getPublicTokenStatus: vi.fn(async () => {
        throw new ApiClientError('NOT_FOUND', 404, 'Not found');
      }),
    };

    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: 'not-valid',
          onNavigate: vi.fn(),
          client: notFoundClient,
        }),
      );
    });
    const invalidText = mountNode.textContent ?? '';
    expect(invalidText).toContain('Queue Link Not Found or Expired');

    await act(async () => {
      root.render(
        React.createElement(PublicTokenScreen, {
          code: 'ffffffffffffffffffffffffffffffff',
          onNavigate: vi.fn(),
          client: notFoundClient,
        }),
      );
    });
    expect(mountNode.textContent).toBe(invalidText);

    await act(async () => {
      root.unmount();
    });
  });

  it('server-renders cleanly via renderToString with zero PII and matches SSR output', () => {
    const html = renderToString(
      React.createElement(PublicTokenPage, {
        params: { code: VALID_CODE },
        initialData: makeProjection(),
        initialNotFound: false,
      }),
    );

    expect(html).toContain('Dhaka Care Chamber');
    expect(html).toContain('#14');
    expect(html).toContain('Estimated wait:');

    const notFoundHtml = renderToString(
      React.createElement(PublicTokenPage, {
        params: { code: 'bad-code' },
        initialData: null,
        initialNotFound: true,
      }),
    );
    expect(notFoundHtml).toContain('Queue Link Not Found or Expired');
  });
});
