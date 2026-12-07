/**
 * quote.spec.ts
 *
 * Smoke / unit tests for QuotePage.
 * Tests the Exposures & Quotes → Quote tab: Add New, createQuote, openQuote,
 * tab switching, status assertions.
 *
 * Run:
 *   npx playwright test tests/pages/quote.spec.ts
 *
 * ENV:
 *   ROLE             GBO | CUO | UW (default: GBO)
 *   PRODUCT          Product name (default: Builders Risk) — optional
 *   SUB_SEGMENT      Sub-segment   (default: Inland) — optional
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                 from '../../src/pages/QuotePage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const PRODUCT     = process.env.PRODUCT     ?? 'Builders Risk';
const SUB_SEGMENT = process.env.SUB_SEGMENT ?? 'Inland';

let submissionCtx: SubmissionContext;
let createdQuoteId: string;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'quote-test', reuseExisting: true },
  );
});

async function goToQuoteTab(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
  const quotes = new QuotePage(page);
  await quotes.goToQuoteTab();
  return quotes;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('QuotePage', () => {

  test('goToQuoteTab — Quote tab is active after click', async ({ page }) => {
    const quotes = await goToQuoteTab(page);
    await expect(quotes.tabQuote).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  });

  test('createQuote — returns a non-empty quote ID', async ({ page }) => {
    const quotes = await goToQuoteTab(page);
    createdQuoteId = await quotes.createQuote({});
    expect(createdQuoteId.trim().length, 'Quote ID should not be empty').toBeGreaterThan(0);
    console.log(`[quote-spec] Created quoteId: ${createdQuoteId}`);
  });

  test('createQuote with product — quote appears in list', async ({ page }) => {
    const quotes = await goToQuoteTab(page);
    // Create with explicit product when env is set; otherwise use default
    const id = await quotes.createQuote({ product: PRODUCT });
    expect(id.trim().length).toBeGreaterThan(0);
    // The new row should be visible
    await expect(quotes.firstQuoteRow).toBeVisible();
  });

  test('openQuote — opens the quote row by ID', async ({ page }) => {
    // Uses the ID from the createQuote test; falls back to firstQuoteRow
    const quotes = await goToQuoteTab(page);
    const id = createdQuoteId || '';
    if (id) {
      await quotes.openQuote(id);
    } else {
      await quotes.firstQuoteRow.click();
    }
    await page.waitForLoadState('networkidle');
    // Should have navigated into quote detail — expect some detail tab
    const detailTab = page.getByRole('tab', { name: /quote\s*details|details/i });
    await expect(detailTab).toBeVisible({ timeout: 15_000 });
  });

  test('goToBinderTab — Binder tab visible and clickable', async ({ page }) => {
    const quotes = await goToQuoteTab(page);
    // Binder tab appears after a quote is generated/finalized
    if (await quotes.tabBinder.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await quotes.goToBinderTab();
      await expect(quotes.tabBinder).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    } else {
      test.info().annotations.push({ type: 'skip-reason', description: 'Binder tab not yet visible (quote not finalized)' });
    }
  });

  test('goToPolicyTab — Policy tab visible and clickable', async ({ page }) => {
    const quotes = await goToQuoteTab(page);
    if (await quotes.tabPolicy.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await quotes.goToPolicyTab();
      await expect(quotes.tabPolicy).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    } else {
      test.info().annotations.push({ type: 'skip-reason', description: 'Policy tab not yet visible (binder not finalized)' });
    }
  });

  test('assertFirstQuoteStatus — first row has a recognisable status', async ({ page }) => {
    const quotes = await goToQuoteTab(page);
    // Status is one of: Draft, Generated, Finalized
    const statusCell = quotes.firstQuoteRow.getByText(/draft|generated|finalized/i).first();
    await expect(statusCell).toBeVisible({ timeout: 15_000 });
  });
});
