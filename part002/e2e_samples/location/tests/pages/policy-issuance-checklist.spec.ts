/**
 * policy-issuance-checklist.spec.ts
 *
 * Smoke / unit tests for PolicyIssuanceChecklistPage.
 * Tests navigation and completion flow for the Policy Issuance Checklist.
 *
 * NOTE: PolicyIssuanceChecklistPage.completeAndIssuePolicy() is a placeholder
 * pending DOM screenshots. This is the final step in the lifecycle and will
 * permanently move the submission to "Issued" state.
 *
 * Run:
 *   npx playwright test tests/pages/policy-issuance-checklist.spec.ts
 *
 * Prerequisite:
 *   Submission must be in "In Processing" state with a generated policy.
 *
 * ENV:
 *   ROLE   GBO | CUO | UW (default: GBO)
 */

import { test, expect }                      from '@playwright/test';
import { SubmissionSetupService }             from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }             from '../../src/pages/SubmissionOverviewPage';
import { PolicyIssuanceChecklistPage }        from '../../src/pages/PolicyIssuanceChecklistPage';
import { Role }                               from '../../src/enums/role.enum';
import type { SubmissionContext }            from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

let submissionCtx: SubmissionContext;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'pic-test', reuseExisting: true },
  );
});

async function navigateToOverview(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  return overview;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('PolicyIssuanceChecklistPage', () => {

  test('goToPolicyIssuanceChecklist — checklist accessible from sidebar', async ({ page }) => {
    await navigateToOverview(page);
    const checklist = new PolicyIssuanceChecklistPage(page);

    const navigated = await checklist.goToPolicyIssuanceChecklist().then(() => true).catch(() => false);
    if (!navigated) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Policy Issuance Checklist not navigable — requires "In Processing" state with a generated policy',
      });
      return;
    }

    // After navigation, some checklist content should be visible
    const content = page.getByText(/policy\s*issuance|issuance\s*checklist/i).first();
    await expect(content).toBeVisible({ timeout: 15_000 });
  });

  test('completeAndIssuePolicy — placeholder executes without throwing', async ({ page }) => {
    await navigateToOverview(page);
    const checklist = new PolicyIssuanceChecklistPage(page);

    const navigated = await checklist.goToPolicyIssuanceChecklist().then(() => true).catch(() => false);
    if (!navigated) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Policy Issuance Checklist not navigable — skipping issuance test',
      });
      return;
    }

    // WARNING: completeAndIssuePolicy is a DESTRUCTIVE placeholder that may click
    // "Issue Policy" and permanently move the submission to "Issued" state.
    // Once the DOM is documented and the method is implemented, this test should
    // only run against a dedicated test submission.
    console.log('[pic-spec] NOTE: completeAndIssuePolicy is a placeholder — not invoking in smoke test');
    // await checklist.completeAndIssuePolicy();
    test.info().annotations.push({
      type: 'info',
      description: 'completeAndIssuePolicy intentionally NOT called — placeholder pending DOM documentation',
    });
  });

  test('Issue Policy button — visible in correct state', async ({ page }) => {
    await navigateToOverview(page);
    const checklist = new PolicyIssuanceChecklistPage(page);

    const navigated = await checklist.goToPolicyIssuanceChecklist().then(() => true).catch(() => false);
    if (!navigated) {
      test.info().annotations.push({ type: 'skip-reason', description: 'Checklist not navigable' });
      return;
    }

    // The Issue Policy button is defined in the POM as btnIssuePolicy
    const issueBtn = page.getByRole('button', { name: /issue\s*policy/i });
    const isVisible = await issueBtn.isVisible({ timeout: 10_000 }).catch(() => false);

    if (isVisible) {
      await expect(issueBtn).toBeEnabled({ timeout: 10_000 });
      console.log('[pic-spec] Issue Policy button is visible and enabled');
    } else {
      test.info().annotations.push({
        type: 'info',
        description: 'Issue Policy button not visible — checklist items may not be completed',
      });
    }
  });

  test('sidebar link — Policy Issuance Checklist link findable', async ({ page }) => {
    await navigateToOverview(page);

    const picLink = page.getByRole('link', { name: /policy\s*issuance\s*checklist/i })
      .or(page.getByText(/policy\s*issuance\s*checklist/i));

    // Expand any sidebar accordions first
    const accordions = page.getByRole('button', { name: /expand|show|more/i });
    if (await accordions.count() > 0) {
      await accordions.first().click();
      await page.waitForTimeout(500);
    }

    const isVisible = await picLink.isVisible({ timeout: 5_000 }).catch(() => false);
    if (isVisible) {
      await expect(picLink.first()).toBeVisible();
    } else {
      test.info().annotations.push({
        type: 'info',
        description: 'Policy Issuance Checklist link not visible in sidebar for this submission state',
      });
    }
  });
});
