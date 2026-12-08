import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { renderPublicTokenSsrHtml } from '../../app/(public)/q/[code]/ssr';
import type { PublicTokenStatusFound } from '../../lib/contracts/public';

const SAMPLE_PROJECTION: PublicTokenStatusFound = {
  found: true,
  org_name: 'Crescent Clinic Dhaka',
  channel: '00112233445566778899aabbccddeeff',
  session_status: 'open',
  session_version: 3,
  token_number: 22,
  token_status: 'waiting',
  serving_number: 19,
  serving_elapsed_seconds: 120,
  people_ahead: 2,
  sample_size: 4,
  avg_service_seconds: 300,
  service_stddev_seconds: 45,
  default_service_seconds: 420,
  near_turn_threshold: 3,
  server_time: '2026-11-28T10:15:00.000Z',
};

describe('S9 Server-Side Rendering (/q/[code])', () => {
  it('server-renders live token status from getPublicStatus and injects noindex meta + safe JSON', async () => {
    const templateHtml = fs.readFileSync(
      path.resolve(process.cwd(), 'index.html'),
      'utf8',
    );
    const getStatusSpy = vi.fn(async () => SAMPLE_PROJECTION);

    const html = await renderPublicTokenSsrHtml({
      code: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      templateHtml,
      getStatus: getStatusSpy,
    });

    expect(getStatusSpy).toHaveBeenCalledTimes(1);
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('Crescent Clinic Dhaka');
    expect(html).toContain('#22');
    expect(html).toContain('#19');
    expect(html).toContain('Estimated wait:');
    expect(html).toContain('<script type="application/json" id="__qp-public-data">');
  });

  it('server-renders generic not-found HTML for invalid code without calling getStatus', async () => {
    const templateHtml = fs.readFileSync(
      path.resolve(process.cwd(), 'index.html'),
      'utf8',
    );
    const getStatusSpy = vi.fn(async () => SAMPLE_PROJECTION);

    const html = await renderPublicTokenSsrHtml({
      code: 'not-a-valid-hex-code',
      templateHtml,
      getStatus: getStatusSpy,
    });

    expect(getStatusSpy).not.toHaveBeenCalled();
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('Queue Link Not Found or Expired');
  });
});
