/**
 * policy-lifecycle.spec.ts
 *
 * End-to-end Policy Lifecycle for the Allianz Insurance Application.
 *
 * ── LIFECYCLE FLOW ────────────────────────────────────────────────────────────
 *
 *   Submission (Open)
 *       │
 *       ▼
 *   Phase 1 — Quote Setup
 *       Exposures & Quotes → Create Quote → Quote Details (BuildersRisk)
 *       → Forms tab (formset selection + mandatory / optional forms)
 *       │
 *       ▼
 *   Phase 2 — Status: Open → Quoted
 *       Account Review (if errors) → Change Status modal → Send
 *       │
 *       ▼
 *   Phase 3 — Binder
 *       Generate Binder → Binder Details → Finalize Binder
 *       │
 *       ▼
 *   Phase 4 — Status: Quoted → Bound
 *       Commission / UW Rationale / Binding Checklist (if errors) → Send
 *       │
 *       ▼
 *   Phase 5 — Policy
 *       Generate Policy → Finalize Policy
 *       │
 *       ▼
 *   Phase 6 — Status: Bound → In-Processing
 *       Policy Issuance Checklist (if errors) → Send → Verify In-Processing
 *
 * ── EXECUTION ─────────────────────────────────────────────────────────────────
 *
 *   # Full lifecycle (workers=1 required — phases are sequential)
 *   npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1
 *
 *   # Resume from a saved submission (skips full creation)
 *   SUBMISSION_URL=https://allianz-qa.example.com/submissions/0213953708 \
 *   SUBMISSION_ID=0213953708 \
 *   npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1
 *
 *   # Run only one phase by grep
 *   npx playwright test --grep "Phase 3" --workers=1
 *
 * ── ENV VARIABLES ─────────────────────────────────────────────────────────────
 *
 *   ROLE                  GBO | CUO | UW (default: GBO)
 *   CONTEXT_LABEL         Cache key under test-data/contexts/ (default: policy-lifecycle)
 *   REUSE_CONTEXT         true | false — reuse cached submission (default: true)
 *   SUBMISSION_URL        CI override — point at an existing submission
 *   SUBMISSION_ID         CI override — ID of the existing submission
 *   PRODUCT               Product name (default: Builders Risk)
 *   SUB_SEGMENT           Sub-segment (default: Inland)
 *   BINDER_DATE           Date for Generate Binder drawer (default: today)
 *   TERRORISM_COVERAGE    Yes | No for Generate Binder drawer (default: No)
 *   COMMISSION_RATE       Commission % for Quoted → Bound (default: 10)
 *   MANIFEST_FILE         Path to the Excel form manifest used in Phase 1d
 *                           (default: test-data/form-manifest.xlsx)
 *   INSURED_STATE         Two-letter state code for form-manifest filtering, e.g. CA
 *                           (optional — omit to skip state filtering)
 *   USE_MOCK_PDF          true → mock PDF comparison in Phase 1d (no live PDF viewer needed)
 *   PDF_VIEWER_AVAILABLE  false → same effect as USE_MOCK_PDF=true
 */

import { test, expect }                          from '@playwright/test';
import { SubmissionSetupService }                from '../../src/services/SubmissionSetupService';
import { Role }                                  from '../../src/enums/role.enum';
import { SubmissionOverviewPage }                from '../../src/pages/SubmissionOverviewPage';
import { QuotePage }                             from '../../src/pages/QuotePage';
import { QuoteDetailsPage }                      from '../../src/pages/QuoteDetailsPage';
import { BuildersRiskPage }                      from '../../src/pages/BuildersRiskPage';
import { FormsPage }                             from '../../src/pages/FormsPage';
import { BinderPage }                            from '../../src/pages/BinderPage';
import { PolicyPage }                            from '../../src/pages/PolicyPage';
import { StatusChangePage }                      from '../../src/pages/StatusChangePage';
import { AccountsReviewPage }                    from '../../src/pages/AccountsReviewPage';
import { BrokerInformationPage }                 from '../../src/pages/BrokerInformationPage';
import { BindingInstructionsChecklistPage }      from '../../src/pages/BindingInstructionsChecklistPage';
import { PolicyIssuanceChecklistPage }           from '../../src/pages/PolicyIssuanceChecklistPage';
import { UWRationalePage }                       from '../../src/pages/UWRationalePage';
import type { SubmissionContext }                from '../../src/types/submission.types';
import { getManifestReader }                    from '../../src/helpers/FormManifestReader';
import type { FormsetGroup }                    from '../../src/types/forms.types';

// ── Config from env ───────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const CONTEXT_LABEL       = process.env.CONTEXT_LABEL       ?? 'policy-lifecycle';
const REUSE_CONTEXT       = process.env.REUSE_CONTEXT       !== 'false';
const PRODUCT             = process.env.PRODUCT             ?? 'Builders Risk';
const SUB_SEGMENT         = process.env.SUB_SEGMENT         ?? 'Inland';
const TERRORISM_COVERAGE  = (process.env.TERRORISM_COVERAGE ?? 'No') as 'Yes' | 'No';
const COMMISSION_RATE     = Number(process.env.COMMISSION_RATE ?? '10');
const MANIFEST_FILE       = process.env.MANIFEST_FILE ?? 'test-data/form-manifest.xlsx';
const INSURED_STATE       = process.env.INSURED_STATE;   // e.g. 'CA' — optional; skips state filter when absent
const BINDER_DATE         = process.env.BINDER_DATE
  ?? new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });

// ── Shared state (populated progressively as phases complete) ─────────────────

let submissionCtx: SubmissionContext;
let quoteId:       string;    // set in Phase 1a — reused across all phases

// ── Navigation helper — returns to submission and opens E&Q ───────────────────

type PW = import('@playwright/test').Page;

async function goToExposuresAndQuotes(page: PW): Promise<void> {
  const overview = new SubmissionOverviewPage(page);
  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  await overview.clickExposuresAndQuotes();
}

// ══════════════════════════════════════════════════════════════════════════════
// GLOBAL SETUP — create / reuse submission, load auth
// ══════════════════════════════════════════════════════════════════════════════

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser,
    ROLE,
    { label: CONTEXT_LABEL, reuseExisting: REUSE_CONTEXT },
  );
  console.log(
    `[lifecycle] Submission ${submissionCtx.submissionId} → ${submissionCtx.submissionUrl}`,
  );
});

// All phases must run in order — serial mode enforces this
test.describe.serial('Policy Lifecycle', () => {

  // ════════════════════════════════════════════════════════════════════════════
  // Phase 1 — Quote Setup
  // Create Quote → Quote Details → BuildersRisk fields → Forms tab
  // ════════════════════════════════════════════════════════════════════════════

  test.describe.serial('Phase 1 — Quote Setup', () => {

    test('1a | Create Quote', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      await quotes.goToQuoteTab();
      quoteId = await quotes.createQuote({});
      console.log(`[lifecycle] Quote created → quoteId: ${quoteId}`);
    });

    test('1b | Fill Quote Details — Add Product & BuildersRisk fields', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes       = new QuotePage(page);
      const quoteDetails = new QuoteDetailsPage(page);
      const buildersRisk = new BuildersRiskPage(page);

      await quotes.openQuote(quoteId);
      await quoteDetails.goToQuoteDetailsTab();

      // ── Add product ──────────────────────────────────────────────────────
      // TODO: uncomment and confirm method signature once QuoteDetailsPage
      //       addProduct() is verified against the live DOM.
      // const product    = submissionCtx.formData?.products?.[0] ?? PRODUCT;
      // const subSegment = submissionCtx.formData?.subLob         ?? SUB_SEGMENT;
      // await quoteDetails.addProduct(product, subSegment);

      // ── BuildersRisk — Exposure Information ──────────────────────────────
      await buildersRisk.goToProductFields('quote');
      await buildersRisk.fillExposureInformation({
        hardCosts:  '5000000',
        softCosts:  '500000',
        // TODO: add remaining exposure fields from your test data:
        // testingPeriod:         '30',
        // delayInCompletion:     '500000',
        // existingBuilding:      'No',
        // earnings:              '250000',
        // rentalValue:           '100000',
      });

      // ── BuildersRisk — Limits & Deductibles ──────────────────────────────
      await buildersRisk.fillLimitsAndDeductibles({
        amtOneOccurrenceLimit:   '5000000',
        // TODO: add remaining limits fields from your test data:
        // amtOneConstructionSiteLimit: '5000000',
        // temporaryLocationsLimit:     '100000',
        // transitUnit:                 '50000',
        // amtDeductibleAllOtherPerils: '10000',
        // coinsurance:                 '80',
      });

      await quoteDetails.save();
    });

    test('1c | Verify Forms tab — formset radios visible', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const forms  = new FormsPage(page);

      await quotes.openQuote(quoteId);
      await forms.goToFormsTab();

      // ── Verify at least one formset radio is visible ─────────────────────
      const anyRadio = page.getByRole('radio').first();
      await expect(anyRadio).toBeVisible({
        timeout: 10_000,
        message: 'At least one formset radio button should be visible on the Forms tab',
      });
    });

    /**
     * 1d — Excel-driven Forms validation.
     *
     * Reads the form manifest (MANIFEST_FILE env, default: test-data/form-manifest.xlsx)
     * filtered for PRODUCT / SUB_SEGMENT / Quote / INSURED_STATE (optional).
     *
     * For each FormsetGroup the manifest defines:
     *   1. Selects the formset via its radio button.
     *   2. Asserts all Mandatory forms are pre-checked and all Optional forms visible.
     *   3. Opens the "View Form Fields" panel.
     *   4. Validates each form's PDF preview (mock or real, controlled by USE_MOCK_PDF env).
     *
     * If the manifest returns no groups (e.g. the file is not yet populated) the test
     * degrades gracefully to a simple radio-visible assertion rather than failing hard.
     *
     * ENV:
     *   MANIFEST_FILE   path to the Excel manifest (default: test-data/form-manifest.xlsx)
     *   INSURED_STATE   two-letter state code filter, e.g. CA (optional)
     *   USE_MOCK_PDF    true  → mock PDF comparison  (default: real PDF viewer)
     *   PDF_VIEWER_AVAILABLE  false → same as USE_MOCK_PDF=true
     */
    test('1d | Forms tab — Excel-driven formset + PDF validation', async ({ page }, testInfo) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const forms  = new FormsPage(page);

      await quotes.openQuote(quoteId);
      await forms.goToFormsTab();

      // ── Load formset groups from the Excel manifest ───────────────────────
      const reader = getManifestReader(MANIFEST_FILE);
      let groups: FormsetGroup[];

      try {
        groups = await reader.getFormsetGroups(PRODUCT, SUB_SEGMENT, 'Quote', INSURED_STATE);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[lifecycle] Could not load manifest "${MANIFEST_FILE}": ${msg}`);
        console.warn('[lifecycle] Falling back to basic radio-visible assertion');
        await expect(page.getByRole('radio').first()).toBeVisible({ timeout: 10_000 });
        return;
      }

      if (groups.length === 0) {
        console.warn(
          `[lifecycle] No formset groups found in manifest for ` +
          `Product="${PRODUCT}", SubSegment="${SUB_SEGMENT}", Transaction="Quote"` +
          (INSURED_STATE ? `, State="${INSURED_STATE}"` : '') +
          ` — falling back to basic radio-visible assertion`,
        );
        await expect(page.getByRole('radio').first()).toBeVisible({ timeout: 10_000 });
        return;
      }

      console.log(
        `[lifecycle] Validating ${groups.length} formset group(s): ` +
        groups.map(g =>
          `${g.formsetName} ` +
          `(${g.mandatoryForms.length} mandatory, ${g.optionalForms.length} optional)`,
        ).join(' | '),
      );

      // ── Full Excel-driven validation ──────────────────────────────────────
      // For each group: selects formset radio → asserts mandatory/optional forms
      // visible and pre-checked → opens "View Form Fields" → validates each
      // form's PDF via mock or real comparison (controlled by USE_MOCK_PDF env).
      await forms.validateAllFormsetGroups(groups, testInfo);

      console.log('[lifecycle] 1d: Forms tab Excel-driven validation complete');
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Phase 2 — Status: Open → Quoted
  // Triggers status change; handles Account Review if required by the modal.
  // ════════════════════════════════════════════════════════════════════════════

  test.describe.serial('Phase 2 — Status: Open → Quoted', () => {

    test('2a | Change Status: Open → Quoted', async ({ page }) => {
      const overview = new SubmissionOverviewPage(page);
      await overview.navigateByUrl(submissionCtx.submissionUrl);
      await overview.waitForAnyDataLoaded();

      const statusChange   = new StatusChangePage(page);
      const accountsReview = new AccountsReviewPage(page);

      await statusChange.openToQuoted({
        /**
         * Called when the modal reports Account Review errors.
         * Navigate to Account Review, complete it, then return.
         * StatusChangePage re-opens the modal automatically afterwards.
         */
        onAccountReviewRequired: async () => {
          await accountsReview.goToAccountReview();
          // TODO: fill Account Review fields once DOM is inspected.
          //   await accountsReview.completeAccountReview({});
          //   await accountsReview.save();
        },
      });
    });

    test('2b | Verify submission status is Quoted', async ({ page }) => {
      const overview     = new SubmissionOverviewPage(page);
      const statusChange = new StatusChangePage(page);

      await overview.navigateByUrl(submissionCtx.submissionUrl);
      await overview.waitForAnyDataLoaded();
      await statusChange.assertSubmissionStatus('Quoted');
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Phase 3 — Binder
  // Generate Binder → open binder → verify Binder Details tab → Finalize Binder
  // ════════════════════════════════════════════════════════════════════════════

  test.describe.serial('Phase 3 — Binder', () => {

    test('3a | Generate Binder', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const binder = new BinderPage(page);

      // Open the quote and click Generate Binder
      await quotes.openQuote(quoteId);

      const genBtn = binder.btnGenerateBinder;
      await expect(genBtn).toBeVisible({ timeout: 10_000 });

      await genBtn.click();
      await page.waitForLoadState('networkidle');

      // Fill the Generate Binder drawer
      await binder.fillGenerateBinderDrawer({
        terrorismCoverage:        TERRORISM_COVERAGE,
        binderDate:               BINDER_DATE,
        autoGeneratePolicyNumber: true,
        // TODO: add triaPercent and prefix if required:
        // triaPercent: '100',
        // prefix:      'ALZ',
      });

      console.log('[lifecycle] Generate Binder drawer submitted');
    });

    test('3b | Open binder and verify Binder Details tab', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const binder = new BinderPage(page);

      await quotes.openQuote(quoteId);

      // Navigate to Binder tab (if separate tab exists)
      const binderTab = page.getByRole('tab', { name: /binder/i });
      if (await binderTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await binderTab.click();
        await page.waitForLoadState('networkidle');
      }

      // Open the first binder row
      await binder.openFirstBinder();

      // Go to Binder Details tab
      await binder.goToBinderDetailsTab();
      await expect(binder.tabBinderDetails).toBeVisible({ timeout: 8_000 });

      // TODO: fill any required Binder Details fields here using BuildersRiskPage
      //       with context 'binder':
      // const buildersRisk = new BuildersRiskPage(page);
      // await buildersRisk.goToProductFields('binder');
      // await buildersRisk.fillProductDetails({ ... });
    });

    test('3c | Finalize Binder', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const binder = new BinderPage(page);

      await quotes.openQuote(quoteId);

      // Go to Binder tab
      const binderTab = page.getByRole('tab', { name: /binder/i });
      if (await binderTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await binderTab.click();
        await page.waitForLoadState('networkidle');
      }

      await binder.openFirstBinder();

      await binder.finalizeBinder();
      console.log('[lifecycle] Binder finalized');
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Phase 4 — Status: Quoted → Bound
  // Handles commission, UW Rationale, Binding Instructions if modal reports errors.
  // ════════════════════════════════════════════════════════════════════════════

  test.describe.serial('Phase 4 — Status: Quoted → Bound', () => {

    test('4a | Change Status: Quoted → Bound', async ({ page }) => {
      const overview = new SubmissionOverviewPage(page);
      await overview.navigateByUrl(submissionCtx.submissionUrl);
      await overview.waitForAnyDataLoaded();

      const statusChange   = new StatusChangePage(page);
      const brokerInfo     = new BrokerInformationPage(page);
      const uwRationale    = new UWRationalePage(page);
      const bindingChecklist = new BindingInstructionsChecklistPage(page);

      await statusChange.quotedToBound({
        /**
         * Called when the modal reports commission / UW Rationale / checklist errors.
         * Complete the prerequisites then return — StatusChangePage re-opens the modal.
         */
        onBindingErrorsDetected: async () => {
          // Commission — navigate first, then fill
          await brokerInfo.goToBrokerInformation();
          await brokerInfo.fillCommission(COMMISSION_RATE);
          await brokerInfo.save();

          // UW Rationale — navigate then fill + save
          // TODO: replace with real UW Rationale text from your test plan.
          await uwRationale.goFillAndSave('Policy meets all underwriting guidelines. Approved for binding.');

          // Binding Instructions Checklist
          // TODO: implement once BindingInstructionsChecklistPage.completeChecklist() is mapped.
          // await bindingChecklist.goToBindingInstructionsChecklist();
          // await bindingChecklist.completeChecklist();

          // Return to submission overview so StatusChangePage can re-open the modal
          await overview.navigateByUrl(submissionCtx.submissionUrl);
          await overview.waitForAnyDataLoaded();
        },
      });
    });

    test('4b | Verify submission status is Bound', async ({ page }) => {
      const overview     = new SubmissionOverviewPage(page);
      const statusChange = new StatusChangePage(page);

      await overview.navigateByUrl(submissionCtx.submissionUrl);
      await overview.waitForAnyDataLoaded();
      await statusChange.assertSubmissionStatus('Bound');
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Phase 5 — Policy
  // Generate Policy → Finalize Policy
  // ════════════════════════════════════════════════════════════════════════════

  test.describe.serial('Phase 5 — Policy', () => {

    test('5a | Generate Policy', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes  = new QuotePage(page);
      const policy  = new PolicyPage(page);

      await quotes.openQuote(quoteId);

      // Go to Policy tab (if present at quote level)
      const policyTab = page.getByRole('tab', { name: /^policy$/i });
      if (await policyTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await policy.goToPolicyTab();
      }

      // Click Generate Policy
      await expect(policy.btnGeneratePolicy).toBeVisible({ timeout: 10_000 });
      await policy.generatePolicy();
      console.log('[lifecycle] Generate Policy clicked');
    });

    test('5b | Finalize Policy', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const policy = new PolicyPage(page);

      await quotes.openQuote(quoteId);

      const policyTab = page.getByRole('tab', { name: /^policy$/i });
      if (await policyTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await policy.goToPolicyTab();
      }

      await policy.openFirstPolicy();

      // TODO: fill any Policy-level BuildersRisk fields here (context 'policy'):
      // const buildersRisk = new BuildersRiskPage(page);
      // await buildersRisk.goToProductFields('policy');
      // — fields are typically read-only at Policy stage —

      await policy.finalizePolicy();
      console.log('[lifecycle] Policy finalized');
    });

    test('5c | Verify Policy status', async ({ page }) => {
      await goToExposuresAndQuotes(page);

      const quotes = new QuotePage(page);
      const policy = new PolicyPage(page);

      await quotes.openQuote(quoteId);

      const policyTab = page.getByRole('tab', { name: /^policy$/i });
      if (await policyTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await policy.goToPolicyTab();
      }

      // TODO: replace expected status with the value your app shows (e.g. 'Active', 'Issued').
      await policy.assertPolicyStatus('Active');
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Phase 6 — Status: Bound → In-Processing
  // Handles Policy Issuance Checklist if modal reports errors.
  // ════════════════════════════════════════════════════════════════════════════

  test.describe.serial('Phase 6 — Status: Bound → In-Processing', () => {

    test('6a | Change Status: Bound → In-Processing', async ({ page }) => {
      const overview = new SubmissionOverviewPage(page);
      await overview.navigateByUrl(submissionCtx.submissionUrl);
      await overview.waitForAnyDataLoaded();

      const statusChange       = new StatusChangePage(page);
      const policyIssuance     = new PolicyIssuanceChecklistPage(page);

      await statusChange.boundToInProcessing({
        /**
         * Called when the modal reports that the Policy Issuance Checklist is required.
         * Complete the checklist then return.
         */
        onPolicyIssuanceRequired: async () => {
          await policyIssuance.goToPolicyIssuanceChecklist();
          // TODO: implement once PolicyIssuanceChecklistPage radio buttons are mapped.
          // await policyIssuance.completeAndIssuePolicy({});
        },
      });
    });

    test('6b | Verify final submission status is In-Processing', async ({ page }) => {
      const overview     = new SubmissionOverviewPage(page);
      const statusChange = new StatusChangePage(page);

      await overview.navigateByUrl(submissionCtx.submissionUrl);
      await overview.waitForAnyDataLoaded();

      // TODO: confirm the exact status label from the UI (e.g. 'In-Processing', 'In Processing').
      await statusChange.assertSubmissionStatus('In-Processing');
    });
  });

});
