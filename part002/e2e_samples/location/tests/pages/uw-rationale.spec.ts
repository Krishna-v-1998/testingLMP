/**
 * uw-rationale.spec.ts
 *
 * Smoke / unit tests for UWRationalePage.
 * Tests fill, save, and assertion methods for the Underwriter Rationale section.
 *
 * Run:
 *   npx playwright test tests/pages/uw-rationale.spec.ts
 *
 * ENV:
 *   ROLE         GBO | CUO | UW (default: GBO)
 *   UW_TEXT      Text to fill in UW rationale (default: "Automated UW Rationale Test")
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { UWRationalePage }           from '../../src/pages/UWRationalePage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const UW_TEXT = process.env.UW_TEXT ?? 'Automated UW Rationale Test';

let submissionCtx: SubmissionContext;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'uw-rationale-test', reuseExisting: true },
  );
});

async function goToUWRationale(page: import('@playwright/test').Page) {
  const overview    = new SubmissionOverviewPage(page);
  const uwRationale = new UWRationalePage(page);

  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await uwRationale.goToUWRationale();
  return uwRationale;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('UWRationalePage', () => {

  test('goToUWRationale — UW Rationale section loads', async ({ page }) => {
    await goToUWRationale(page);
    // The UW rationale text area or section header should be visible
    const indicator = page.getByLabel(/underwriter\s*rationale|uw\s*rationale/i)
      .or(page.getByRole('textbox').first());
    await expect(indicator).toBeVisible({ timeout: 15_000 });
  });

  test('fillUWRationale — text area accepts the configured text', async ({ page }) => {
    const uwRationale = await goToUWRationale(page);
    await uwRationale.fillUWRationale(UW_TEXT);

    const textArea = page.getByLabel(/underwriter\s*rationale|uw\s*rationale/i)
      .or(page.getByRole('textbox').first());
    if (await textArea.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(textArea).toContainText(UW_TEXT, { timeout: 10_000 });
    }
  });

  test('save — save completes without error', async ({ page }) => {
    const uwRationale = await goToUWRationale(page);
    await uwRationale.fillUWRationale(UW_TEXT);
    await uwRationale.save();

    const errorMsg = page.getByRole('alert').filter({ hasText: /error|invalid/i });
    await expect(errorMsg).toHaveCount(0, { timeout: 10_000 });
  });

  test('goFillAndSave — convenience method fills and saves in one call', async ({ page }) => {
    const uwRationale = await goToUWRationale(page);
    await uwRationale.goFillAndSave(UW_TEXT);

    // Should survive without an error
    const errorMsg = page.getByRole('alert').filter({ hasText: /error|invalid/i });
    await expect(errorMsg).toHaveCount(0, { timeout: 10_000 });
  });

  test('assertUWRationaleValue — saved text matches expected value', async ({ page }) => {
    const uwRationale = await goToUWRationale(page);
    await uwRationale.goFillAndSave(UW_TEXT);
    await page.waitForLoadState('networkidle');
    await uwRationale.assertUWRationaleValue(UW_TEXT);
  });

  test('assertUWRationaleNotEmpty — after filling, field is not empty', async ({ page }) => {
    const uwRationale = await goToUWRationale(page);
    await uwRationale.goFillAndSave(UW_TEXT);
    await page.waitForLoadState('networkidle');
    // Reload page to simulate a fresh session asserting on saved state
    await page.reload();
    await uwRationale.goToUWRationale();
    await uwRationale.assertUWRationaleNotEmpty();
  });
});
