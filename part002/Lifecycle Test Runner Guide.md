Test Guide Policy Lifecycle · Playwright

Overview

[How to Run](#how-to-run) [What Gets Executed](#what-runs) [Lifecycle Flow](#lifecycle-flow)

Lifecycle Spec

[Phase 1 · Quote](#phase1) [Phase 2 · Broker & UW](#phase2) [Phase 3 · Status → Quoted](#phase3) [Phase 4 · Binder](#phase4) [Phase 5 · Policy](#phase5) [Phase 6 · Policy Issue](#phase6)

Page Specs

[All Page Specs](#page-specs) [Environment Variables](#env-vars) [Quick Reference](#quick-ref)

# Policy Lifecycle Test Guide

How to run the Allianz E2E suite · what each step does · all environment variables

## How to Run

### Full end-to-end lifecycle (all 6 phases, sequential)

The main lifecycle spec uses `test.describe.serial()`, which requires a single worker. Each test shares state from the previous one (quote ID, binder ID, etc.).

```
# Minimum viable run — uses existing context file or creates a new submission
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1

# With headed browser (see what's happening)
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1 --headed

# Against an existing submission (skip creation)
SUBMISSION_URL=https://app.example.com/submissions/abc123 \
SUBMISSION_ID=abc123 \
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1

# With Excel manifest + mock PDF (no live PDF viewer needed)
MANIFEST_FILE=test-data/form-manifest.xlsx \
USE_MOCK_PDF=true \
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1

# Full options — CUO role, specific product, state filter, with HTML report
ROLE=CUO \
PRODUCT="Builders Risk" \
SUB_SEGMENT=Inland \
INSURED_STATE=CA \
COMMISSION_RATE=12.5 \
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1 --reporter=html
```

⚠

**Always use `--workers=1`** with the lifecycle spec. The phases share state through module-level variables (`quoteId`, `binderId`, etc.) — running them in parallel will cause race conditions and test failures.

### Run only specific phases

```
# Run only Phase 1 (Quote) tests
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1 -g "Phase 1"

# Run a single test by ID
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1 -g "1d"

# Run from Phase 3 onwards (use --grep with regex)
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts --workers=1 -g "Phase [3456]"
```

ℹ

Filtering to later phases requires `SUBMISSION_URL` + `SUBMISSION_ID` pointing to a submission already in the right state. Without them, `beforeAll` will create a fresh Open submission and later phases will fail.

## What Gets Executed

The lifecycle spec walks a single submission through all six lifecycle phases in strict sequence. Each phase corresponds to one `test.describe.serial()` block; each numbered test within a phase must pass before the next one runs.

Open → Quoted → Bound → In Processing → Issued

## Lifecycle Flow

1

Phase 1 · Quote — Submission starts Open

Creates a new quote, fills product fields (Builders Risk exposure + limits), validates forms with Excel manifest, and finalizes the quote.

**1a** Create quote → returns quoteId **1b** Fill product fields (exposure + limits) **1c** Forms tab — radio buttons visible **1d** Excel-driven formset + PDF validation **1e** Finalize quote

2

Phase 2 · Broker & UW Rationale — still Open

Navigates to Broker Information, sets commission rate, fills UW Rationale text, and saves both sections.

**2a** Fill commission (`COMMISSION_RATE`) **2b** Fill UW Rationale + save

3

Phase 3 · Status Transitions — Open → Quoted → Bound

Uses `StatusChangePage` to trigger status-change modals and advance the submission two steps. Each transition sends the modal and asserts the new status.

**3a** Open → Quoted (Accounts Review modal) **3b** Quoted → Bound (Binding Instructions modal)

4

Phase 4 · Binder — submission is Bound

Generates a binder (fills the Generate Binder drawer: terrorism coverage, binder date, auto-generate policy number), finalizes it, then validates the binder-level forms tab.

**4a** Generate binder → returns binderId **4b** Binder Forms tab — Excel validation (Binder transaction) **4c** Finalize binder

5

Phase 5 · Policy — Bound → In Processing

Advances status to In Processing, generates the policy document, then finalizes it.

**5a** Bound → In Processing (status modal) **5b** Generate policy → returns policyId **5c** Finalize policy

6

Phase 6 · Policy Issuance — → Issued

Navigates to the Policy Issuance Checklist and completes it. Clicking Issue Policy moves the submission to Issued state — this is the final, irreversible step.

**6a** Navigate to Policy Issuance Checklist **6b** Complete checklist + click Issue Policy **6c** Assert submission status = Issued

✓

**Test 1d is the most complex.** It reads `form-manifest.xlsx`, calls `FormsPage.validateAllFormsetGroups()` for each formset group, then opens "View Form Fields" and validates the PDF. If the manifest file doesn't exist yet, test 1d degrades gracefully to a simple radio-button visibility check — the full lifecycle still runs.

## Environment Variables

### Submission targeting

| Variable | Default | Description |
| --- | --- | --- |
| SUBMISSION_URL | — | Direct URL to an existing submission. Skip creation entirely. |
| SUBMISSION_ID | — | Submission ID matching `SUBMISSION_URL`. Required when URL is set. |
| ROLE | GBO | Auth role used for the browser context. `GBO` \| `CUO` \| `UW` |

### Product & underwriting

| Variable | Default | Description |
| --- | --- | --- |
| PRODUCT | Builders Risk | Product name as it appears in the application UI. |
| SUB_SEGMENT | Inland | Sub-segment matching the Excel manifest filter. |
| INSURED_STATE | — | 2-letter state code (e.g. `CA`) to filter manifest by state. Leave blank for `ALL`. |
| COMMISSION_RATE | 10 | Commission % as a plain number (e.g. `12.5`). |

### Forms & PDF validation

| Variable | Default | Description |
| --- | --- | --- |
| MANIFEST_FILE | test-data/form-manifest.xlsx | Path to the Excel form manifest. Missing file triggers graceful fallback. |
| USE_MOCK_PDF | false | Set `true` to skip the live PDF viewer and compare extracted text instead. |
| PDF_VIEWER_AVAILABLE | true | Set `false` for the same effect as `USE_MOCK_PDF=true`. Useful in CI environments without a PDF renderer. |

### Binder

| Variable | Default | Description |
| --- | --- | --- |
| BINDER_DATE | today | Effective date for the binder drawer, in locale date format. |
| TERRORISM_COVERAGE | Include | Terrorism coverage selection in the Generate Binder drawer. |
| TRIA_PERCENT | — | TRIA percentage (optional). |
| AUTO_GENERATE_POLICY_NUMBER | true | Let the system auto-generate the policy number. |

## Page-Level Spec Files

Each POM has its own standalone spec in `tests/pages/`. These run against an existing submission (via `SUBMISSION_URL` + `SUBMISSION_ID`), or create one via `SubmissionSetupService`. They can run in parallel (**no `--workers=1` needed**) since each test navigates from scratch.

submission-overview.spec.ts

Navigation, data-load waits, top-bar assertions, tab clicks (Broker Info, General Info, E&Q).

quote.spec.ts

Create quote, open by ID, tab switching (Quote / Binder / Policy), first-row status.

quote-details.spec.ts

Quote Details sub-tab, Premium Booking tab, save, finalize, generate binder from selected.

builders-risk.spec.ts

Fill exposure information and limits & deductibles, isReadOnly check.

Requires a quote in Draft state.

forms.spec.ts

Forms tab navigation, radio buttons visible, Excel-driven `validateAllFormsetGroups()` for Quote and Binder transactions.

broker-information.spec.ts

Fill commission, broker notes, UW rationale, save, assert, validation error handling.

uw-rationale.spec.ts

Fill rationale, save, assert value, assert not-empty after reload.

accounts-review.spec.ts

Sidebar navigation, `completeAccountReview()` placeholder execution.

Requires Open or Quoted state.

status-change.spec.ts

Status-transition modals: Open→Quoted, Quoted→Bound, Bound→In Processing. Error detection.

⚠ Permanently changes submission state.

binder.spec.ts

Open first / by ID, Binder Details tab, Forms tab, status assertion, Generate Binder drawer.

Requires Bound state.

policy.spec.ts

Policy tab navigation, open by ID, status assertion, assertPolicyInList.

Requires In Processing or Issued state.

binding-instructions-checklist.spec.ts

Sidebar navigation, `completeChecklist()` placeholder execution.

Requires Bound state.

policy-issuance-checklist.spec.ts

Sidebar navigation, Issue Policy button visibility. Completion intentionally not invoked in smoke mode.

Requires In Processing state.

### Run all page specs in parallel

```
# All page specs — parallel, 4 workers
SUBMISSION_URL=https://app.example.com/submissions/abc123 \
SUBMISSION_ID=abc123 \
npx playwright test tests/pages/ --workers=4

# Run one spec
npx playwright test tests/pages/forms.spec.ts

# Run all specs except status-change (destructive)
npx playwright test tests/pages/ --ignore=tests/pages/status-change.spec.ts
```

## Quick Reference

### Auth & storage states

Authentication is handled by `SubmissionSetupService` using saved browser storage states. The file path is determined by role:

```
# Storage state files (created by AuthManager on first run)
storage-states/gbo.json   ← ROLE=GBO (default)
storage-states/cuo.json   ← ROLE=CUO
storage-states/uw.json    ← ROLE=UW

# Context cache (avoids re-creating submission on every run)
test-context/lifecycle-context.json
```

### Three-tier submission resolution

`SubmissionSetupService.createAndStoreContext()` resolves a submission in this order:

1\. Cached context file → 2. `SUBMISSION_URL` + `SUBMISSION_ID` env vars → 3. Full creation via AuthManager

### Mock PDF mode

```
# Use either variable — same effect
USE_MOCK_PDF=true          # explicit opt-in
PDF_VIEWER_AVAILABLE=false  # signals viewer is not running
```

In mock mode, `FormsPage` skips opening the live PDF viewer and instead reads the extracted PDF text from a fixture file, comparing required statements against it. No browser-embedded PDF renderer needed — safe for headless CI runs.

### CI / headless run

```
CI=true \
USE_MOCK_PDF=true \
SUBMISSION_URL=$SUBMISSION_URL \
SUBMISSION_ID=$SUBMISSION_ID \
npx playwright test tests/lifecycle/policy-lifecycle.spec.ts \
  --workers=1 \
  --reporter=github,html \
  --retries=1
```