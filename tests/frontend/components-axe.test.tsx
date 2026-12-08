// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { QUEUEPULSE_TOKENS } from '../../design/tokens';
import { ComponentsGalleryScreen } from '../../features/dev/ComponentsGalleryScreen';
import { matchRoute } from '../../features/navigation/router';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('FE-2 UI Foundation — Accessibility, Contrast & Dev Route Guard', () => {
  let mountNode: HTMLDivElement | null = null;

  afterEach(() => {
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  });

  it('passes axe-core WCAG 2A/2AA audit across /dev/components gallery and interactive states', async () => {
    mountNode = document.createElement('div');
    document.body.appendChild(mountNode);
    const root = createRoot(mountNode);

    await act(async () => {
      root.render(React.createElement(ComponentsGalleryScreen));
    });

    const initialAudit = await axe.run(mountNode, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa'],
      },
    });
    expect(initialAudit.violations).toEqual([]);

    // Exercise interactive Dialog and Toast states
    const openDialogBtn = Array.from(mountNode.querySelectorAll('button')).find(
      (btn) => btn.textContent?.includes('Open Confirmation Dialog'),
    );
    expect(openDialogBtn).toBeDefined();

    await act(async () => {
      openDialogBtn?.click();
    });
    expect(mountNode.querySelector('[role="dialog"]')).not.toBeNull();

    const dialogAudit = await axe.run(mountNode, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa'],
      },
    });
    expect(dialogAudit.violations).toEqual([]);

    // Escape closes dialog
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(mountNode.querySelector('[role="dialog"]')).toBeNull();

    // Every button on the gallery enforces >=48px touch target class
    const buttons = Array.from(mountNode.querySelectorAll('button'));
    expect(buttons.length).toBeGreaterThan(8);
    for (const button of buttons) {
      expect(button.className).toMatch(/min-h-\[(48|52)px\]/);
    }

    await act(async () => {
      root.unmount();
    });
  });

  it('enforces WCAG AA (>=4.5:1) contrast on all semantic foreground/background token pairs', () => {
    const c = QUEUEPULSE_TOKENS.colors;
    const pairs: Array<[string, string, string]> = [
      ['ink on canvas', c.ink, c.canvas],
      ['ink on surface', c.ink, c.surface],
      ['inkMuted on surface', c.inkMuted, c.surface],
      ['inkMuted on surfaceSubtle', c.inkMuted, c.surfaceSubtle],
      ['primaryInk on primary', c.primaryInk, c.primary],
      ['primaryInk on primaryHover', c.primaryInk, c.primaryHover],
      ['primary on primarySoft', c.primary, c.primarySoft],
      ['servingInk on servingSoft', c.servingInk, c.servingSoft],
      ['statusOpenInk on statusOpenSoft', c.statusOpenInk, c.statusOpenSoft],
      ['statusPausedInk on statusPausedSoft', c.statusPausedInk, c.statusPausedSoft],
      ['statusDangerInk on statusDangerSoft', c.statusDangerInk, c.statusDangerSoft],
      ['primaryInk on statusDangerInk (destructive button)', c.primaryInk, c.statusDangerInk],
    ];

    for (const [label, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg);
      expect(ratio, `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('reserves amber #D97706 strictly for serving / your-turn states', () => {
    expect(QUEUEPULSE_TOKENS.colors.servingAccent).toBe('#D97706');
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

    const statusCode = stripComments(
      fs.readFileSync(
        path.join(process.cwd(), 'components/queue/StatusBadge.tsx'),
        'utf8',
      ),
    );
    const connCode = stripComments(
      fs.readFileSync(
        path.join(process.cwd(), 'components/queue/ConnectionBadge.tsx'),
        'utf8',
      ),
    );
    const chipCode = stripComments(
      fs.readFileSync(
        path.join(process.cwd(), 'components/queue/TokenChip.tsx'),
        'utf8',
      ),
    );
    const buttonCode = stripComments(
      fs.readFileSync(
        path.join(process.cwd(), 'components/ui/button.tsx'),
        'utf8',
      ),
    );

    expect(statusCode.match(/#D97706/g)?.length).toBe(2);
    expect(chipCode.match(/#D97706/g)?.length).toBe(2);
    expect(connCode).not.toContain('#D97706');
    expect(buttonCode).not.toContain('#D97706');
  });

  it('blocks /dev/components in production while allowing it in dev', () => {
    expect(matchRoute('/dev/components', false)).toEqual({
      kind: 'dev_components',
    });
    expect(matchRoute('/dev/components', true)).toEqual({
      kind: 'not_found',
      path: '/dev/components',
    });
  });
});
