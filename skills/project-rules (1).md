# Project Automation Rules

> Living rulebook for Claude AI and Playwright test generation, and the single source of the custom rules. Keep this file in `/.claude/skills/playwright-form-automation/references/project-rules.md` alongside the skill. Claude must read the active rules before writing or updating tests.

## How to maintain this file

1. Accept rules expressed in everyday language, for example: “New rule: …”, “Update CUSTOM-004: …”, or “Remove the rule about …”.
2. Match the request to an existing rule or assign the next unused `CUSTOM-###` ID. Never reuse retired or example IDs (`CUSTOM-009` is an example; the next new rule is `CUSTOM-014`).
3. Record the scope, trigger, required action, expected validation, dependencies, and exceptions. Leave unknowns marked `TBD`; do not invent them.
4. For an addition, append an **Active** rule. For an update, edit the rule's active definition and record the change below. For a replacement, mark the old rule **Superseded** and link its replacement. For a removal, mark it **Retired**.
5. Preserve unrelated rules. If two active rules conflict, ask for clarification before changing either unless the user's correction clearly supersedes one.
6. When the user requests code changes, apply the active rules to relevant scripts and tests. For a rule-only request, updating this file is sufficient unless code changes are explicitly requested.
7. After a successful write, report the affected rule ID and file. If this file is not writable, provide the proposed change and clearly say it was not persisted.

## Rule status and precedence

- **Active:** Must be followed in applicable scenarios.
- **Superseded:** Replaced by a newer rule. Follow the replacement.
- **Retired:** No longer applicable. Maintain for audit history only.
- The latest explicit user clarification wins within the **same scope**; broader existing rules remain in force elsewhere.
- These project rules supplement normal Playwright standards: stable selectors, web-first assertions, independent tests, deterministic data, and actionable failure messages.
- The selected UI state and the observed controls determine what is present; Excel supplies expected form mappings and test values. Never fabricate missing UI or workbook information.

## Current active rules

### CUSTOM-001: Select state before Excel filtering
- **Status:** Active
- **Scope/trigger:** When preparing form data for the current UI flow.
- **Action:** Read the state selected in the UI, then filter Excel to that state before using any form records.
- **Validation:** No rows belonging to another state are used; the selected state is logged.
- **Dependencies:** State selector and Excel schema are discoverable.
- **Exceptions:** None specified.
- **Clarification (2026-12-23):** Use the state already selected in the UI. Do not change it through the state selector.

### CUSTOM-002: Separate mandatory and optional forms
- **Status:** Active
- **Scope/trigger:** When selecting, verifying, or logging forms from state-filtered Excel records.
- **Action:** Keep mandatory and optional categories separate, based on the workbook's actual category mapping.
- **Validation:** Optional data is never logged or processed under mandatory forms, and vice versa.
- **Dependencies:** CUSTOM-001.
- **Exceptions:** None specified.

### CUSTOM-003: Verify preselected mandatory forms
- **Status:** Active
- **Scope/trigger:** On the mandatory forms selection UI.
- **Action:** Verify expected mandatory forms are prechecked and leave them checked.
- **Validation:** Expected mandatory selections are checked.
- **Dependencies:** CUSTOM-001, CUSTOM-002.
- **Exceptions:** Flag unexpected UI behavior; do not silently correct it.

### CUSTOM-004: Select all optional forms before viewing fields
- **Status:** Active
- **Scope/trigger:** Before clicking `View Form Fields`.
- **Action:** In the Optional Forms section, check `Select All` if unchecked; do not toggle it off if already checked.
- **Validation:** Intended optional forms are selected before `View Form Fields` is clicked. Afterwards, verify selected forms appear in the forms list.
- **Dependencies:** CUSTOM-002, CUSTOM-003.
- **Exceptions:** None specified.
- **Clarification (2026-12-23):** Provisional ("for now"): use Select All even when the UI shows optional forms the workbook does not list for the state; report the extra forms.

### CUSTOM-005: Inspect the selected form before entering data
- **Status:** Active
- **Scope/trigger:** Each time a form is clicked in the forms list.
- **Action:** Inspect the fields in the right-hand section, capturing labels, actual control types, and editability **before** entering test data.
- **Validation:** Record observed fields and their types; report missing or unexpected controls.
- **Dependencies:** CUSTOM-004.
- **Exceptions:** None specified.

### CUSTOM-006: Verify fields and types against Excel
- **Status:** Active
- **Scope/trigger:** After inspecting a selected form's fields.
- **Action:** Match Excel records by the selected state, form, category, and field; compare expected names and field types to the UI.
- **Validation:** Report field-name and type mismatches with form context and Excel row reference where available.
- **Dependencies:** CUSTOM-001, CUSTOM-002, CUSTOM-005.
- **Exceptions:** Do not guess column mappings or missing expected data.

### CUSTOM-007: Skip writes to non-editable fields
- **Status:** Active
- **Scope/trigger:** For each matching form field.
- **Action:** Do not fill read-only, disabled, or non-editable prepopulated controls; verify their displayed values when an expected value is provided and such verification is applicable.
- **Validation:** No write attempt occurs on non-editable controls; record verified/skipped status.
- **Dependencies:** CUSTOM-005, CUSTOM-006.
- **Exceptions:** None specified.
- **Clarification (2026-12-23):** Provisional ("for now"): also keep the existing value of an editable prepopulated field. Verify it against `Test Data` when provided and report a difference.

### CUSTOM-008: Fill editable fields with matching test data
- **Status:** Active
- **Scope/trigger:** After the field and type have been validated.
- **Action:** Take the matching Excel `Test Data` value and operate on the field according to its actual type (text, dropdown, checkbox, radio, etc.).
- **Validation:** Assert the resulting value or selection; report a clear failure when data cannot be applied.
- **Dependencies:** CUSTOM-005, CUSTOM-006, CUSTOM-007.
- **Exceptions:** Never invent blank/missing test data.
- **Clarification (2026-12-23):** Blank `Test Data` is allowed. Skip the field and log it.

### CUSTOM-010: Check everything, then fail
- **Status:** Active
- **Scope/trigger:** Form, field, type and value mismatches.
- **Action:** Continue checking the remaining forms and fields; do not fill a mismatched field.
- **Validation:** The test fails at the end and lists every mismatch.
- **Dependencies:** CUSTOM-006
- **Exceptions:** None specified.
- **Source:** User: "check everything and fail"
- **Updated:** 2026-12-23

### CUSTOM-011: Cover every distinct state
- **Status:** Retired (2026-12-23). User: "for now ... have one state which was already available". Do not loop over states; run once with the already selected state (CUSTOM-001).
- **Scope/trigger:** The form workflow suite.
- **Action:** Run the workflow once for each distinct state in the workbook, each run starting with that state already selected.
- **Validation:** Every distinct workbook state has a run; a state without one fails the suite.
- **Dependencies:** CUSTOM-001
- **Exceptions:** None specified.
- **Source:** User: "we need to check for all the distinct states"
- **Updated:** 2026-12-23

### CUSTOM-012: Save with the existing logic
- **Status:** Active
- **Scope/trigger:** After the forms are verified and filled.
- **Action:** Use the project's existing save logic; do not write a replacement.
- **Validation:** The existing save confirmation passes.
- **Dependencies:** CUSTOM-008
- **Exceptions:** None specified.
- **Source:** User: "the logic for test save is available"
- **Updated:** 2026-12-23

### CUSTOM-013: Reuse the existing login configuration
- **Status:** Active
- **Scope/trigger:** Test setup.
- **Action:** Use the project's existing login configuration; do not create another or hardcode credentials.
- **Validation:** The test reaches the forms screen through it.
- **Dependencies:** None
- **Exceptions:** None specified.
- **Source:** User: "login configuration is already available"
- **Updated:** 2026-12-23

## Sample rule (illustrative, not yet enforced)

### CUSTOM-009: Verify dropdown option before selection (sample)
- **Status:** Example only (not active until approved)
- **Scope/trigger:** When an editable field in the selected form is a dropdown or combobox and Excel provides a `Test Data` value.
- **Action:** Read the dropdown's available options and check whether the expected Excel value exists before selecting it. If the option is missing, do not choose a substitute.
- **Validation:** If the option exists, select it and assert the selected value. If it does not exist, fail with the selected state, form, field, expected option, and available options (when safe to log).
- **Dependencies:** CUSTOM-005, CUSTOM-006, CUSTOM-007, CUSTOM-008.
- **Exceptions:** Disabled/read-only dropdowns follow CUSTOM-007 and must not be changed.
- **Source:** Illustrative rule based on the suggested dropdown example; not explicitly approved as application behavior.
- **Updated:** TBD

## New rule template (copy for the next rule)

```markdown
### CUSTOM-NNN: <Short, action-oriented title>
- **Status:** Active
- **Scope/trigger:** <Where and when this rule applies>
- **Action:** <Exactly what Claude / test automation must do>
- **Validation:** <Observable pass/fail assertion>
- **Dependencies:** <Prior rule IDs or steps, or None>
- **Exceptions:** <Cases where the rule does not apply, or None>
- **Source:** <User's wording / requirement link, if available>
- **Updated:** <YYYY-MM-DD or TBD>
```

## Change history

| Date | Rule ID | Change | Reason / source | Affected tests or files |
|---|---|---|---|---|
| TBD | CUSTOM-001 through CUSTOM-008 | Initial baseline | Existing user-defined form workflow | TBD |
| TBD | CUSTOM-009 | EXAMPLE ONLY | Dropdown option availability sample; not active | None |
| 2026-12-23 | None | Skill restructured; CUSTOM-001 to 009 wording unchanged | Request to make the skill fit a Playwright + TypeScript test engineer | SKILL.md, references/, assets/template/ |
| 2026-12-23 | CUSTOM-001, 004, 007, 008 | CLARIFY | User answers to Q1, Q2, Q4, Q5 | workflow.ts |
| 2026-12-23 | CUSTOM-010 to 013 | ADD | User answers to Q3, Q4, Q6, Q7 | workflow.ts, forms-ui.ts, form-workflow.spec.ts |
| 2026-12-23 | CUSTOM-011 | REMOVE | User: use only the one state already selected | workflow.ts, forms-ui.ts, form-workflow.spec.ts |

## Open questions (unanswered)

Do not treat an interim behavior as an approved rule. When answered, record it as a rule or clarification and remove the row.

| # | Question | Interim behavior |
|---|---|---|
| Q9 | Is save done once per run or after each form, and should it run when checks have failed? | Deferred by the user ("ignore for now"). Current: save once per run, only when no check has failed. |

## Schema mapping

Fill these only after inspecting the real project and workbook:

- **Excel workbook path:** TBD
- **Worksheet(s):** TBD
- **State column:** TBD
- **Form category column and allowed values:** TBD
- **Form identifier/name column:** TBD
- **Field name column:** TBD
- **Field type column:** TBD
- **Test data column:** TBD
- **Application UI/state selectors and test IDs:** TBD
- **Known field type mappings and exceptions:** TBD

## Rule acceptance checklist

- [ ] Rule has a unique stable ID and correct status.
- [ ] Scope, action, and validation are testable and unambiguous.
- [ ] Rule ordering and dependencies are correct.
- [ ] No unrelated active rules were removed or contradicted.
- [ ] UI and Excel mappings reflect actual observed project values.
- [ ] Changes were persisted to the correct repository file.
- [ ] Any requested script changes or checks were completed or explicitly reported as blocked.
