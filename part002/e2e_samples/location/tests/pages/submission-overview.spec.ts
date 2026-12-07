/**
 * submission-overview.spec.ts
 *
 * Smoke / unit tests for SubmissionOverviewPage.
 *
 * Run:
 *   npx playwright test tests/pages/submission-overview.spec.ts
 *
 * ENV:
 *   SUBMISSION_URL   Direct URL to an existing submission (required when no context file exists)
 *   SUBMISSION_ID    Submission ID matching the URL
 *   ROLE             GBO | CUO | UW (default: GBO)
 */

import { test, expect }                from '@playwright/test';
import { SubmissionSetupService }       from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }       from '../../src/pages/SubmissionOverviewPage';
import { Role }                         from '../../src/enums/role.enum';
import type { SubmissionContext }       from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

let submissionCtx: SubmissionContext;

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'overview-test', reuseExisting: true },
  );
});

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('SubmissionOverviewPage', () => {

  test('navigates to submission URL and loads page', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    await expect(page).toHaveURL(new RegExp(submissionCtx.submissionId));
  });

  test('waitForDataLoaded — no named-insured arg completes without error', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForDataLoaded(); // no specific name — just waits for networkidle
  });

  test('assertStatus — status text visible on overview page', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    // Status must be one of the lifecycle states
    const statusEl = page.getByText(/open|quoted|bound|in.?processing|issued/i).first();
    await expect(statusEl).toBeVisible({ timeout: 15_000 });
  });

  test('assertTopBarMatchesSubmissionData — submissionId visible in top bar', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    await overview.assertTopBarMatchesSubmissionData({
      submissionNumber: submissionCtx.submissionId,
    });
  });

  test('clickExposuresAndQuotes — navigates to E&Q section', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    await overview.clickExposuresAndQuotes();
    // Verify we landed on E&Q — a Quote tab or a Quote table row should be visible
    const quoteTab = page.getByRole('tab', { name: /quote/i })
      .or(page.getByText(/quote|binder|policy/i).first());
    await expect(quoteTab).toBeVisible({ timeout: 15_000 });
  });

  test('clickBrokerInformationTab — broker information section loads', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    // May not exist in all submission states — guard before asserting
    const brokerLink = page.getByRole('tab', { name: /broker\s*information/i })
      .or(page.getByRole('link', { name: /broker\s*information/i }));
    if (await brokerLink.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await overview.clickBrokerInformationTab();
      await expect(
        page.getByText(/commission|broker\s*note/i).first(),
      ).toBeVisible({ timeout: 10_000 });
    } else {
      test.info().annotations.push({ type: 'skip-reason', description: 'Broker Information tab not visible in current state' });
    }
  });

  test('clickGeneralInformation — general information section loads', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    const genLink = page.getByRole('link', { name: /general\s*information/i })
      .or(page.getByText(/general\s*information/i).first());
    if (await genLink.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await overview.clickGeneralInformation();
      await page.waitForLoadState('networkidle');
    } else {
      test.info().annotations.push({ type: 'skip-reason', description: 'General Information link not visible' });
    }
  });
});
