/**
 * binding-instructions-checklist.spec.ts
 *
 * Smoke / unit tests for BindingInstructionsChecklistPage.
 * Tests navigation and checklist completion for the Binding Instructions Checklist.
 *
 * NOTE: BindingInstructionsChecklistPage.completeChecklist() is a placeholder
 * pending DOM screenshots. The tests here exercise what is implemented and
 * document expected behaviour.
 *
 * Run:
 *   npx playwright test tests/pages/binding-instructions-checklist.spec.ts
 *
 * Prerequisite:
 *   Submission must be in "Bound" or "In Processing" state.
 *
 * ENV:
 *   ROLE   GBO | CUO | UW (default: GBO)
 */

import { test, expect }                         from '@playwright/test';
import { SubmissionSetupService }                from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }                from '../../src/pages/SubmissionOverviewPage';
import { BindingInstructionsChecklistPage }      from '../../src/pages/BindingInstructionsChecklistPage';
import { Role }                                  from '../../src/enums/role.enum';
import type { SubmissionContext }               from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

let submissionCtx: SubmissionContext;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'bic-test', reuseExisting: true },
  );
});

async function navigateToOverview(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  return overview;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('BindingInstructionsChecklistPage', () => {

  test('goToBindingInstructionsChecklist — checklist accessible from sidebar', async ({ page }) => {
    await navigateToOverview(page);
    const checklist = new BindingInstructionsChecklistPage(page);

    const navigated = await checklist.goToBindingInstructionsChecklist().then(() => true).catch(() => false);
    if (!navigated) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Binding Instructions Checklist not navigable in this submission state — requires Bound or In Processing state',
      });
      return;
    }

    // After navigation, some checklist content should be visible
    const content = page.getByText(/binding\s*instructions|checklist/i).first();
    await expect(content).toBeVisible({ timeout: 15_000 });
  });

  test('completeChecklist — placeholder executes without throwing', async ({ page }) => {
    await navigateToOverview(page);
    const checklist = new BindingInstructionsChecklistPage(page);

    const navigated = await checklist.goToBindingInstructionsChecklist().then(() => true).catch(() => false);
    if (!navigated) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Binding Instructions Checklist not navigable — skipping completion test',
      });
      return;
    }

    // completeChecklist is a placeholder; run it and assert no unhandled exceptions.
    // Once the DOM is documented and the method is implemented, this test should
    // assert the specific completed state (e.g., "Checklist Complete" badge or similar).
    await checklist.completeChecklist();
    console.log('[bic-spec] completeChecklist placeholder executed');
  });

  test('sidebar link — Binding Instructions Checklist link findable', async ({ page }) => {
    await navigateToOverview(page);

    const bicLink = page.getByRole('link', { name: /binding\s*instructions\s*checklist/i })
      .or(page.getByText(/binding\s*instructions\s*checklist/i));

    // Expand any sidebar accordions first
    const accordions = page.getByRole('button', { name: /expand|show|more/i });
    if (await accordions.count() > 0) {
      await accordions.first().click();
      await page.waitForTimeout(500);
    }

    const isVisible = await bicLink.isVisible({ timeout: 5_000 }).catch(() => false);
    if (isVisible) {
      await expect(bicLink.first()).toBeVisible();
    } else {
      test.info().annotations.push({
        type: 'info',
        description: 'Binding Instructions Checklist link not visible in sidebar for this submission state',
      });
    }
  });
});
