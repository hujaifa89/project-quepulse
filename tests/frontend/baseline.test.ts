import { describe, expect, it } from 'vitest';
import { cn } from '../../components/ui/utils';
import { QUEUEPULSE_TOKENS } from '../../design/tokens';
import {
  extractPublicCodeInput,
  extractQueryParam,
  matchRoute,
  normalizePathname,
  sanitizeNextPath,
} from '../../features/navigation/router';

describe('QueuePulse Frontend Routing & Tokens', () => {
  it('exposes design tokens and class-merging utility', () => {
    expect(QUEUEPULSE_TOKENS.brand.name).toBe('QueuePulse');
    expect(QUEUEPULSE_TOKENS.spacing.touchMinPx).toBeGreaterThanOrEqual(48);
    expect(cn('px-2 text-sm', 'px-4')).toBe('text-sm px-4');
  });

  it('matches S1-S6, public, staff, admin, dev, and fallback routes accurately', () => {
    expect(normalizePathname('/dashboard/')).toBe('/dashboard');
    expect(matchRoute('/')).toEqual({ kind: 'home' });
    expect(matchRoute('/q')).toEqual({ kind: 'public_lookup' });
    expect(matchRoute('/q/aaaa0000000000000000000000000001')).toEqual({
      kind: 'public_token',
      code: 'aaaa0000000000000000000000000001',
    });
    expect(matchRoute('/sign-in')).toEqual({ kind: 'staff_signin' });
    expect(matchRoute('/login')).toEqual({ kind: 'staff_signin' });
    expect(matchRoute('/sign-up')).toEqual({ kind: 'staff_signup' });
    expect(matchRoute('/onboarding')).toEqual({ kind: 'staff_onboarding' });
    expect(matchRoute('/dashboard')).toEqual({ kind: 'staff_dashboard' });
    expect(
      matchRoute('/queue/33333333-3333-4333-8333-333333333331'),
    ).toEqual({
      kind: 'staff_queue',
      sessionId: '33333333-3333-4333-8333-333333333331',
    });
    expect(matchRoute('/queue/')).toEqual({ kind: 'not_found', path: '/queue' });
    expect(matchRoute('/reports')).toEqual({ kind: 'staff_reports' });
    expect(matchRoute('/settings')).toEqual({ kind: 'staff_settings' });
    expect(matchRoute('/admin')).toEqual({ kind: 'platform_admin' });
    expect(matchRoute('/dev/components', false)).toEqual({
      kind: 'dev_components',
    });
    expect(matchRoute('/dev/components', true)).toEqual({
      kind: 'not_found',
      path: '/dev/components',
    });
    expect(matchRoute('/unknown/nested')).toEqual({
      kind: 'not_found',
      path: '/unknown/nested',
    });
  });

  it('extracts query params and blocks unsafe redirect targets', () => {
    expect(extractQueryParam('/sign-in?next=%2Fonboarding', 'next')).toBe(
      '/onboarding',
    );
    expect(sanitizeNextPath('/onboarding')).toBe('/onboarding');
    expect(sanitizeNextPath('/dashboard')).toBe('/dashboard');
    expect(sanitizeNextPath('https://evil.example')).toBe('/dashboard');
    expect(sanitizeNextPath('//evil.example')).toBe('/dashboard');
  });

  it('extracts 32-hex code from either raw string or full /q/ URL', () => {
    const sample = 'AAAA0000000000000000000000000001';
    expect(extractPublicCodeInput(`  ${sample}  `)).toBe(sample.toLowerCase());
    expect(
      extractPublicCodeInput(`https://queuepulse.app/q/${sample}?ref=qr`),
    ).toBe(sample.toLowerCase());
  });
});
