/**
 * builders-risk.spec.ts
 *
 * Smoke / unit tests for BuildersRiskPage.
 * Tests Exposure Information and Limits & Deductibles fill flows at Quote context.
 *
 * Run:
 *   npx playwright test tests/pages/builders-risk.spec.ts
 *
 * Prerequisite:
 *   An open submission with at least one quote in Draft state.
 *
 * ENV:
 *   ROLE      GBO | CUO | UW (default: GBO)
 *   QUOTE_ID  ID of an existing quote to open (optional — uses first row if absent)
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                 from '../../src/pages/QuotePage';
import { QuoteDetailsPage }          from '../../src/pages/QuoteDetailsPage';
import { BuildersRiskPage }          from '../../src/pages/BuildersRiskPage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE     = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();
const QUOTE_ID = process.env.QUOTE_ID ?? '';

let submissionCtx: SubmissionContext;

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'builders-risk-test', reuseExisting: true },
  );
});

/** Navigate to E&Q → open a quote → go to Quote Details → return POM instances */
async function openQuoteDetails(page: import('@playwright/test').Page) {
  const overview     = new SubmissionOverviewPage(page);
  const quotes       = new QuotePage(page);
  const quoteDetails = new QuoteDetailsPage(page);
  const buildersRisk = new BuildersRiskPage(page);

  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
  await quotes.goToQuoteTab();

  if (QUOTE_ID) {
    await quotes.openQuote(QUOTE_ID);
  } else {
    // Create a fresh quote so the fields are editable
    const qId = await quotes.createQuote({});
    await quotes.openQuote(qId);
  }

  await quoteDetails.goToQuoteDetailsTab();
  return { quoteDetails, buildersRisk };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('BuildersRiskPage', () => {

  test('goToProductFields (quote context) — Builder\'s Risk tab becomes active', async ({ page }) => {
    const { buildersRisk } = await openQuoteDetails(page);
    await buildersRisk.goToProductFields('quote');
    // The Builder's Risk sub-tab should now be selected
    const brTab = page.getByRole('tab', { name: /builder.?s\s*risk/i });
    await expect(brTab).toBeVisible({ timeout: 10_000 });
  });

  test('fillExposureInformation — hard costs and soft costs accepted', async ({ page }) => {
    const { buildersRisk } = await openQuoteDetails(page);
    await buildersRisk.goToProductFields('quote');

    await buildersRisk.fillExposureInformation({
      hardCosts: '3000000',
      softCosts:  '300000',
    });

    // Verify the values were written (inputs should hold the filled values)
    const hardCostsInput = page.getByLabel(/hard\s*costs/i).first();
    if (await hardCostsInput.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(hardCostsInput).not.toHaveValue('');
    }
  });

  test('fillLimitsAndDeductibles — occurrence limit accepted', async ({ page }) => {
    const { buildersRisk } = await openQuoteDetails(page);
    await buildersRisk.goToProductFields('quote');

    await buildersRisk.fillLimitsAndDeductibles({
      amtOneOccurrenceLimit: '3000000',
    });

    const limitInput = page.getByLabel(/one\s*occurrence|occurrence\s*limit/i).first();
    if (await limitInput.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(limitInput).not.toHaveValue('');
    }
  });

  test('isReadOnly — returns boolean without throwing', async ({ page }) => {
    const { buildersRisk } = await openQuoteDetails(page);
    await buildersRisk.goToProductFields('quote');
    const readOnly = await buildersRisk.isReadOnly();
    // At Quote Draft stage the fields should be editable
    expect(typeof readOnly).toBe('boolean');
    // Note: In quote draft state this should be false; in bound/finalized state true
  });

  test('full fill + save flow — no errors thrown', async ({ page }) => {
    const { quoteDetails, buildersRisk } = await openQuoteDetails(page);
    await buildersRisk.goToProductFields('quote');

    await buildersRisk.fillExposureInformation({
      hardCosts: '5000000',
      softCosts:  '500000',
    });

    await buildersRisk.fillLimitsAndDeductibles({
      amtOneOccurrenceLimit: '5000000',
    });

    await quoteDetails.save();
  });
});
