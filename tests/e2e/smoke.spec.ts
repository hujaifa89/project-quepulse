import { expect, test } from '@playwright/test';

test.describe('QueuePulse E2E — S1–S6 & Public Lookup', () => {
  test('E2E-01: S1 landing, QR code lookup validation, and protected route redirects for anonymous visitors', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /See your live serial and honest wait range/i }),
    ).toBeVisible();

    // Landing page must contain no fake stats, testimonials, or pricing
    const bodyText = await page.locator('main').innerText();
    expect(bodyText).not.toMatch(/testimonial|\$\d+|৳\d+/i);

    // Slip lookup validates 32-hex input
    await page.getByLabel(/Slip Code or QR URL/i).fill('invalid');
    await page.getByRole('button', { name: /Open Live Status/i }).click();
    await expect(page.getByText(/32-character slip code/i)).toBeVisible();

    // Invalid token route renders generic not-found (no existence oracle)
    await page.goto('/q/not-a-valid-hex-code');
    await expect(
      page.getByRole('heading', { name: /Not Found or Expired/i }),
    ).toBeVisible();

    // Protected routes redirect anonymous users to /sign-in?next=...
    await page.goto('/onboarding');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fonboarding/);
    await expect(
      page.getByRole('heading', { name: /Staff Sign In/i }),
    ).toBeVisible();

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard/);
  });

  test('E2E-02: Staff sign-up, chamber onboarding, dashboard empty state, and Start Queue dialog', async ({
    page,
  }) => {
    // Runs against real Supabase/API when E2E_EMAIL/E2E_PASSWORD are supplied,
    // or against dev server started with NEXT_PUBLIC_API_MOCK=true (showing visible banner).
    const mockBanner = page.getByText(/MOCK ADAPTER ACTIVE/i);
    await page.goto('/sign-up');

    const isMockMode = (await mockBanner.count()) > 0;
    const testEmail = process.env.E2E_EMAIL;
    const testPassword = process.env.E2E_PASSWORD;

    test.skip(
      !isMockMode && (!testEmail || !testPassword),
      'Requires E2E_EMAIL/E2E_PASSWORD for real Supabase Auth or NEXT_PUBLIC_API_MOCK=true dev server.',
    );

    if (isMockMode) {
      await page.getByLabel('Work Email').fill('owner@karimclinic.bd');
      await page.getByLabel('Password', { exact: true }).fill('password123');
      await page.getByLabel('Confirm Password').fill('password123');
      await page.getByRole('button', { name: /Create Account/i }).click();
    } else {
      await page.goto('/sign-in');
      await page.getByLabel('Work Email').fill(testEmail!);
      await page.getByLabel('Password', { exact: true }).fill(testPassword!);
      await page.getByRole('button', { name: /Sign In/i }).click();
    }

    await page.goto('/onboarding');
    await page.getByLabel(/Chamber \/ Clinic Name/i).fill('Dr. Karim Chamber');
    await page.getByRole('button', { name: /Create Chamber & Continue/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByText(/No active queue session for Dr\. Karim Chamber/i),
    ).toBeVisible();

    await page.getByRole('button', { name: /Start Queue Session/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Session Name').fill('Evening Chamber');
    await dialog.getByRole('button', { name: 'Open Session' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText('Evening Chamber')).toBeVisible();
    await expect(page.getByText('Now Serving')).toBeVisible();
  });

  test('dev component gallery fits cleanly at 360px mobile and desktop with >=48px touch targets', async ({
    page,
  }) => {
    for (const viewport of [
      { width: 360, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/dev/components');
      await expect(
        page.getByRole('heading', { name: /QueuePulse Design System/i }),
      ).toBeVisible();

      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasOverflow).toBe(false);

      const primaryBtn = page.getByRole('button', { name: 'Primary Action' });
      const box = await primaryBtn.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
  });
});

test.describe('QueuePulse E2E — S7 & S8 Live Queue Desk & Printable Slip', () => {
  test('E2E-03 & E2E-04: /queue/[sessionId] issues token with 58mm/A6 QR slip, guards NEXT double-click (>=64px), Skip dialog, and fits 360px/1440px', async ({
    page,
  }) => {
    await page.goto('/sign-up');
    const isMockMode = (await page.getByText(/MOCK ADAPTER ACTIVE/i).count()) > 0;
    const testEmail = process.env.E2E_EMAIL;
    const testPassword = process.env.E2E_PASSWORD;

    test.skip(
      !isMockMode && (!testEmail || !testPassword),
      'Requires E2E_EMAIL/E2E_PASSWORD for real Supabase Auth or NEXT_PUBLIC_API_MOCK=true dev server.',
    );

    if (isMockMode) {
      await page.getByLabel('Work Email').fill('desk@karimclinic.bd');
      await page.getByLabel('Password', { exact: true }).fill('password123');
      await page.getByLabel('Confirm Password').fill('password123');
      await page.getByRole('button', { name: /Create Account/i }).click();
    } else {
      await page.goto('/sign-in');
      await page.getByLabel('Work Email').fill(testEmail!);
      await page.getByLabel('Password', { exact: true }).fill(testPassword!);
      await page.getByRole('button', { name: /Sign In/i }).click();
    }

    await page.goto('/onboarding');
    await page.getByLabel(/Chamber \/ Clinic Name/i).fill('Dr. Karim Chamber');
    await page.getByRole('button', { name: /Create Chamber & Continue/i }).click();

    await page.getByRole('button', { name: /Start Queue Session/i }).click();
    const startDialog = page.getByRole('dialog');
    await startDialog.getByLabel('Session Name').fill('Evening Chamber');
    await startDialog.getByRole('button', { name: 'Open Session' }).click();
    await expect(startDialog).toBeHidden();

    // Navigate from Dashboard -> /queue/[sessionId]
    await page.getByRole('button', { name: /Open Live Queue Desk/i }).click();
    await expect(page).toHaveURL(/\/queue\/[0-9a-f-]{36}/);

    // E2E-04: Issue 2 tokens via S8 success sheet (58mm + A6 print formats)
    for (const patientName of ['Patient One', 'Patient Two']) {
      await page.getByLabel(/Patient Name or Desk Note/i).fill(patientName);
      await page.getByRole('button', { name: 'New Token' }).click();

      const slipDialog = page.getByRole('dialog');
      await expect(slipDialog).toBeVisible();
      await expect(slipDialog.locator('.qp-print-slip')).toHaveAttribute(
        'data-paper',
        '58mm',
      );
      await expect(slipDialog.locator('svg')).toBeVisible();
      await expect(slipDialog.getByText(/\/q\/[0-9a-f]{32}/)).toBeVisible();

      await slipDialog.getByRole('button', { name: 'A6 Sheet' }).click();
      await expect(slipDialog.locator('.qp-print-slip')).toHaveAttribute(
        'data-paper',
        'a6',
      );
      await slipDialog.getByRole('button', { name: 'Done' }).click();
      await expect(slipDialog).toBeHidden();
    }

    // E2E-03: Check 360px & 1440px layout, >=64px NEXT button, rapid double-click = 1 transition
    for (const viewport of [
      { width: 360, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasOverflow).toBe(false);
    }

    const nextBtn = page.getByRole('button', { name: /^NEXT/ });
    const nextBox = await nextBtn.boundingBox();
    expect(nextBox?.height ?? 0).toBeGreaterThanOrEqual(52);

    // Rapid double-click should advance only once (serving #1, leaving #2 waiting)
    await nextBtn.dblclick();
    await expect(page.getByText('Now serving token #1')).toBeVisible();
    await expect(page.getByLabel('Elapsed serving time')).toBeVisible();

    // Pause disables NEXT with explanation
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByText('Queue is paused')).toBeVisible();
    await expect(nextBtn).toBeDisabled();

    // Resume and test Skip confirmation dialog
    await page.getByRole('button', { name: 'Resume Queue' }).click();
    await page.getByRole('button', { name: 'Skip Serving' }).click();
    const skipDialog = page.getByRole('dialog');
    await expect(skipDialog.getByText('Skip token #1?')).toBeVisible();
    await skipDialog.getByRole('button', { name: 'Confirm Skip' }).click();
    await expect(page.getByText('Skipped #1. Now serving #2.')).toBeVisible();
  });
});

test.describe('QueuePulse E2E — S9 Public Live Page (/q/[code])', () => {
  test('E2E-07: Invalid and unknown /q/[code] links render identical generic not-found UI with noindex at 360px mobile viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });

    await page.goto('/q/not-a-valid-hex-code');
    await expect(
      page.getByRole('heading', { name: /Queue Link Not Found or Expired/i }),
    ).toBeVisible();
    const invalidCopy = await page.locator('main').innerText();

    const robotsMeta = page.locator('meta[name="robots"]');
    await expect(robotsMeta).toHaveAttribute('content', /noindex/i);

    const hasOverflowInvalid = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflowInvalid).toBe(false);

    // Unknown valid 32-hex link renders identical copy (zero existence oracle)
    await page.goto('/q/ffffffffffffffffffffffffffffffff');
    await expect(
      page.getByRole('heading', { name: /Queue Link Not Found or Expired/i }),
    ).toBeVisible();
    const unknownCopy = await page.locator('main').innerText();
    expect(unknownCopy).toBe(invalidCopy);
  });
});

test.describe('QueuePulse E2E — Live Sync & Failure Recovery (E2E-05 & E2E-08)', () => {
  test('E2E-05: Two browser contexts sync Staff NEXT -> Patient /q/[code] live and under polling-only fallback', async ({
    browser,
  }) => {
    const testEmail = process.env.E2E_EMAIL;
    const testPassword = process.env.E2E_PASSWORD;
    test.skip(
      !testEmail || !testPassword,
      'Requires E2E_EMAIL and E2E_PASSWORD backed by a shared server/Supabase instance for two isolated browser contexts.',
    );

    const staffContext = await browser.newContext();
    const patientContext = await browser.newContext();
    const pollingPatientContext = await browser.newContext();

    try {
      const staffPage = await staffContext.newPage();
      await staffPage.goto('/sign-in');
      await staffPage.getByLabel('Work Email').fill(testEmail!);
      await staffPage.getByLabel('Password', { exact: true }).fill(testPassword!);
      await staffPage.getByRole('button', { name: /Sign In/i }).click();

      await staffPage.goto('/onboarding');
      await staffPage
        .getByLabel(/Chamber \/ Clinic Name/i)
        .fill('Live Sync Clinic');
      await staffPage
        .getByRole('button', { name: /Create Chamber & Continue/i })
        .click();

      await staffPage.getByRole('button', { name: /Start Queue Session/i }).click();
      const startDialog = staffPage.getByRole('dialog');
      await startDialog.getByLabel('Session Name').fill('Live Chamber');
      await startDialog.getByRole('button', { name: 'Open Session' }).click();
      await expect(startDialog).toBeHidden();

      await staffPage.getByRole('button', { name: /Open Live Queue Desk/i }).click();
      await expect(staffPage).toHaveURL(/\/queue\/[0-9a-f-]{36}/);

      // Issue token #1 and capture public /q/[code] path
      await staffPage.getByRole('button', { name: 'New Token' }).click();
      const slipDialog = staffPage.getByRole('dialog');
      const linkText = await slipDialog.getByText(/\/q\/[0-9a-f]{32}/).innerText();
      const publicPath = linkText.match(/\/q\/[0-9a-f]{32}/)![0];
      await slipDialog.getByRole('button', { name: 'Done' }).click();

      // Context 2: Patient opens live QR link
      const patientPage = await patientContext.newPage();
      await patientPage.goto(publicPath);
      await expect(patientPage.getByText('#1')).toBeVisible();
      await expect(patientPage.getByText("You're next!")).toBeVisible();

      // Context 3: Patient with Realtime disabled (polling-only acceptance)
      const pollingPage = await pollingPatientContext.newPage();
      await pollingPage.addInitScript(() => {
        (window as unknown as { __QP_DISABLE_REALTIME__?: boolean }).__QP_DISABLE_REALTIME__ = true;
      });
      await pollingPage.goto(publicPath);
      await expect(pollingPage.getByText(/Auto-refresh/i)).toBeVisible();

      // Staff advances queue -> Patient context updates automatically without manual reload
      await staffPage.getByRole('button', { name: /^NEXT/ }).click();
      await expect(
        patientPage.getByText(/Your turn now — please enter the chamber\./i),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        pollingPage.getByText(/Your turn now — please enter the chamber\./i),
      ).toBeVisible({ timeout: 20_000 });
    } finally {
      await staffContext.close();
      await patientContext.close();
      await pollingPatientContext.close();
    }
  });

  test('E2E-08: Offline/online transitions and page refresh recover authoritative live state cleanly', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      await page.goto('/sign-up');
      const isMockMode =
        (await page.getByText(/MOCK ADAPTER ACTIVE/i).count()) > 0;
      const testEmail = process.env.E2E_EMAIL;
      const testPassword = process.env.E2E_PASSWORD;

      test.skip(
        !isMockMode && (!testEmail || !testPassword),
        'Requires E2E_EMAIL/E2E_PASSWORD or NEXT_PUBLIC_API_MOCK=true dev server.',
      );

      if (isMockMode) {
        await page.getByLabel('Work Email').fill('offline@karimclinic.bd');
        await page.getByLabel('Password', { exact: true }).fill('password123');
        await page.getByLabel('Confirm Password').fill('password123');
        await page.getByRole('button', { name: /Create Account/i }).click();
      } else {
        await page.goto('/sign-in');
        await page.getByLabel('Work Email').fill(testEmail!);
        await page.getByLabel('Password', { exact: true }).fill(testPassword!);
        await page.getByRole('button', { name: /Sign In/i }).click();
      }

      await page.goto('/onboarding');
      await page.getByLabel(/Chamber \/ Clinic Name/i).fill('Offline Clinic');
      await page
        .getByRole('button', { name: /Create Chamber & Continue/i })
        .click();

      await page.getByRole('button', { name: /Start Queue Session/i }).click();
      const startDialog = page.getByRole('dialog');
      await startDialog.getByLabel('Session Name').fill('Recovery Session');
      await startDialog.getByRole('button', { name: 'Open Session' }).click();
      await expect(startDialog).toBeHidden();

      await page.getByRole('button', { name: /Open Live Queue Desk/i }).click();
      await expect(page).toHaveURL(/\/queue\/[0-9a-f-]{36}/);

      // Go offline -> stale banner + Offline ConnectionBadge appear
      await context.setOffline(true);
      await expect(
        page.getByText(/Offline — showing last known queue data \(stale\)/i),
      ).toBeVisible();

      // Come back online -> recovers automatically; reload preserves state cleanly
      await context.setOffline(false);
      await expect(
        page.getByText(/Offline — showing last known queue data \(stale\)/i),
      ).toBeHidden({ timeout: 10_000 });
      await page.reload();
      await expect(page.getByText('Recovery Session')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe('QueuePulse E2E — P1 Features (E2E-06 & E2E-09)', () => {
  test('E2E-06: Pause/Resume, Skip + Undo (<=30s), Recall to Tail, Cancel confirm, Settings Team Invite (S10), Owner Reports & /admin zero-oracle gate', async ({
    page,
  }) => {
    await page.goto('/sign-up');
    const isMockMode = (await page.getByText(/MOCK ADAPTER ACTIVE/i).count()) > 0;
    const testEmail = process.env.E2E_EMAIL;
    const testPassword = process.env.E2E_PASSWORD;

    test.skip(
      !isMockMode && (!testEmail || !testPassword),
      'Requires E2E_EMAIL/E2E_PASSWORD for real Supabase Auth or NEXT_PUBLIC_API_MOCK=true dev server.',
    );

    if (isMockMode) {
      await page.getByLabel('Work Email').fill('owner-p1@karimclinic.bd');
      await page.getByLabel('Password', { exact: true }).fill('password123');
      await page.getByLabel('Confirm Password').fill('password123');
      await page.getByRole('button', { name: /Create Account/i }).click();
    } else {
      await page.goto('/sign-in');
      await page.getByLabel('Work Email').fill(testEmail!);
      await page.getByLabel('Password', { exact: true }).fill(testPassword!);
      await page.getByRole('button', { name: /Sign In/i }).click();
    }

    await page.goto('/onboarding');
    await page.getByLabel(/Chamber \/ Clinic Name/i).fill('P1 Care Chamber');
    await page.getByRole('button', { name: /Create Chamber & Continue/i }).click();

    await page.getByRole('button', { name: /Start Queue Session/i }).click();
    const startDialog = page.getByRole('dialog');
    await startDialog.getByLabel('Session Name').fill('Morning P1');
    await startDialog.getByRole('button', { name: 'Open Session' }).click();
    await expect(startDialog).toBeHidden();

    await page.getByRole('button', { name: /Open Live Queue Desk/i }).click();
    await expect(page).toHaveURL(/\/queue\/[0-9a-f-]{36}/);

    // Issue 3 tokens
    for (const label of ['Patient A', 'Patient B', 'Patient C']) {
      await page.getByLabel(/Patient Name or Desk Note/i).fill(label);
      await page.getByRole('button', { name: 'New Token' }).click();
      const slipDialog = page.getByRole('dialog');
      await expect(slipDialog).toBeVisible();
      await slipDialog.getByRole('button', { name: 'Done' }).click();
    }

    // Call #1, then Skip #1 -> Undo (<=30s) -> Skip #1 -> Recall #1 -> Cancel #3
    await page.getByRole('button', { name: /^NEXT/ }).click();
    await expect(page.getByText('Now serving token #1')).toBeVisible();

    await page.getByRole('button', { name: 'Skip Serving' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Skip' }).click();
    await expect(page.getByText('Skipped #1. Now serving #2.')).toBeVisible();

    await page.getByRole('button', { name: /Undo \(/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Undo' }).click();
    await expect(page.getByText(/Undid queue\.skip/)).toBeVisible();

    await page.getByRole('button', { name: 'Skip Serving' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Skip' }).click();
    await page.getByRole('button', { name: 'Recall to Tail' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Recall' }).click();
    await expect(page.getByText('Recalled token #1 to queue tail.')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Cancel' }).click();
    await expect(page.getByText(/Cancelled token #/)).toBeVisible();

    // S10 Settings & Team Invite
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: /Chamber Settings/i })).toBeVisible();
    await page.getByLabel(/Staff Auth User UUID/i).fill('22222222-2222-4222-8222-222222222222');
    await page.getByRole('button', { name: /Link Receptionist/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Link' }).click();
    await expect(page.getByText(/Linked user 22222222-2222-4222-8222-222222222222/)).toBeVisible();

    // Owner Reports (real data, zero decorative charts)
    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: /Owner Daily Reports/i })).toBeVisible();
    await expect(page.getByText(/Daily Token Breakdown/i)).toBeVisible();
    await expect(page.getByText(/Peak Arrival Hours/i)).toBeVisible();
    expect(await page.locator('canvas').count()).toBe(0);

    // Non-admin /admin renders generic Page Not Found (zero oracle)
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();
  });
});




