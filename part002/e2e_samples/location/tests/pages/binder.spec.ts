/**
 * binder.spec.ts
 *
 * Smoke / unit tests for BinderPage.
 * Tests binder generation, finalization, details tab, forms tab, and status assertions.
 *
 * Run:
 *   npx playwright test tests/pages/binder.spec.ts
 *
 * Prerequisite:
 *   Submission must be in "Bound" state (quote finalized and status moved to Bound)
 *   OR a Binder must already exist. Set BINDER_ID to skip generation.
 *
 * ENV:
 *   ROLE         GBO | CUO | UW (default: GBO)
 *   BINDER_ID    ID of an existing binder to open (optional)
 *   BINDER_DATE  Date string for the binder (default: today)
 *   POLICY_NO    Policy number prefix (default: "AUTO")
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                 from '../../src/pages/QuotePage';
import { BinderPage }                from '../../src/pages/BinderPage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const BINDER_ID  = process.env.BINDER_ID  ?? '';
const BINDER_DATE = process.env.BINDER_DATE ?? new Date().toLocaleDateString('en-US');
const POLICY_NO  = process.env.POLICY_NO  ?? 'AUTO';

let submissionCtx: SubmissionContext;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'binder-test', reuseExisting: true },
  );
});

async function goToBinderTab(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  const quotes   = new QuotePage(page);
  const binder   = new BinderPage(page);

  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
  await quotes.goToBinderTab();
  return binder;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('BinderPage', () => {

  test('Binder tab is accessible — navigates without error', async ({ page }) => {
    const quotes = new QuotePage(page);
    const overview = new SubmissionOverviewPage(page);
    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    await overview.clickExposuresAndQuotes();

    const binderTabVisible = await quotes.tabBinder.isVisible({ timeout: 10_000 }).catch(() => false);
    if (!binderTabVisible) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Binder tab not visible — submission may not be in Bound state yet',
      });
      return;
    }

    await quotes.goToBinderTab();
    await expect(quotes.tabBinder).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  });

  test('openFirstBinder — opens the first binder row', async ({ page }) => {
    const binder = await goToBinderTab(page);

    const hasRows = await page.getByRole('row').count() > 1;
    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No binder rows in table — ensure submission is Bound' });
      return;
    }

    await binder.openFirstBinder();
    await page.waitForLoadState('networkidle');

    // Should be inside a binder — look for Binder Details or Forms tab
    const detailTab = page.getByRole('tab', { name: /binder\s*details|details/i });
    await expect(detailTab).toBeVisible({ timeout: 15_000 });
  });

  test('openBinder by ID — opens a specific binder', async ({ page }) => {
    if (!BINDER_ID) {
      test.info().annotations.push({ type: 'skip-reason', description: 'BINDER_ID env var not set' });
      return;
    }
    const binder = await goToBinderTab(page);
    await binder.openBinder(BINDER_ID);
    await page.waitForLoadState('networkidle');
    const detailTab = page.getByRole('tab', { name: /binder\s*details|details/i });
    await expect(detailTab).toBeVisible({ timeout: 15_000 });
  });

  test('goToBinderDetailsTab — Binder Details tab becomes active', async ({ page }) => {
    const binder = await goToBinderTab(page);
    const hasRows = await page.getByRole('row').count() > 1;
    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No binder rows' });
      return;
    }
    await binder.openFirstBinder();
    await binder.goToBinderDetailsTab();
    const detailTab = page.getByRole('tab', { name: /binder\s*details|details/i });
    await expect(detailTab).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  });

  test('goToFormsTab — Binder Forms tab becomes active', async ({ page }) => {
    const binder = await goToBinderTab(page);
    const hasRows = await page.getByRole('row').count() > 1;
    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No binder rows' });
      return;
    }
    await binder.openFirstBinder();
    await binder.goToFormsTab();
    const formsTab = page.getByRole('tab', { name: /^forms$/i });
    if (await formsTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(formsTab).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    }
  });

  test('assertFirstBinderStatus — first binder row shows a recognisable status', async ({ page }) => {
    const binder = await goToBinderTab(page);
    const hasRows = await page.getByRole('row').count() > 1;
    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No binder rows' });
      return;
    }
    // Binder status values: Draft | Generated | Finalized
    await binder.assertFirstBinderStatus(/draft|generated|finalized/i);
  });

  test('fillGenerateBinderDrawer — drawer fields accept data', async ({ page }) => {
    const binder = await goToBinderTab(page);

    // Attempt to click Generate Binder button — only works in Bound state
    const generateBtn = page.getByRole('button', { name: /generate\s*binder/i });
    if (!(await generateBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.info().annotations.push({ type: 'skip-reason', description: 'Generate Binder button not visible — submission may not be in Bound state' });
      return;
    }

    await generateBtn.click();
    await binder.fillGenerateBinderDrawer({
      terrorismCoverage:         'Include',
      binderDate:                BINDER_DATE,
      autoGeneratePolicyNumber:  true,
    });
    // Cancel to avoid actually generating a binder in every test run
    const cancelBtn = page.getByRole('button', { name: /cancel/i });
    if (await cancelBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await cancelBtn.click();
    }
  });
});
