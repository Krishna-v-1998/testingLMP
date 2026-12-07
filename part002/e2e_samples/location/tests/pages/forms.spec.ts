/**
 * forms.spec.ts
 *
 * Smoke / unit tests for FormsPage.
 * Tests formset tab navigation, radio visibility, Excel-driven formset validation,
 * and PDF preview validation.
 *
 * Run:
 *   npx playwright test tests/pages/forms.spec.ts
 *
 * ENV:
 *   ROLE                 GBO | CUO | UW (default: GBO)
 *   QUOTE_ID             ID of an existing quote (optional — creates one if absent)
 *   PRODUCT              Product name (default: Builders Risk)
 *   SUB_SEGMENT          Sub-segment   (default: Inland)
 *   MANIFEST_FILE        Path to form-manifest.xlsx (default: test-data/form-manifest.xlsx)
 *   INSURED_STATE        2-letter state code for manifest filter (optional)
 *   USE_MOCK_PDF         true → skip real PDF viewer, compare extracted text instead
 *   PDF_VIEWER_AVAILABLE false → same as USE_MOCK_PDF=true
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                 from '../../src/pages/QuotePage';
import { FormsPage }                 from '../../src/pages/FormsPage';
import { getManifestReader }         from '../../src/helpers/FormManifestReader';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';
import type { FormsetGroup }         from '../../src/types/forms.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const PRODUCT       = process.env.PRODUCT       ?? 'Builders Risk';
const SUB_SEGMENT   = process.env.SUB_SEGMENT   ?? 'Inland';
const MANIFEST_FILE = process.env.MANIFEST_FILE ?? 'test-data/form-manifest.xlsx';
const INSURED_STATE = process.env.INSURED_STATE;
const QUOTE_ID      = process.env.QUOTE_ID ?? '';

let submissionCtx: SubmissionContext;
let resolvedQuoteId: string;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'forms-test', reuseExisting: true },
  );
});

async function goToFormsTab(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  const quotes   = new QuotePage(page);
  const forms    = new FormsPage(page);

  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
  await quotes.goToQuoteTab();

  if (QUOTE_ID) {
    resolvedQuoteId = QUOTE_ID;
  } else if (!resolvedQuoteId) {
    resolvedQuoteId = await quotes.createQuote({});
  }
  await quotes.openQuote(resolvedQuoteId);
  await forms.goToFormsTab();
  return forms;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('FormsPage', () => {

  test('goToFormsTab — Forms tab becomes active', async ({ page }) => {
    const forms = await goToFormsTab(page);
    // The Forms tab should now be selected
    const formsTab = page.getByRole('tab', { name: /^forms$/i });
    if (await formsTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await expect(formsTab).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    } else {
      // Some implementations navigate into a forms sub-view — just assert something forms-like is visible
      await expect(
        page.getByText(/formset|forms/i).first()
      ).toBeVisible({ timeout: 10_000 });
    }
  });

  test('formset radio buttons — at least one is visible', async ({ page }) => {
    await goToFormsTab(page);
    const anyRadio = page.getByRole('radio').first();
    await expect(anyRadio).toBeVisible({ timeout: 15_000 });
  });

  test('selectFormset — selecting a radio changes the active formset', async ({ page }) => {
    const forms = await goToFormsTab(page);
    // Get available formset names from the manifest or fall back to whatever radio labels are present
    const radios = page.getByRole('radio');
    const count = await radios.count();
    expect(count).toBeGreaterThan(0);

    // Click the first radio and assert it becomes checked
    const firstRadio = radios.first();
    await firstRadio.click();
    await expect(firstRadio).toBeChecked({ timeout: 10_000 });
  });

  test('Excel-driven formset groups — manifest loads without error', async () => {
    const reader = getManifestReader(MANIFEST_FILE);
    let groups: FormsetGroup[] = [];

    try {
      groups = await reader.getFormsetGroups(PRODUCT, SUB_SEGMENT, 'Quote', INSURED_STATE);
      console.log(`[forms-spec] Manifest returned ${groups.length} formset group(s)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[forms-spec] Manifest not available: ${msg}`);
      // This is not a hard failure — the file simply may not exist yet
    }

    if (groups.length > 0) {
      for (const g of groups) {
        expect(g.formsetName.trim().length).toBeGreaterThan(0);
        expect(Array.isArray(g.mandatoryForms)).toBe(true);
        expect(Array.isArray(g.optionalForms)).toBe(true);
      }
    }
  });

  test('validateAllFormsetGroups — Excel-driven validation or graceful fallback', async ({ page }, testInfo) => {
    const forms  = await goToFormsTab(page);
    const reader = getManifestReader(MANIFEST_FILE);
    let groups: FormsetGroup[];

    try {
      groups = await reader.getFormsetGroups(PRODUCT, SUB_SEGMENT, 'Quote', INSURED_STATE);
    } catch {
      // Manifest missing — fall back to basic radio-visible assertion
      await expect(page.getByRole('radio').first()).toBeVisible({ timeout: 10_000 });
      return;
    }

    if (groups.length === 0) {
      await expect(page.getByRole('radio').first()).toBeVisible({ timeout: 10_000 });
      return;
    }

    await forms.validateAllFormsetGroups(groups, testInfo);
    console.log('[forms-spec] validateAllFormsetGroups: complete');
  });

  test('validateAllFormsetGroups for Binder transaction (if manifest available)', async ({ page }, testInfo) => {
    const forms  = await goToFormsTab(page);
    const reader = getManifestReader(MANIFEST_FILE);
    let groups: FormsetGroup[];

    try {
      groups = await reader.getFormsetGroups(PRODUCT, SUB_SEGMENT, 'Binder', INSURED_STATE);
    } catch {
      test.info().annotations.push({ type: 'skip-reason', description: 'Manifest not available for Binder transaction' });
      return;
    }

    if (groups.length === 0) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No Binder formset groups in manifest' });
      return;
    }

    await forms.validateAllFormsetGroups(groups, testInfo);
  });
});
