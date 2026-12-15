# Forms automation walkthrough

Dec 15, 2026 · @Vee

## Overview

The automation proves that the Forms step ("02 Forms") of a quote shows exactly the forms and fields that the Excel manifest says it should, for the selected State and Form Set, and it fills the editable fields with test data.

It is a Playwright + TypeScript framework built on the Page Object Model, driven by an Excel file instead of hard-coded expectations. One run produces one consolidated report. It never stops at the first problem.

**What it checks**

- The State selected in the UI, then only the Excel rows that apply to that State (single value, pipe list such as `NY|TX|CA`, or `All`).
- The Form Set radio button, then the Mandatory and Optional Forms sections. Each form is looked for only in the section of its own Category.
- That the same forms appear in the Forms list after Select All and View Form Fields, and that each list entry is clickable.
- In the right-hand Form Fields section: every Excel field name, every field type, data entry in editable fields, and logging of read-only or pre-populated fields.

**What it produces**

A reconciliation report that lists every discrepancy between Excel and the UI, attached to the Playwright test result and printed in the log. The test fails at the end if the report contains any issue.

## Architecture

The framework has four layers, and each one has a single job: the spec decides what to test, the page object does the testing, the reader supplies the expected data, and the browser drives the application.

*Diagram: The page object sits between the Excel data and the live application (architecture, 5 components)*

| File | Responsibility |
| --- | --- |
| `tests/forms/forms-page.spec.ts` | Configuration and the test steps. It calls the page object and holds no checking logic. |
| `src/pages/FormsPage.ts` | The page object for the Forms step. Extends `BasePage`, which supplies `this.page`, `this.log` and `this.warn`. |
| `src/helpers/FormManifestReader.ts` | Reads and filters the Excel manifest. Never touches the browser. |
| `src/types/forms.types.ts` | TypeScript shapes for rows, forms, fields and Form Sets. |
| `test-data/form-manifest.xlsx` | The expected result: forms, categories, states, fields, types and test data. |

**Design choices**

- **Page Object Model.** All locators and UI actions live in one class, so a UI change is fixed in one place.
- **Excel-driven.** Business users keep the expected forms up to date without editing code.
- **Text-based locators.** Elements are found by visible text and position instead of CSS classes, which change more often.
- **Soft failures.** Problems are collected, not thrown, so one run shows everything that is wrong.

## Excel manifest

The manifest is the single source of truth. One Excel row describes one field; the form-level columns repeat or are left blank on continuation rows. Headers are matched by name (case and spaces ignored), so the column order does not matter.

| Column | Used for |
| --- | --- |
| Product, Sub Segment | Selects the rows for the quote under test (for example Construction / Builder's Risk). |
| Formset | The Form Set radio button to select (for example Builder's Risk). |
| Transaction | Quote, Binder or Policy; may hold several values separated by a vertical bar (for example Quote \| Binder). |
| Lotus Notes Form ID + Form Name | Together they form the label the UI shows: `<Form ID> - <Form Name>`. |
| Lotus Notes Form Number, Unqork Form Number, Form Order | Identification and sort order. |
| Category | Mandatory or Optional. Decides which section the form must appear in. |
| States Applicable | A single state, a vertical-bar list (for example NY \| TX \| CA), or All. |
| Fields | The field label expected in the right-hand Form Fields section. |
| Field ID | Optional CSS selector used to find the field's control. |
| Type | Textfield, Dropdown, Checkbox, Radio, Date, Textarea, or `statement` (PDF-only text, not checked in the UI). |
| Mapping | Set when the field is auto-populated from another module; the test reads it and never changes it. |
| Test Data (optional) | Value to enter or select in an editable field. Accepted header names: Test Data, Test Value, Field Value, Value, Data. |

**Rules the reader applies**

1. **State filter.** A row applies when its States Applicable contains the selected state or `All`.
2. **Category.** Only the exact word Mandatory (any capitalisation) is Mandatory; anything else is treated as Optional and listed as a warning in the report.
3. **Continuation rows.** A row with no form name, ID or Unqork number belongs to the form above it.
4. **Same form, two categories.** A form listed as both Mandatory and Optional is two separate checks, one per section.
5. **Forms without fields.** They are checked for presence in their own section only. They are not expected in the Forms list.

## The spec: configuration and test flow

The spec (`tests/forms/forms-page.spec.ts`) holds all configuration at the top of the file, so nothing depends on environment variables. It is a serial `describe`: the steps run in order in one shared, already-authenticated browser page.

**Configuration constants**

- `PRODUCT` — for example Construction.
- `QUOTE_SUB_SEGMENT` — the value selected in the application (for example Construction-Builder's Risk).
- `MANIFEST_SUB_SEGMENT` — the same sub-segment as written in the Excel (for example Builder's Risk). It is separate because the UI and Excel spell it differently.
- `TRANSACTION` — Quote.
- The path of the Excel manifest.

**Fixtures used**

- `quotepage`, `quoteDetailsPage`, `submissionoverviewPage` — page objects that create and open the quote.
- `formsPage` — the page object described in this document, created with the manifest path.
- Authentication comes from a saved storage state, so the test starts already logged in.

**Test flow**

1. Create the quote or submission and fill the Quote Details, so that a State exists on the quote. The state comes from the submission data (for example `NY-New York` becomes `NY`).
2. Open the Forms step with `gotoFormsTab()`.
3. Read the selected state with `getSelectedState()`. The submission's state is the fallback if the UI value cannot be read.
4. Load the Excel rows that apply with `loadApplicableRows(product, subSegment, transaction, state)`.
5. Run `reconcileFormsWithUi(rows, testInfo)`. This performs every UI check, data entry and the final report.

The spec itself contains no checking logic. Everything lives in the page object, so a new product or state only needs different constants and Excel data.

## FormManifestReader functions

`FormManifestReader.ts` reads the Excel file once and answers questions about it. It never touches the browser.

| Function | What it does |
| --- | --- |
| `getManifestReader(path)` | Returns one cached reader per Excel path, so the file is opened once per run. |
| `ensureLoaded()` | Opens the Forms sheet, maps headers to properties, reads every row, copies form columns down into continuation rows and skips empty rows. |
| `filterRows(options)` | Keeps rows matching product, sub-segment, transaction and state. A row's States Applicable must contain the state or All. |
| `getApplicableRows(...)` | Returns the raw filtered rows, one per field. This feeds the reconciliation flow so no row is merged away. |
| `getFormsetGroups(...)` | Returns one group per Form Set with its Mandatory and Optional forms, sorted by Form Order. |
| `buildEntries(rows)` | Merges rows into one form each. The form key includes ID, name and category, so forms never collapse into the first one. |
| `getFormsetNames`, `getFormsForProduct`, `getFormByUnqorkNumber`, `getProductList` | Lookup helpers. |

**Data shapes** (in `forms.types.ts`)

- `FormManifestRow` — one Excel row, including `excelRow`, the raw category text and the optional `testData`.
- `FormEntry` and `FormFieldEntry` — one merged form and its fields.
- `FormsetGroup` — a Form Set with `mandatoryForms` and `optionalForms`.

## FormsPage functions

`FormsPage.ts` extends `BasePage` and holds every locator and action for the Forms step. Locators are built from visible text rather than tags or CSS classes, because the text changes far less often.

**Navigation and selection**

| Function | What it does |
| --- | --- |
| `gotoFormsTab()` | Clicks the "02 Forms" step tab and waits for the network to go idle. |
| `selectFormset(name)` | Clicks the Form Set radio button. |
| `getSelectedState(fallback)` | Reads the State from the UI and returns its two-letter code. Uses the fallback if the UI value is not found. |
| `selectAllOptionalForms()` | Ticks Select All, then ticks any optional checkbox still unticked. Only ticked forms show in the Forms list. |
| `clickViewFormFields()` | Clicks View Form Fields and waits for the panel. |

**Locators for page areas**

| Locator | What it finds |
| --- | --- |
| `mandatoryFormsSection`, `optionalFormsSection` | The smallest container that has its own heading and not the other one, so a form in both sections is never matched in the wrong one. |
| `formsListContainer` | `#form-group-panelDynamicButtons`, the Forms list shown after View Form Fields. |

**Excel loading**

| Function | What it does |
| --- | --- |
| `loadFormsetGroups(...)` | Gets the Form Set groups for a product, transaction and state, and logs how each form was classified. |
| `loadApplicableRows(...)` | Gets the raw Excel rows for the state and logs every distinct form with its category. |
| `buildExcelForms(rows)` | Turns many rows into one form each (keyed by Form Set, category and label) with its list of fields, types, mappings and test data. |

**Validation and data entry**

| Function | What it does |
| --- | --- |
| `verifyMandatoryForms`, `verifyOptionalForms` | Simple checks of one group's forms in their own section, using soft assertions. |
| `findFormInList(label)` | Finds a form's entry inside the Forms list, ignoring case, spacing and punctuation. Falls back to the form ID alone. |
| `findFieldInRightSection(label)` | Finds a field label that sits in the right-hand section only. |
| `processField(...)` | Per field: check the type, then fill it, or log it if it is read-only. Then check the value that results. |
| `resolveControl`, `inspectControl` | Find the input belonging to a label and work out what it really is (textbox, dropdown, checkbox and so on) and whether it is editable. |
| `enterValue`, `readControlValue`, `valuesMatch` | Type, select or tick a value by control type, read it back, and compare it with what Excel expected. |
| `reconcileFormsWithUi(...)` | The main method. It runs the whole flow and returns the report. |

## End-to-end execution workflow

The run goes from the logged-in quote to one report in twelve steps. Steps 6 to 11 repeat for every Form Set, form and field, and each failure is written to the report instead of stopping the test.

*Diagram: Every discrepancy is recorded and the run continues to the end (execution workflow, 12 steps)*

The diagram is the same flow the Visio file (`Forms-automation-flowchart.vsdx`) shows, with decisions drawn out in full.

**What happens at each step**

1. **Start.** The browser is already authenticated from the saved storage state.
2. **Quote and State.** The quote is created and its State is entered, for example `NY-New York`.
3. **Forms tab.** `gotoFormsTab()` clicks "02 Forms".
4. **State.** `getSelectedState()` reads the State from the page and converts it to a code such as `NY`.
5. **Excel rows.** `loadApplicableRows()` keeps only the rows for that State, Product, Sub-Segment and Transaction.
6. **Form Set.** The radio for each Form Set in Excel is selected. A Form Set with no radio is recorded and skipped.
7. **Sections.** Each form is looked for only in the section of its Category. A form found in the other section gets a hint to check the Category in Excel.
8. **Select All and View Form Fields.** Optional forms are all ticked, then the Form Fields panel opens.
9. **Forms list.** Each form that has fields must be in the list. It is clicked, and the `Form Fields: <form>` heading must appear, which proves it is clickable.
10. **Fields.** Every Excel field name must be in the right-hand section and its type must match.
11. **Data entry.** Editable fields get the Excel test data and are re-read. Disabled, read-only or mapped fields are logged and left alone.
12. **Report.** All findings are collected into one report, attached to the test, and the test fails if the report has any issue.

## Field validation and data entry rules

Once a form is clicked in the Forms list, every Excel field of that form is processed, one after another. A problem on one field never stops the next.

1. **Name.** The Excel field name must appear in the right-hand section, as an exact label (case, extra spaces, a trailing `*` or `:` are ignored). Otherwise it is a missing field.
2. **Type.** The real control is inspected and compared with the Excel Type. A mismatch is reported. Excel `Date` on a plain text input is accepted, because a date picker cannot be detected.
3. **Editable or not.** A field is left untouched if it is disabled, read-only or has a Mapping value. The form name, field name, field type and current value are logged, and the run continues.
4. **Populate.** An editable field with Test Data in Excel is filled by control type (table below). With no Test Data it is left as it is and the log says so.
5. **Verify.** The value is read back and compared with the expected value.

| Control | How the value is entered | How it is checked |
| --- | --- | --- |
| Textbox, Textarea | Fill, then Tab to blur | Text equals, or numbers equal (1,000 equals 1000) |
| Date | Fill, then Tab | Digits equal, so 01/02/2026 equals 1-2-2026 |
| Dropdown (native) | Select by visible text | Selected option text equals or contains the value |
| Dropdown (custom) | Open it and click the option with that text | Displayed text equals or contains the value |
| Checkbox | Tick for yes, true, y, checked, on, 1 or x; untick otherwise | Checked state equals the intent |
| Radio | Click the option whose text equals the value | The checked option's label equals the value |

**What is logged as an error**

- A field in Excel that is missing in the UI.
- A UI field type that differs from the Excel type.
- An editable field that cannot be populated.
- A value that does not match after entry.

Read-only and pre-populated fields are recorded in the report as information only. They do not fail the test.

## Reporting, running and troubleshooting

**The reconciliation report**

It is printed in the log, attached to the test as `forms-reconciliation-report`, and used as the failure message. The test fails once, at the end, if any section from 0 to 4d has an entry.

| Section | Content |
| --- | --- |
| 0 | Form Sets in Excel that have no radio button in the UI |
| 1 | Mandatory forms missing from the Mandatory Forms section |
| 2 | Optional forms missing from the Optional Forms section |
| 3 | Forms with fields that are not in the Forms list |
| 3b | Forms in the list that did not open when clicked (not clickable) |
| 4 | Excel fields missing from the right-hand section |
| 4b | Field type mismatches |
| 4c | Editable fields that could not be populated |
| 4d | Values that differ after entry |
| 4e | Non-editable and pre-populated fields (information only) |
| 5 and 6 | Summary lists: all forms and all fields in Excel but not found in the UI |

Other attachments on failure: a screenshot of the Forms list per Form Set, and the HTML of `#form-group-panelDynamicButtons` when a form is not found.

**Running it**

1. Put the manifest in the project (for example `test-data/form-manifest.xlsx`) and set the constants at the top of the spec.
2. Run `npx playwright test tests/forms/forms-page.spec.ts --headed`.
3. Open the HTML report (`npx playwright show-report`) to read the attachments, or use the trace viewer to watch each click.

**Common problems**

| Symptom | Likely cause and fix |
| --- | --- |
| Only the first form is validated | An old reader that merged forms by Unqork number. Use the reader whose form key includes ID, name and category. |
| An Optional form is reported under Mandatory | The Category cell is not exactly Mandatory/Optional, or the form is listed in both categories. Check the log line that prints each form's category. |
| `Cannot read properties of undefined (reading 'length')` | `loadFormsetGroups` does not end with `return groups;`. |
| Forms missing from the Forms list | Select All did not tick every box. The page object now ticks each optional checkbox as well. |
| A form is in the list but not clicked | Check the `Container text` log line and the attached HTML. The label in the list may differ from `<Form ID> - <Form Name>`. |
| Field type mismatch for a custom control | Send the control's HTML; the type detection may need a new rule. |

## Presenter notes and demo script

A 20-minute walkthrough works in six parts.

| Minutes | Topic | Key message |
| --- | --- | --- |
| 3 | Problem and goal | Forms depend on state and Form Set. Checking them by hand is slow and misses things. Excel is the expected result. |
| 4 | Architecture | Spec, page object, reader, Excel. Each layer has one job. Show the architecture diagram. |
| 3 | Excel manifest | Show a real sheet: Category, States Applicable, Fields, Type, Test Data. Explain the state filter. |
| 6 | Live run | Run headed. Point out state, Form Set, sections, Select All, View Form Fields, clicking a form, then fields being filled. |
| 3 | Report | Open the HTML report. Walk through the sections and one real discrepancy. |
| 1 | Extending it | New state, product or form needs only Excel and constants. |

**Questions to expect**

- **Why Excel?** Business users can maintain the expected forms without touching code.
- **Why does the test not stop at the first failure?** One run lists every discrepancy, so the team fixes them together.
- **Why text-based locators?** Visible text is more stable than classes or element order.
- **What if a form has no fields?** It is checked for presence in its section only.
- **What if a field is pre-populated?** It is never changed; its value is logged.

**Known limits to state honestly**

- Excel needs a Test Data column for data entry; without it editable fields are left as they are.
- Excel type names outside the supported list (for example a new control kind) are skipped with a warning.
- The State is read from the UI on a best-effort basis and falls back to the submission's state.
