test.describe.serial · --workers=1

# Policy Lifecycle Test Flow

Allianz Insurance · Playwright + TypeScript · 6 sequential phases

🔒 beforeAll — Global Setup (runs once)

SubmissionSetupService

→

createAndStoreContext()

→

storage-states/gbo.json

→

browser.newContext()

→

submissionCtx ✓

Auth & Context

🔑Role.GBO 📂storage-states/\*.json 🔗submissionCtx 🆔quoteId (module-level)

ENV Overrides

📌SUBMISSION_URL 📌SUBMISSION_ID 📌ROLE 📌BINDER_DATE 📌COMMISSION_RATE

1

### Quote Setup

1a · 1b · 1c · 1d · 1e

5 tests

▼

Pages Used

- SubmissionOverviewPage
- QuotePage
- QuoteDetailsPage
- BuildersRiskPage
- FormsPage

What Happens

- Navigate to submission URL
- Click Exposures & Quotes
- Create Quote → `quoteId` stored
- Fill BuildersRisk exposure + limits
- Forms tab: radio + mandatory checks

goToExposuresAndQuotes() helper called before each test

Produces: quoteId stored Forms tab visible

2

### Status: Open → Quoted

2a · 2b

2 tests

▼

Pages Used

- SubmissionOverviewPage
- StatusChangePage
- AccountsReviewPage

What Happens

- Navigate back to submission overview
- openToQuoted() — opens Change Status modal
- If errors → callback fires
- Modal re-opens & sends automatically
- Assert status badge = Quoted

⚡ onAccountReviewRequired callback

Modal errors detected → Modal closes → goToAccountReview() → completeAccountReview() → Modal re-opens → Send ✓

Result: Status = Quoted

3

### Binder

3a · 3b · 3c

3 tests

▼

Pages Used

- QuotePage
- BinderPage
- BuildersRiskPage (optional)

What Happens

- openQuote(quoteId) → btnGenerateBinder
- fillGenerateBinderDrawer({ terrorismCoverage, binderDate, autoGeneratePolicyNumber })
- openFirstBinder() → goToBinderDetailsTab()
- Fill binder fields (optional)
- finalizeBinder()

Binder Drawer Data

terrorismCoverage: No binderDate: today autoGeneratePolicyNumber: true

Result: Binder finalized

4

### Status: Quoted → Bound

4a · 4b

2 tests

▼

Pages Used

- StatusChangePage
- BrokerInformationPage
- UWRationalePage
- BindingInstructionsChecklistPage

What Happens

- quotedToBound() — opens Change Status modal
- If binding errors → callback fires
- Fill commission (10%), UW Rationale text
- Complete Binding Checklist
- Modal re-opens & sends
- Assert status = Bound

⚡ onBindingErrorsDetected callback

Errors found → fillCommission(10%) → fillUWRationale() → completeChecklist() → Return to overview → Modal re-opens ✓

Result: Status = Bound

5

### Policy

5a · 5b · 5c

3 tests

▼

Pages Used

- QuotePage
- PolicyPage
- BuildersRiskPage (optional)

What Happens

- openQuote(quoteId) → Policy tab
- generatePolicy() → btnGeneratePolicy
- openFirstPolicy()
- finalizePolicy()
- assertPolicyStatus('Active')

Result: Policy Active

6

### Status: Bound → In-Processing

6a · 6b

2 tests

▼

Pages Used

- SubmissionOverviewPage
- StatusChangePage
- PolicyIssuanceChecklistPage

What Happens

- Navigate to submission overview
- boundToInProcessing() — opens modal
- If checklist required → callback fires
- goToPolicyIssuanceChecklist()
- completeAndIssuePolicy()
- Assert status = In-Processing

⚡ onPolicyIssuanceRequired callback

Checklist required → goToPolicyIssuanceChecklist() → completeAndIssuePolicy() → Modal sends ✓

Final status: In-Processing ✓

17 total tests

12 POMs instantiated

3 error callbacks

test.describe.serial()

--workers=1 required