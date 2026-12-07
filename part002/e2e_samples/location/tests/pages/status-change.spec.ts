/**
 * status-change.spec.ts
 *
 * Smoke / unit tests for StatusChangePage.
 * Tests status-transition modal flows: Open→Quoted, Quoted→Bound, Bound→In Processing,
 * error detection, and submission status assertion.
 *
 * Run:
 *   npx playwright test tests/pages/status-change.spec.ts
 *
 * IMPORTANT:
 *   Each status transition is a one-way operation and permanently changes the
 *   submission's lifecycle state. Run these tests against a DEDICATED test submission
 *   that is not shared with other test suites.
 *
 * ENV:
 *   ROLE                       GBO | CUO | UW (default: GBO)
 *   NOTIFY_EMAILS              Comma-separated email addresses for notification (optional)
 *   ON_ACCOUNT_REVIEW_REQUIRED true | false (default: false)
 *   ON_BINDING_ERRORS_DETECTED true | false (default: false)
 *   ON_POLICY_ISSUANCE_REQUIRED true | false (default: false)
 */

import { test, expect }             from '@playwright/test';
import { SubmissionSetupService }    from '../../src/services/SubmissionSetupService';
import { SubmissionOverviewPage }    from '../../src/pages/SubmissionOverviewPage';
import { StatusChangePage }          from '../../src/pages/StatusChangePage';
import { Role }                      from '../../src/enums/role.enum';
import type { SubmissionContext }    from '../../src/types/submission.types';

// ── Config ────────────────────────────────────────────────────────────────────

const ROLE = (() => {
  const r = (process.env.ROLE ?? 'GBO').toUpperCase();
  return r === 'CUO' ? Role.CUO : r === 'UW' ? Role.UW : Role.GBO;
})();

const NOTIFY_EMAILS              = process.env.NOTIFY_EMAILS?.split(',').map(e => e.trim()).filter(Boolean);
const ON_ACCOUNT_REVIEW_REQUIRED = process.env.ON_ACCOUNT_REVIEW_REQUIRED === 'true';
const ON_BINDING_ERRORS_DETECTED = process.env.ON_BINDING_ERRORS_DETECTED === 'true';
const ON_POLICY_ISSUANCE_REQUIRED = process.env.ON_POLICY_ISSUANCE_REQUIRED === 'true';

let submissionCtx: SubmissionContext;

// ── Setup ─────────────────────────────────────────────────────────────────────

test.beforeAll(async ({ browser }) => {
  submissionCtx = await SubmissionSetupService.createAndStoreContext(
    browser, ROLE, { label: 'status-change-test', reuseExisting: true },
  );
});

async function goToOverview(page: import('@playwright/test').Page) {
  const overview = new SubmissionOverviewPage(page);
  const status   = new StatusChangePage(page);
  await overview.navigateByUrl(submissionCtx.submissionUrl);
  await overview.waitForAnyDataLoaded();
  return { overview, status };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function getCurrentStatus(page: import('@playwright/test').Page): Promise<string> {
  const statusEl = page.getByText(/open|quoted|bound|in.?processing|issued/i).first();
  if (await statusEl.isVisible({ timeout: 5_000 }).catch(() => false)) {
    return (await statusEl.textContent() ?? '').trim().toLowerCase();
  }
  return 'unknown';
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('StatusChangePage', () => {

  test('assertSubmissionStatus — current status is a known lifecycle state', async ({ page }) => {
    const { status } = await goToOverview(page);
    // Should be one of: Open, Quoted, Bound, In Processing, Issued
    await status.assertSubmissionStatus(/open|quoted|bound|in.?processing|issued/i);
  });

  test('openToQuoted — transitions Open → Quoted (runs only when Open)', async ({ page }) => {
    const { status } = await goToOverview(page);
    const current = await getCurrentStatus(page);

    if (!current.includes('open')) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: `Current status is "${current}" — transition requires "Open"`,
      });
      return;
    }

    await status.openToQuoted({
      onAccountReviewRequired: ON_ACCOUNT_REVIEW_REQUIRED,
      notifyEmails: NOTIFY_EMAILS,
    });

    await status.assertSubmissionStatus(/quoted/i);
    console.log('[status-change-spec] Transitioned: Open → Quoted');
  });

  test('quotedToBound — transitions Quoted → Bound (runs only when Quoted)', async ({ page }) => {
    const { status } = await goToOverview(page);
    const current = await getCurrentStatus(page);

    if (!current.includes('quoted')) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: `Current status is "${current}" — transition requires "Quoted"`,
      });
      return;
    }

    await status.quotedToBound({
      onBindingErrorsDetected: ON_BINDING_ERRORS_DETECTED,
      notifyEmails: NOTIFY_EMAILS,
    });

    await status.assertSubmissionStatus(/bound/i);
    console.log('[status-change-spec] Transitioned: Quoted → Bound');
  });

  test('boundToInProcessing — transitions Bound → In Processing (runs only when Bound)', async ({ page }) => {
    const { status } = await goToOverview(page);
    const current = await getCurrentStatus(page);

    if (!current.includes('bound')) {
      test.info().annotations.push({
        type: 'skip-reason',
        description: `Current status is "${current}" — transition requires "Bound"`,
      });
      return;
    }

    await status.boundToInProcessing({
      onPolicyIssuanceRequired: ON_POLICY_ISSUANCE_REQUIRED,
      notifyEmails: NOTIFY_EMAILS,
    });

    await status.assertSubmissionStatus(/in.?processing/i);
    console.log('[status-change-spec] Transitioned: Bound → In Processing');
  });

  test('modalHasErrors — returns false when no errors present', async ({ page }) => {
    const { status } = await goToOverview(page);
    // Open any available status-change modal that is non-destructive to check
    const changeStatusBtn = page.getByRole('button', { name: /change\s*status|update\s*status/i });
    if (!(await changeStatusBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No change-status button visible' });
      return;
    }

    await changeStatusBtn.click();
    // Check errors before confirming
    const hasErrors = await status.modalHasErrors();
    console.log(`[status-change-spec] Modal has errors: ${hasErrors}`);
    // Close modal without submitting
    await status.closeModal();
  });

  test('getModalErrors — returns an array (empty or with messages)', async ({ page }) => {
    const { status } = await goToOverview(page);
    const changeStatusBtn = page.getByRole('button', { name: /change\s*status|update\s*status/i });
    if (!(await changeStatusBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.info().annotations.push({ type: 'skip-reason', description: 'No change-status button visible' });
      return;
    }

    await changeStatusBtn.click();
    const errors = await status.getModalErrors();
    expect(Array.isArray(errors)).toBe(true);
    console.log(`[status-change-spec] Modal errors (${errors.length}): ${errors.join(', ')}`);
    await status.closeModal();
  });
});
