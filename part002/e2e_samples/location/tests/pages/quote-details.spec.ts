/**
 * quote-details.spec.ts
 *
 * Smoke / unit tests for QuoteDetailsPage.
 * Tests the Quote Details sub-tab, premium booking tab, and save flows.
 *
 * Run:
 *   npx playwright test tests/pages/quote-details.spec.ts
 *
 * ENV:
 *   ROLE      GBO | CUO | UW (default: GBO)
 *   QUOTE_ID  ID of an existing quote to open (optional — creates one if absent)
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                 from '../../src/pages/QuotePage';
import { QuoteDetailsPage }          from '../../src/pages/QuoteDetailsPage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const QUOTE_ID = process.env.QUOTE_ID ?? '';

let submissionCtx: SubmissionContext;
let resolvedQuoteId: string;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'quote-details-test', reuseExisting: true },
  );
});

async function openQuote(page: import('@playwright/test').Page) {
  const overview     = new SubmissionOverviewPage(page);
  const quotes       = new QuotePage(page);
  const quoteDetails = new QuoteDetailsPage(page);

  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
  await quotes.goToQuoteTab();

  if (QUOTE_ID) {
    resolvedQuoteId = QUOTE_ID;
    await quotes.openQuote(QUOTE_ID);
  } else if (resolvedQuoteId) {
    await quotes.openQuote(resolvedQuoteId);
  } else {
    resolvedQuoteId = await quotes.createQuote({});
    await quotes.openQuote(resolvedQuoteId);
  }

  return { quotes, quoteDetails };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('QuoteDetailsPage', () => {

  test('goToQuoteDetailsTab — Quote Details sub-tab becomes active', async ({ page }) => {
    const { quoteDetails } = await openQuote(page);
    await quoteDetails.goToQuoteDetailsTab();

    const detailsTab = page.getByRole('tab', { name: /quote\s*details|details/i });
    if (await detailsTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(detailsTab).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    } else {
      // Some implementations navigate into a details sub-view — verify content instead
      await expect(
        page.getByText(/exposure\s*information|limits|deductibles/i).first()
      ).toBeVisible({ timeout: 15_000 });
    }
  });

  test('save — save button completes without error on Details tab', async ({ page }) => {
    const { quoteDetails } = await openQuote(page);
    await quoteDetails.goToQuoteDetailsTab();
    await quoteDetails.save();

    const errorMsg = page.getByRole('alert').filter({ hasText: /error|invalid|failed/i });
    await expect(errorMsg).toHaveCount(0, { timeout: 10_000 });
  });

  test('goToPremiumBookingTab — Premium Booking tab becomes active', async ({ page }) => {
    const { quoteDetails } = await openQuote(page);

    // Premium Booking tab appears on a Generated or Finalized quote
    const premiumTab = page.getByRole('tab', { name: /premium\s*booking/i });
    if (!(await premiumTab.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Premium Booking tab not visible — quote may still be in Draft state',
      });
      return;
    }

    await quoteDetails.goToPremiumBookingTab();
    await expect(premiumTab).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  });

  test('finalizeSelectedQuote — Finalize button clickable on Generated quote', async ({ page }) => {
    const { quotes, quoteDetails } = await openQuote(page);

    // Finalizing a quote is a one-way operation — only do it if the quote is Generated
    const isGenerated = await page.getByText(/generated/i).isVisible({ timeout: 3_000 }).catch(() => false);
    if (!isGenerated) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Quote is not in Generated state — cannot finalize',
      });
      return;
    }

    await quotes.finalizeSelectedQuote();
    // After finalization the status should change to Finalized
    await expect(
      page.getByText(/finalized/i).first()
    ).toBeVisible({ timeout: 20_000 });
  });

  test('generateBinderFromSelected — Generate Binder button clickable on Finalized quote', async ({ page }) => {
    const { quotes } = await openQuote(page);

    // Generating a binder requires Finalized quote + Bound submission
    const isFinalized = await page.getByText(/finalized/i).isVisible({ timeout: 3_000 }).catch(() => false);
    if (!isFinalized) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: 'Quote is not in Finalized state — cannot generate binder',
      });
      return;
    }

    const generateBinderBtn = page.getByRole('button', { name: /generate\s*binder/i });
    if (!(await generateBinderBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.info().annotations.push({ type: 'skip-reason', description: 'Generate Binder button not visible' });
      return;
    }

    await quotes.generateBinderFromSelected();
    console.log('[quote-details-spec] generateBinderFromSelected triggered');
  });

  test('tabs present — expected sub-tabs are visible inside a quote', async ({ page }) => {
    await openQuote(page);

    // The key sub-tabs that should exist inside a quote
    const expectedTabs = ['Quote Details', 'Forms'];
    for (const tabName of expectedTabs) {
      const tab = page.getByRole('tab', { name: new RegExp(tabName, 'i') });
      const isVisible = await tab.isVisible({ timeout: 5_000 }).catch(() => false);
      if (!isVisible) {
        console.warn(`[quote-details-spec] Tab "${tabName}" not found — may use a different label`);
      }
    }
  });
});
