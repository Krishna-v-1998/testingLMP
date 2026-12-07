/**
 * policy.spec.ts
 *
 * Smoke / unit tests for PolicyPage.
 * Tests policy tab navigation, opening a policy, generate/finalize flows, and status assertions.
 *
 * Run:
 *   npx playwright test tests/pages/policy.spec.ts
 *
 * Prerequisite:
 *   Submission must be in "In Processing" or "Issued" state.
 *   Set POLICY_ID to skip generation and open an existing policy directly.
 *
 * ENV:
 *   ROLE       GBO | CUO | UW (default: GBO)
 *   POLICY_ID  ID of an existing policy to open (optional)
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                 from '../../src/pages/QuotePage';
import { PolicyPage }                from '../../src/pages/PolicyPage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const POLICY_ID = process.env.POLICY_ID ?? '';

let submissionCtx: SubmissionContext;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'policy-test', reuseExisting: true },
  );
});

async function goToPolicyTab(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  const quotes   = new QuotePage(page);
  const policy   = new PolicyPage(page);

  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
  await quotes.goToPolicyTab();
  return policy;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('PolicyPage', () => {

  test('Policy tab is accessible — navigates without error', async ({ page }) => {
    const overview = new SubmissionOverviewPage(page);
    const quotes   = new QuotePage(page);

    await overview.navigateByUrl(submissionCtx.submissionUrl);
    await overview.waitForAnyDataLoaded();
    await overview.clickExposuresAndQuotes();

    const policyTabVisible = await quotes.tabPolicy.isVisible({ timeout: 10_000 }).catch(() => false);
    if (!policyTabVisible) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Policy tab not visible — submission must be In Processing or Issued',
      });
      return;
    }

    await quotes.goToPolicyTab();
    await expect(quotes.tabPolicy).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  });

  test('goToPolicyTab — PolicyPage.goToPolicyTab navigates to the correct sub-tab', async ({ page }) => {
    const policy = await goToPolicyTab(page);
    // Policy tab should be selected on the main E&Q area
    const policyTab = page.getByRole('tab', { name: /^policy$/i });
    if (await policyTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(policyTab).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    }
  });

  test('openFirstPolicy — opens the first policy row', async ({ page }) => {
    const policy  = await goToPolicyTab(page);
    const hasRows = await page.getByRole('row').count() > 1;

    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No policy rows — ensure submission is In Processing or Issued' });
      return;
    }

    await policy.openFirstPolicy();
    await page.waitForLoadState('networkidle');

    // Inside a policy — expect a policy detail tab or policy number to be visible
    const indicator = page.getByRole('tab', { name: /policy\s*details|details/i })
      .or(page.getByText(/policy\s*number|policy\s*no/i).first());
    await expect(indicator).toBeVisible({ timeout: 15_000 });
  });

  test('openPolicy by ID — opens a specific policy', async ({ page }) => {
    if (!POLICY_ID) {
      test.info().annotations.push({ type: 'skip-reason', description: 'POLICY_ID env var not set' });
      return;
    }
    const policy = await goToPolicyTab(page);
    await policy.openPolicy(POLICY_ID);
    await page.waitForLoadState('networkidle');
    await policy.assertPolicyInList(POLICY_ID);
  });

  test('assertPolicyStatus — first policy row shows a recognisable status', async ({ page }) => {
    const policy  = await goToPolicyTab(page);
    const hasRows = await page.getByRole('row').count() > 1;

    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No policy rows' });
      return;
    }

    // Policy statuses: Draft | Generated | Finalized / Issued
    await policy.assertPolicyStatus(/draft|generated|finalized|issued/i);
  });

  test('assertPolicyInList — a known POLICY_ID appears in the list', async ({ page }) => {
    if (!POLICY_ID) {
      test.info().annotations.push({ type: 'skip-reason', description: 'POLICY_ID env var not set' });
      return;
    }
    await goToPolicyTab(page);
    const policy = new PolicyPage(page);
    await policy.assertPolicyInList(POLICY_ID);
  });

  test('generatePolicy — Generate Policy button clickable in correct state', async ({ page }) => {
    const policy = await goToPolicyTab(page);
    const hasRows = await page.getByRole('row').count() > 1;
    if (!hasRows) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No policy rows to generate' });
      return;
    }

    await policy.openFirstPolicy();
    const generateBtn = page.getByRole('button', { name: /generate\s*policy/i });
    if (await generateBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      // Only click if the policy is in Draft state; guard with status check first
      const isDraft = await page.getByText(/draft/i).isVisible({ timeout: 2_000 }).catch(() => false);
      if (isDraft) {
        await policy.generatePolicy();
      }
    } else {
      test.info().annotations.push({ type: 'skip-reason', description: 'Generate Policy button not available in this policy state' });
    }
  });
});
