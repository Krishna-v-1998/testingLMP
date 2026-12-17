/**
 * FormsPage.ts
 *
 * Page Object for the "Forms" tab (step 02) in the General Quote Information flow.
 *
 * ── UI LAYOUT (from screenshots) ─────────────────────────────────────────────
 *
 *  Step tabs:  01 Quote Details | 02 Forms | 03 Forms Preview | 04 Form Set Order
 *
 *  After clicking "02 Forms":
 *    ┌─ Exposure & Quote Details ──────────────────────────────────────────────┐
 *    │  Product ID | Product ▼ | Sub-Segment ▼                                 │
 *    ├─ Form Sets ─────────────────────────────────────────────────────────────┤
 *    │  ● Builder's Risk   ○ Other Formset …                                   │
 *    ├─ Mandatory Forms ───────────────────────────────────────────────────────┤
 *    │  □ IM 8010 08 15 - WINDSTORM AND HAIL …   □ IM 8025 11 10 - …  □ …    │
 *    ├─ Optional Forms - Builder's Risk ──────────────────────────────────────-┤
 *    │  □ Select All          [Search]  [+ Add New]                            │
 *    │  □ IM 8010 08 15 - …   □ BR 4031 11 15 - …   □ BR 4014 11 15 - …      │
 *    │  …                                           [View Form Fields]         │
 *    └─────────────────────────────────────────────────────────────────────────┘
 *
 *  After clicking "View Form Fields":
 *    ┌─ Form Fields ───────────────────────────────────────────────────────────┐
 *    │  Forms ↕                │  Form Fields: BR 4000DEC 11 15 - …           │
 *    │  ● BR 4000DEC 11 15 … 👁│  PROJECT NAME  PROJECT ADDRESS  TOTAL …      │
 *    │  ○ TER 9015PHN 02 15… 👁│  HARD COSTS    SOFT COSTS       …            │
 *    │  ○ IM 8025 12 20 …   👁│  …                                            │
 *    └─────────────────────────────────────────────────────────────────────────┘
 *
 * ── EXCEL MANIFEST ───────────────────────────────────────────────────────────
 *
 *  Columns used by this page (from FormManifestReader, 15-col schema):
 *    Product | Sub Segment | Formset | Transaction | Lotus Notes Form Number  |
 *    Unqork Form Number | Form Name | Lotus Notes Form ID | Form Order         |
 *    Category | States Applicable | Fields | Field ID | Type | Mapping
 *
 *  • Category         → "Mandatory" ends up in Mandatory Forms section;
 *                       "Optional" ends up in Optional Forms section.
 *  • States Applicable→ pipe-separated ("CA|NY|TX" or "ALL"). The reader
 *                       already filters by state before returning groups.
 *  • Display label    → `${lotusNotesFormId} - ${formName}`  (matches UI text)
 *  • Fields / Field ID→ used by verifyFormFields() to confirm right-panel content.
 *
 * ── QUICK-START ──────────────────────────────────────────────────────────────
 *
 *  const formsPage = new FormsPage(page, 'test-data/form-manifest.xlsx');
 *
 *  await formsPage.gotoFormsTab();
 *
 *  // Load groups from Excel, already filtered by state
 *  const groups = await formsPage.loadFormsetGroups(
 *    'Construction', 'Contractor-Builder\'s Risk', 'Quote', 'CA'
 *  );
 *
 *  for (const group of groups) {
 *    await formsPage.selectFormset(group.formsetName);
 *    await formsPage.verifyMandatoryForms([group]);
 *    await formsPage.verifyOptionalForms([group]);
 *    await formsPage.clickViewFormFields();
 *    await formsPage.verifyFormFields([group], testInfo);
 *  }
 */

import { type Locator, type Frame, type Page, expect, test, type TestInfo } from '@playwright/test';
import { BasePage }                             from './base/BasePage';
import { getManifestReader }                    from '../helpers/FormManifestReader';
import type { Category, FormEntry, FormManifestRow, FormsetGroup, Transaction } from '../types/forms.types';

// ── Reconciliation types ──────────────────────────────────────────────────────

/** One DISTINCT form from Excel (many Excel rows → one ExcelForm). */
export interface ExcelForm {
  formset:     string;
  category:    Category;
  categoryRaw: string;
  /** "<Lotus Notes Form ID> - <Form Name>" — the text the UI shows */
  label:       string;
  excelRows:   number[];
  /** Distinct field labels from every applicable row of this form (statements excluded) */
  fields:      Array<{
    label:     string;
    excelRow?: number;
    /** Excel "Type" column (Textfield, Dropdown, Checkbox, Radio, Date, Textarea …) */
    type:      string;
    fieldId:   string;
    /** Set when the field is auto-populated from another module (never modified) */
    mapping:   string;
    /** Excel "Test Data" column: value to enter / select */
    testData:  string;
  }>;
}

/** Consolidated Excel ⇄ UI result. */
export interface ReconciliationReport {
  state:                    string;
  rowsEvaluated:            number;
  formsChecked:             number;
  formsWithoutFields:       number;
  fieldsChecked:            number;
  missingMandatoryForms:    string[];
  missingOptionalForms:     string[];
  formsNotInFormsList:      string[];
  /** In the Forms list, but clicking the form did not open its "Form Fields: <form>" details */
  formsNotOpened:           string[];
  /** Form Sets that apply in Excel (after the state filter) but have no radio button in the UI */
  missingFormsets:          string[];
  missingFields:            string[];
  unverifiedFields:         string[];
  unrecognisedCategoryRows: string[];
  /** Field type in the UI differs from the Type in Excel (or the control could not be found) */
  fieldTypeMismatches:      string[];
  /** Editable field that could not be populated */
  populationFailures:       string[];
  /** Value in the UI differs from the expected value after entry */
  valueMismatches:          string[];
  /** Info only (not a failure): disabled / read-only / pre-populated fields, left untouched */
  nonEditableFields:        string[];
  /** Info only: field exists, type checked, but Excel has no Test Data so nothing was entered */
  noTestDataFields:         string[];
  /** Field shown in the UI for the form but not defined in Excel (never populated) */
  unexpectedFields:         string[];
  fieldsPopulated:          number;
  text:                     string;
  totalIssues:              number;
}

/** One control discovered in the right-hand section of the opened form. */
interface UiField {
  label:    string;
  /** 'unknown' = only the field NAME is shown as text (no input control, so no type / editability) */
  kind:     FieldKind | 'unknown';
  disabled: boolean;
  readOnly: boolean;
  control:  Locator;
}

/** Canonical control kinds the page object understands. */
type FieldKind = 'textbox' | 'textarea' | 'number' | 'email' | 'phone' | 'date'
               | 'dropdown' | 'multiselect' | 'checkbox' | 'radio';

// ── FormsPage ─────────────────────────────────────────────────────────────────

export class FormsPage extends BasePage {

  /**
   * Optional path to the Excel form manifest.
   * Pass it to the constructor to enable `loadFormsetGroups()`.
   * All verify methods accept `FormsetGroup[]` directly, so the manifest path
   * is only required when you want the page to load Excel data itself.
   */
  private readonly manifestPath: string | undefined;

  constructor(
    page: ConstructorParameters<typeof BasePage>[0],
    manifestPath?: string,
  ) {
    super(page);
    this.manifestPath = manifestPath;
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Excel manifest helper
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Reads the Excel manifest and returns FormsetGroup[] filtered by the
   * supplied Product / Sub-Segment / Transaction / State.
   *
   * The state filter uses the "States Applicable" column (pipe-separated,
   * "ALL" means every state).  Only rows where the state appears are returned.
   *
   * @example
   * const groups = await formsPage.loadFormsetGroups(
   *   'Construction', "Contractor-Builder's Risk", 'Quote', 'CA'
   * );
   */
  async loadFormsetGroups(
    product:     string,
    subSegment:  string,
    transaction: Transaction,
    state?:      string,
  ): Promise<FormsetGroup[]> {
    if (!this.manifestPath) {
      throw new Error(
        'FormsPage.loadFormsetGroups(): pass the Excel path as the second ' +
        'argument to new FormsPage(page, manifestPath).',
      );
    }
    this.log(`Loading manifest: ${this.manifestPath} [${product} / ${subSegment} / ${transaction}${state ? ' / ' + state : ''}]`);
    const reader = getManifestReader(this.manifestPath);
    const groups = await reader.getFormsetGroups(product, subSegment, transaction, state);

    // Show exactly how Excel was classified, so a wrong category is obvious in the log
    for (const g of groups) {
      this.log(
        `Excel formset "${g.formsetName}"\n` +
        `  MANDATORY (${g.mandatoryForms.length}): ${g.mandatoryForms.map(f => f.displayLabel).join(' | ') || '-'}\n` +
        `  OPTIONAL  (${g.optionalForms.length}): ${g.optionalForms.map(f => f.displayLabel).join(' | ') || '-'}`,
      );
    }
    return groups;
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  1. gotoFormsTab()
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Clicks the "02 Forms" step tab and waits for the page to settle.
   *
   * The tab is rendered as one of four step buttons:
   *   01 Quote Details | 02 Forms | 03 Forms Preview | 04 Form Set Order
   */
  async gotoFormsTab(): Promise<void> {
    this.log('Navigating to Forms tab');
    await this.formsTab.click();
    await this.page.waitForLoadState('networkidle');
  }

  get formsTab(): Locator {
    // The step tabs appear as role="tab" or as step-indicator buttons.
    // Try role first; fall back to any clickable element whose text is "Forms".
    return this.page
      .getByRole('tab', { name: /^\s*(0?2\s*)?forms\s*$/i })
      .or(this.page.locator('button, [role="button"]').filter({ hasText: /^\s*(0?2\s*)?forms\s*$/i }))
      .first();
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Form Sets radio
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Selects the formset radio button whose label matches `formsetName`
   * (e.g. "Builder's Risk") and waits for the form list to refresh.
   */
  async selectFormset(formsetName: string): Promise<void> {
    this.log(`Selecting formset: "${formsetName}"`);
    await this.formsetRadio(formsetName).click();
    await this.page.waitForLoadState('networkidle');
  }

  formsetRadio(formsetName: string): Locator {
    return this.page
      .getByRole('radio', { name: formsetName })
      .or(
        this.page.locator('label').filter({ hasText: formsetName })
          .locator('input[type="radio"]'),
      )
      .first();
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  2. verifyMandatoryForms()
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Verifies that every **mandatory** form from the manifest is present in
   * the "Mandatory Forms" section of the page.
   *
   * What is checked for each mandatory form:
   *   ✓ The form row (checkbox + label) is **visible** in the Mandatory Forms section.
   *
   * The display label compared against the UI text is:
   *   `${lotusNotesFormId} - ${formName}`   (e.g. "IM 8010 08 15 - WINDSTORM AND HAIL …")
   *
   * @param groups  FormsetGroup[] from `loadFormsetGroups()` or built manually.
   *
   * @example
   * await formsPage.selectFormset(group.formsetName);
   * await formsPage.verifyMandatoryForms([group]);
   */
  async verifyMandatoryForms(groups: FormsetGroup[]): Promise<void> {
    for (const group of groups) {
      const { mandatoryForms } = group;

      this.log(
        `verifyMandatoryForms: formset "${group.formsetName}" ` +
        `— ${mandatoryForms.length} mandatory form(s)`,
      );

      if (mandatoryForms.length === 0) {
        this.log('  (no mandatory forms in this group)');
        continue;
      }

      for (const form of mandatoryForms) {
        const label = form.displayLabel || form.formName;

        // The form row is inside the "Mandatory Forms" section
        const formRow = this.mandatoryFormsSection
          .getByText(label)
          .first();

        // soft: a missing form is recorded but the loop continues to the NEXT form
        await expect.soft(
          formRow,
          `Mandatory form should be visible in "Mandatory Forms" section: "${label}"`,
        ).toBeVisible({ timeout: 10_000 });

        this.log(`  Mandatory form checked: "${label}"`);
      }
    }
  }

  /**
   * The "Mandatory Forms" section container.
   * Scoped so that locators inside it only match within this section.
   */
  get mandatoryFormsSection(): Locator {
    // Found by the visible heading TEXT (any element type). The section is the
    // largest container that has the Mandatory heading but NOT the Optional one,
    // so a form listed in both sections is only matched in this one.
    return this.page
      .locator('section, div, fieldset')
      .filter({ has: this.page.getByText(/^\s*Mandatory Forms\s*$/i) })
      .filter({ hasNot: this.page.getByText(/^\s*Optional Forms/i) })
      .first();
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  3. verifyOptionalForms()
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Verifies that every **optional** form from the manifest is present in
   * the "Optional Forms" section of the page.
   *
   * Optional forms are listed below Mandatory Forms and have a "Select All"
   * checkbox, a Search input, and a "+ Add New" button at the top.
   *
   * What is checked for each optional form:
   *   ✓ The form row (checkbox + label) is **visible** in the Optional Forms section.
   *
   * @param groups  FormsetGroup[] from `loadFormsetGroups()` or built manually.
   *
   * @example
   * await formsPage.verifyOptionalForms([group]);
   */
  async verifyOptionalForms(groups: FormsetGroup[]): Promise<void> {
    for (const group of groups) {
      const { optionalForms } = group;

      this.log(
        `verifyOptionalForms: formset "${group.formsetName}" ` +
        `— ${optionalForms.length} optional form(s)`,
      );

      if (optionalForms.length === 0) {
        this.log('  (no optional forms in this group)');
        continue;
      }

      for (const form of optionalForms) {
        const label = form.displayLabel || form.formName;

        const formRow = this.optionalFormsSection
          .getByText(label)
          .first();

        // soft: a missing form is recorded but the loop continues to the NEXT form
        await expect.soft(
          formRow,
          `Optional form should be visible in "Optional Forms" section: "${label}"`,
        ).toBeVisible({ timeout: 10_000 });

        this.log(`  Optional form checked: "${label}"`);
      }
    }
  }

  /**
   * The "Optional Forms" section container.
   * The heading in the UI reads "Optional Forms - Builder's Risk"
   * (the formset name is appended after the dash).
   */
  get optionalFormsSection(): Locator {
    // Found by visible heading TEXT; largest container with the Optional heading
    // but NOT the Mandatory one.
    return this.page
      .locator('section, div, fieldset')
      .filter({ has: this.page.getByText(/^\s*Optional Forms/i) })
      .filter({ hasNot: this.page.getByText(/^\s*Mandatory Forms\s*$/i) })
      .first();
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  View Form Fields
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Clicks the "View Form Fields" button (bottom-right of Optional Forms section)
   * and waits for the Form Fields panel to appear at the bottom of the page.
   */
  async clickViewFormFields(): Promise<void> {
    this.log('Clicking "View Form Fields"');
    await this.viewFormFieldsButton.click();
    // Wait for the Form Fields panel to appear
    await this.page.getByText(/^\s*Form Fields\s*$/i).first().waitFor({ state: 'visible', timeout: 15_000 });
    await this.page.waitForLoadState('networkidle');
  }

  get viewFormFieldsButton(): Locator {
    return this.page
      .getByRole('button', { name: /view form fields/i })
      .first();
  }

  /**
   * The "Form Fields" accordion panel that opens at the bottom of the page
   * after clicking "View Form Fields".
   * It contains two columns: a Forms list (left) and Field details (right).
   */
  get formFieldsPanel(): Locator {
    // Anchored on the panel's own title "Form Fields", then the NEAREST ancestor that also
    // contains the "Forms" list header. (The "02 Forms" step tab sits outside this panel, so
    // it can no longer widen the panel to the whole page, which would make form lookups hit
    // the checkboxes in the Optional Forms section instead of the Forms list.)
    return this.page
      .getByText(/^\s*Form Fields\s*$/i)
      .first()
      .locator('xpath=ancestor::*[.//*[starts-with(normalize-space(text()), "Forms")]][1]');
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  4. verifyFormFields()
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * After `clickViewFormFields()` has been called, this method:
   *
   *  For each form in every group (mandatory first, then optional):
   *    1. Clicks the form's name in the **left "Forms" list** of the panel.
   *    2. Waits for the **right "Form Fields" panel** to update with that form's fields.
   *    3. Verifies each field label from the manifest is visible in the right panel.
   *    4. Reads the current field value (live extraction).
   *    5. Logs and optionally attaches a summary to Playwright's TestInfo.
   *
   * Returns a `LiveFieldValues` map: `{ formName → { fieldLabel → value } }`.
   *
   * Missing field labels are soft-logged (not hard failures) so the full run
   * completes and you get a complete picture of what's wrong.
   *
   * @param groups    FormsetGroup[] from `loadFormsetGroups()`.
   * @param testInfo  Optional — when provided, attaches a live-values summary
   *                  and a missing-fields report to the test.
   *
   * @example
   * await formsPage.clickViewFormFields();
   * const values = await formsPage.verifyFormFields([group], testInfo);
   */
  async verifyFormFields(
    groups:    FormsetGroup[],
    testInfo?: TestInfo,
  ): Promise<Record<string, Record<string, string>>> {

    const liveValues:      Record<string, Record<string, string>> = {};
    const missingFields:   string[] = [];

    for (const group of groups) {
      this.log(`verifyFormFields: formset "${group.formsetName}"`);

      const allForms = [...group.mandatoryForms, ...group.optionalForms];

      for (const form of allForms) {
        const displayLabel = form.displayLabel || form.formName;
        liveValues[form.formName] ??= {};

        // ── Step 1: click this form's name in the left Forms list ──────────
        await this.clickFormInPanel(displayLabel);

        // ── Step 2: wait for the right panel to show this form's heading ───
        await this.waitForFieldPanelHeading(displayLabel);

        this.log(`  Verifying ${form.fields.length} field(s) for form: "${displayLabel}"`);

        // ── Step 3+4: verify each field label and read its value ───────────
        for (const field of form.fields) {
          // 'statement' rows are PDF-only text — no UI field to verify
          if (field.fieldType === 'statement') continue;

          const { fieldLabel, fieldId, fieldType } = field;

          // Verify the field label is visible in the right panel
          const fieldLabelLocator = this.fieldDetailsPanel
            .getByText(new RegExp('^\\s*' + escapeRegex(fieldLabel) + '\\s*\\*?\\s*:?\\s*$', 'i'))
            .first();

          const isVisible = await fieldLabelLocator.isVisible().catch(() => false);

          if (!isVisible) {
            this.warn(`  ✗ Field label not visible: "${fieldLabel}" (form: "${displayLabel}")`);
            missingFields.push(`[${group.formsetName}] ${displayLabel} → "${fieldLabel}"`);
          } else {
            this.log(`  ✓ Field label visible: "${fieldLabel}"`);
          }

          // Read the live value (by fieldId from manifest if available,
          // else by proximity to the label in the right panel)
          const value = await this.readFieldValue(fieldId, fieldType, fieldLabelLocator);
          liveValues[form.formName][fieldLabel] = value;

          if (field.mapping && value === '') {
            this.warn(`  ⚠ Mapped field "${fieldLabel}" is empty (expected from "${field.mapping}")`);
          }
        }
      }
    }

    // ── Attachments ──────────────────────────────────────────────────────────
    if (testInfo) {
      await this.attachFieldSummary(testInfo, liveValues);

      if (missingFields.length > 0) {
        await testInfo.attach('forms-missing-fields', {
          body:        missingFields.join('\n'),
          contentType: 'text/plain',
        });
      }
    }

    if (missingFields.length > 0) {
      this.warn(
        `verifyFormFields: ${missingFields.length} field label(s) not found in the UI. ` +
        `Check "forms-missing-fields" attachment for the full list.`,
      );
    }

    return liveValues;
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Form Fields panel — left column (Forms list)
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * The left "Forms" column of the Form Fields panel.
   * Contains one clickable row per form (with a coloured dot and an eye icon).
   */
  get formsListInPanel(): Locator {
    // Form names are unique text inside the panel, so the panel itself is enough.
    return this.formFieldsPanel;
  }

  /**
   * Clicks a form row in the left "Forms" list of the Form Fields panel.
   * This causes the right panel to display that form's fields.
   */
  async clickFormInPanel(displayLabel: string): Promise<void> {
    this.log(`  Selecting form in panel: "${displayLabel}"`);

    const row = this.formsListInPanel
      .getByText(displayLabel)
      .first();

    await expect.soft(
      row,
      `Form "${displayLabel}" should be listed in the Form Fields panel`,
    ).toBeVisible({ timeout: 10_000 });

    // Not listed → already recorded above; move on to the next form
    if (!(await row.isVisible().catch(() => false))) return;

    await row.click();
    await this.page.waitForTimeout(400); // allow right panel to re-render
  }

  /**
   * Eye icon next to a form row in the left Forms list.
   * Clicking it opens the PDF viewer for that form in a new tab/page.
   */
  eyeIconInPanel(displayLabel: string): Locator {
    const row = this.formsListInPanel
      .locator(':is(li, div, tr, [class*="row"], [class*="item"])')
      .filter({ hasText: displayLabel })
      .first();

    return row
      .getByRole('button', { name: /preview|view|eye/i })
      .or(row.locator('[aria-label*="preview"], [title*="view"], svg[class*="eye"], [class*="eye"]'))
      .first();
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Form Fields panel — right column (Field details)
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * The right column of the Form Fields panel showing:
   *   "Form Fields: {displayLabel}" heading
   *   then the labeled input fields for the selected form.
   */
  get fieldDetailsPanel(): Locator {
    // Field labels are unique text inside the Form Fields panel
    return this.formFieldsPanel;
  }

  /**
   * Waits for the right panel heading to update to the given form.
   * The heading reads: "Form Fields: {displayLabel}"
   */
  async waitForFieldPanelHeading(displayLabel: string): Promise<void> {
    // The heading includes the form's display label after the colon
    const heading = this.formFieldsPanel
      .locator('[class*="heading"], h3, h4, span, div')
      .filter({ hasText: new RegExp('Form Fields:.*' + escapeRegex(displayLabel.substring(0, 20)), 'i') })
      .first();

    await heading.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
      // If the heading doesn't update (single-form formsets or static heading),
      // fall back to a short wait so the right panel content settles.
      return this.page.waitForTimeout(500);
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Field value reading
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Reads the current value of a form field.
   *
   * Strategy (in order):
   *   1. If a `fieldId` (CSS selector) is provided, use it directly.
   *   2. Otherwise, find the input/select/textarea that immediately follows
   *      the field label in the right panel.
   *
   * Returns an empty string if the field cannot be found or has no value yet.
   */
  async readFieldValue(
    fieldId:        string,
    fieldType:      string,
    labelLocator?:  Locator,
  ): Promise<string> {
    try {
      // ── Strategy 1: use the manifest fieldId (CSS selector) ────────────
      if (fieldId) {
        const el = this.page.locator(fieldId).first();
        if (await el.count() > 0) {
          return await this.extractValue(el, fieldType);
        }
        this.warn(`  fieldId "${fieldId}" matched 0 elements — trying label proximity`);
      }

      // ── Strategy 2: find the sibling input near the label ──────────────
      if (labelLocator) {
        // Try the input/select/textarea in the same container as the label
        // First input/select/textarea that follows the label in the page
        const input = labelLocator
          .locator('xpath=following::*[self::input or self::select or self::textarea][1]');
        if (await input.count() > 0) {
          return await this.extractValue(input, fieldType);
        }
      }
    } catch (err) {
      this.warn(`readFieldValue failed for fieldId="${fieldId}": ${String(err)}`);
    }
    return '';
  }

  /** Extracts value from an already-located element based on field type. */
  private async extractValue(el: Locator, fieldType: string): Promise<string> {
    switch (fieldType.toLowerCase()) {
      case 'checkbox':
        return (await el.isChecked()) ? 'Yes' : 'No';

      case 'radio':
        // For a radio group, the manifest fieldId is the group name or a container;
        // find the checked option within it
        return await el.locator('input[type="radio"]:checked').inputValue()
          .catch(() => el.inputValue().catch(() => ''));

      case 'dropdown':
        return await el.inputValue()
          .catch(async () => {
            const opt = el.locator('option:checked');
            return (await opt.textContent() ?? '').trim();
          });

      default: // Textfield, Textarea, Date
        return await el.inputValue()
          .catch(async () => (await el.textContent() ?? '').trim());
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  "Select All" helper
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Clicks the "Select All" checkbox in the Optional Forms section.
   * Use this if you need all optional forms checked before clicking
   * "View Form Fields" (as shown in screenshot 2 where all are checked).
   */
  async selectAllOptionalForms(): Promise<void> {
    this.log('Selecting all optional forms');
    const section = this.optionalFormsSection;

    // 1. "Select All" (custom checkboxes are often covered by their label → force)
    const selectAll = section.getByRole('checkbox', { name: /select all/i }).first();
    try {
      if (!(await selectAll.isChecked())) await selectAll.check({ force: true });
    } catch {
      await section.getByText(/^\s*Select All\s*$/i).first().click();
    }

    // 2. Make sure EVERY optional form is really ticked — only ticked forms
    //    appear in the "Form Fields" list after "View Form Fields".
    const boxes = section.getByRole('checkbox');
    const total = await boxes.count();
    for (let i = 0; i < total; i++) {
      const box = boxes.nth(i);
      if (await box.isDisabled().catch(() => false)) continue;
      if (await box.isChecked().catch(() => true)) continue;
      await box.check({ force: true }).catch(async () => { await box.click({ force: true }); });
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Attachment helper
  // ══════════════════════════════════════════════════════════════════════════

  private async attachFieldSummary(
    testInfo:   TestInfo,
    liveValues: Record<string, Record<string, string>>,
  ): Promise<void> {
    const lines: string[] = ['Form Field Values\n' + '─'.repeat(60)];
    for (const [formName, fields] of Object.entries(liveValues)) {
      lines.push(`\n── ${formName} ──`);
      for (const [label, value] of Object.entries(fields)) {
        lines.push(`  ${label.padEnd(40)} : ${value || '(empty)'}`);
      }
    }
    await testInfo.attach('forms-live-field-values', {
      body:        lines.join('\n'),
      contentType: 'text/plain',
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Excel ⇄ UI reconciliation   (State → Category → Form → Fields)
  // ══════════════════════════════════════════════════════════════════════════
  //
  //  1. State is read from the UI (fallback: value you pass in).
  //  2. Excel rows are filtered by that state ("NY", "NY|TX|CA" or "All").
  //  3. EVERY applicable row is used (nothing stops at the first match).
  //  4. Each distinct form is validated ONLY in the section of its own
  //     Category: Mandatory → Mandatory Forms, Optional → Optional Forms.
  //  5. Forms WITH fields: opened via View Form Fields, every Excel field checked.
  //     Forms WITHOUT fields: presence in their section only (they are not
  //     expected in the Forms list).
  //  6. Nothing stops at the first miss; one consolidated report at the end.

  /**
   * The State selected in the UI, as a 2-letter code ("NY-New York" → "NY").
   *
   * Looks for a field labelled "State" / "Insured State" (or use `stateLocator`
   * to point at the exact element). If the UI value can't be read, `fallback`
   * (e.g. the state from the submission data) is used and a warning is logged.
   */
  async getSelectedState(fallback?: string, stateLocator?: Locator): Promise<string> {
    const toCode = (raw: string): string => {
      const m = raw.trim().match(/^([A-Za-z]{2})(?:\b|\s*[-–:])/);
      return m ? m[1].toUpperCase() : '';
    };

    const candidates: Locator[] = [
      ...(stateLocator ? [stateLocator] : []),
      this.page.getByLabel(/^\s*(insured\s*)?state\s*\*?\s*$/i),
      this.page.locator(
        'xpath=//*[normalize-space(text())="State" or normalize-space(text())="Insured State" or normalize-space(text())="State *"]' +
        '/following::*[self::input or self::select or @role="combobox"][1]',
      ),
    ];

    for (const candidate of candidates) {
      const el = candidate.first();
      if ((await el.count().catch(() => 0)) === 0) continue;
      const raw = (await el.inputValue().catch(() => '')) || ((await el.textContent().catch(() => '')) ?? '');
      const code = toCode(raw);
      if (code) {
        this.log(`Selected state read from UI: "${raw.trim()}" → ${code}`);
        return code;
      }
    }

    if (fallback) {
      const code = toCode(fallback) || fallback.trim().toUpperCase();
      this.warn(`Selected state not found in the UI — using fallback "${fallback}" → ${code}`);
      return code;
    }
    throw new Error(
      'FormsPage.getSelectedState(): State not found in the UI and no fallback supplied. ' +
      'Pass a stateLocator or a fallback state.',
    );
  }

  /**
   * Excel rows that apply to the selected State (single, pipe list, or All),
   * for the given Product / Sub-Segment / Transaction.  Logs every distinct form
   * with the Category exactly as read from Excel, so a wrong category is visible.
   */
  async loadApplicableRows(
    product:     string,
    subSegment:  string,
    transaction: Transaction,
    state:       string,
  ): Promise<FormManifestRow[]> {
    if (!this.manifestPath) {
      throw new Error('FormsPage.loadApplicableRows(): pass the Excel path to new FormsPage(page, manifestPath).');
    }
    const rows = await getManifestReader(this.manifestPath)
      .getApplicableRows(product, subSegment, transaction, state);

    const forms = this.buildExcelForms(rows);
    this.log(
      `Excel: ${rows.length} row(s) apply to state ${state} → ${forms.length} distinct form(s)\n` +
      forms.map(f =>
        `  [${f.formset}] ${f.category.toUpperCase().padEnd(9)} ${f.label}  ` +
        `(Excel row ${f.excelRows.join(',')}; Category in Excel="${f.categoryRaw}"; ${f.fields.length} field(s))`,
      ).join('\n'),
    );
    return rows;
  }

  /** Many rows → distinct forms (key = formset + category + form label). */
  private buildExcelForms(rows: FormManifestRow[]): ExcelForm[] {
    const forms = new Map<string, ExcelForm>();

    for (const r of rows) {
      const id    = (r.lotusNotesFormId || '').trim();
      const name  = (r.formName || '').trim();
      if (!id && !name) continue;                       // not a form row
      const label = id && name ? `${id} - ${name}` : (id || name);
      const key   = `${r.formset}||${r.category}||${label.toLowerCase()}`;

      let form = forms.get(key);
      if (!form) {
        form = {
          formset: r.formset, category: r.category, categoryRaw: r.categoryRaw ?? r.category,
          label, excelRows: [], fields: [],
        };
        forms.set(key, form);
      }
      if (r.excelRow) form.excelRows.push(r.excelRow);

      const fieldLabel = (r.fieldLabel || '').trim();
      if (
        fieldLabel && r.fieldType !== 'statement' &&
        !form.fields.some(f => f.label.toLowerCase() === fieldLabel.toLowerCase())
      ) {
        form.fields.push({
          label: fieldLabel, excelRow: r.excelRow,
          type: (r.fieldType || '').trim(), fieldId: (r.fieldId || '').trim(),
          mapping: (r.mapping || '').trim(), testData: (r.testData || '').trim(),
        });
      }
    }
    return Array.from(forms.values());
  }

  private async isListed(section: Locator, label: string, timeout = 4_000): Promise<boolean> {
    return section.getByText(flexRegex(label)).first()
      .waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  }

  /**
   * The form's entry in the LEFT "Forms" list of the Form Fields panel (null if not listed).
   * Skips the right-hand "Form Fields: <form>" heading, which repeats the selected form's
   * name: of all visible matches, the left-most one is the list entry.
   */
  private async findFormInList(label: string, timeout = 8_000): Promise<Locator | null> {
    const norm = (t: string) => t.toLowerCase().replace(/[\u2018\u2019\u2032`]/g, "'")
      .replace(/[\u2013\u2014]/g, '-').replace(/[^a-z0-9]+/g, ' ').trim();
    const full = norm(label);
    const idPart = norm(label.split(' - ')[0]);
    const re = flexRegex(label);
    const deadline = Date.now() + timeout;

    // Smallest visible element inside the list whose text contains `key`
    const pick = async (container: Locator, key: string): Promise<Locator | null> => {
      const els = container.locator('button, a, li, [role="button"], [role="option"], [role="listitem"], label, span, p, div');
      const n = Math.min(await els.count(), 400);
      let best: Locator | null = null;
      let bestLen = Number.POSITIVE_INFINITY;
      for (let i = 0; i < n; i++) {
        const el = els.nth(i);
        const text = norm(await el.innerText({ timeout: 500 }).catch(() => ''));
        if (!text || !text.includes(key) || text.length >= bestLen) continue;
        if (!(await el.isVisible().catch(() => false))) continue;
        best = el; bestLen = text.length;
      }
      return best;
    };

    do {
      const container = this.formsListContainer.first();
      if ((await container.count()) > 0) {
        const byFull = await pick(container, full);
        if (byFull) return byFull;
        // Fallback: the list may show only the form ID, or a shortened name
        if (idPart) {
          const byId = await pick(container, idPart);
          if (byId) { this.warn(`  (matched "${label}" in the Forms list by form ID only)`); return byId; }
        }
      } else {
        const found = await this.findBelowPanelTop(re, 1_000);
        if (found) return found;
      }
      await this.page.waitForTimeout(300);
    } while (Date.now() < deadline);
    return null;
  }

  /** Logs/attaches what the Forms list really contains (text + HTML) to diagnose a failed lookup. */
  private async dumpFormsList(tag: string): Promise<void> {
    try {
      const c = this.formsListContainer.first();
      const present = (await c.count()) > 0;
      this.warn(`    Forms list container #form-group-panelDynamicButtons present: ${present}, visible: ${present && await c.isVisible().catch(() => false)}`);
      if (!present) return;
      const text = (await c.innerText({ timeout: 2_000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
      this.warn(`    Container text: ${text.slice(0, 600) || '(empty)'}`);
      const html = await c.evaluate(el => el.outerHTML).catch(() => '');
      await test.info().attach(`forms-list-html-${tag}.html`, { body: html.slice(0, 20000) || '(no html)', contentType: 'text/plain' });
    } catch { /* outside a test */ }
  }

  /** The Forms list shown after "View Form Fields": "<Lotus Notes Form Id> - <Form Name>" entries. */
  get formsListContainer(): Locator {
    return this.page.locator('#form-group-panelDynamicButtons');
  }

  /** Top edge (y) of the "Form Fields" panel: its title, else the bottom of "View Form Fields". */
  private async panelTopY(): Promise<number> {
    const tb = await this.page.getByText(/^\s*Form Fields\s*$/i).first().boundingBox().catch(() => null);
    if (tb) return tb.y;
    const bb = await this.viewFormFieldsButton.boundingBox().catch(() => null);
    return bb ? bb.y + bb.height : Number.NEGATIVE_INFINITY;
  }

  /**
   * Visible element matching `re` that sits BELOW the "Form Fields" title (so never the
   * checkboxes in the Mandatory / Optional sections above it); the left-most one wins, which
   * skips the right-hand "Form Fields: <form>" heading. Uses positions only, so it does not
   * depend on how the panel's containers are built.
   */
  private async findBelowPanelTop(re: RegExp, timeout: number): Promise<Locator | null> {
    const matches = this.page.getByText(re).filter({ hasNotText: /^\s*Form Fields\s*:/i });
    const deadline = Date.now() + timeout;
    do {
      const top = await this.panelTopY();
      let best: Locator | null = null;
      let bestX = Number.POSITIVE_INFINITY;
      const n = await matches.count();
      for (let i = 0; i < n; i++) {
        const m = matches.nth(i);
        const box = await m.boundingBox().catch(() => null);
        if (!box || box.y <= top + 1) continue;
        if (best === null || box.x < bestX) { best = m; bestX = box.x; }
      }
      if (best) return best;
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    return null;
  }

  /**
   * Bounds of the RIGHT-hand "Form Fields: <form>" section: its left edge and top edge are
   * taken from that heading (falls back to the right edge of the Forms list container).
   */
  private async rightSectionBounds(): Promise<{ minX: number; minY: number } | null> {
    const heading = await this.page.getByText(/^\s*Form Fields\s*:/i).first().boundingBox().catch(() => null);
    if (heading) return { minX: heading.x - 2, minY: heading.y };
    const list = await this.formsListContainer.first().boundingBox().catch(() => null);
    const top = await this.panelTopY();
    if (list) return { minX: list.x + list.width, minY: Number.isFinite(top) ? top : list.y };
    return null;
  }

  /**
   * Finds a field label in the RIGHT section (the opened form's fields) — never in the Forms
   * list on the left or in the Mandatory/Optional sections above. Exact label match
   * (ignoring case, whitespace, a trailing "*" and ":"), as text, then as an input label.
   */
  private async findFieldInRightSection(label: string, timeout = 2_000): Promise<Locator | null> {
    const body = flexRegex(label).source;
    const exact = new RegExp(`^\\s*${body}\\s*\\*?\\s*:?\\s*$`, 'i');
    const deadline = Date.now() + timeout;
    do {
      const bounds = await this.rightSectionBounds();
      const sets = [
        this.page.getByText(exact).filter({ hasNotText: /^\s*Form Fields\s*:/i }),
        this.page.getByLabel(exact),
      ];
      for (const set of sets) {
        const n = await set.count();
        for (let i = 0; i < n; i++) {
          const m = set.nth(i);
          const box = await m.boundingBox().catch(() => null);
          if (!box) continue;
          if (bounds && (box.x < bounds.minX || box.y < bounds.minY)) continue;   // not in the right section
          return m;
        }
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    return null;
  }


  // ══════════════════════════════════════════════════════════════════════════
  //  Field-level validation (name → type) and data entry
  // ══════════════════════════════════════════════════════════════════════════

  /** Excel / UI type names → one canonical kind. */
  private canonicalType(raw: string): FieldKind | 'unknown' {
    const t = (raw || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!t) return 'unknown';
    if (/^(multiselect|multiselectdropdown|multiselectlist|multipleselect|multipledropdown|multidropdown|multiselectbox)$/.test(t)) return 'multiselect';
    if (/^(textfield|textbox|text|input|inputbox|string|currency|integer|decimal|percent|percentage)$/.test(t)) return 'textbox';
    if (/^(number|numeric|numberfield|numberinput)$/.test(t)) return 'number';
    if (/^(email|emailaddress|emailfield|mail)$/.test(t)) return 'email';
    if (/^(phone|phonenumber|phonefield|tel|telephone|mobile)$/.test(t)) return 'phone';
    if (/^(textarea|multiline|multilinetext|memo)$/.test(t)) return 'textarea';
    if (/^(dropdown|select|selectbox|combobox|combo|list|picklist|selectlist)$/.test(t)) return 'dropdown';
    if (/^(checkbox|check|tickbox)$/.test(t)) return 'checkbox';
    if (/^(radio|radiobutton|radiogroup|option)$/.test(t)) return 'radio';
    if (/^(date|datepicker|datetime|datefield|calendar)$/.test(t)) return 'date';
    return 'unknown';
  }

  /** Can the control found in the UI be the type Excel asks for? (text-like controls are not always distinguishable) */
  private typeCompatible(expected: FieldKind, actual: FieldKind): boolean {
    if (expected === actual) return true;
    if (['date', 'number', 'email', 'phone'].includes(expected) && actual === 'textbox') return true;   // plain text input with a mask / picker
    if (expected === 'textbox' && ['number', 'email', 'phone'].includes(actual)) return true;
    if (expected === 'dropdown' && actual === 'multiselect') return false;
    return false;
  }

  /** What the control really is on the page, and whether it can be edited. */
  private async inspectControl(el: Locator): Promise<{
    kind: FieldKind;
    tag: string; disabled: boolean; readOnly: boolean;
  }> {
    return el.evaluate((e: Element) => {
      const h    = e as HTMLInputElement;
      const tag  = e.tagName.toLowerCase();
      const type = (h.type || '').toLowerCase();
      const cls  = (e.getAttribute('class') || '').toLowerCase();
      const role = (e.getAttribute('role') || '').toLowerCase();
      const popup = (e.getAttribute('aria-haspopup') || '').toLowerCase();
      const ph   = (e.getAttribute('placeholder') || '').toLowerCase();
      const disabled = h.disabled === true || e.hasAttribute('disabled') || e.getAttribute('aria-disabled') === 'true';
      const readOnly = h.readOnly === true || e.hasAttribute('readonly') || e.getAttribute('aria-readonly') === 'true';
      const multi = (e as HTMLSelectElement).multiple === true || e.getAttribute('aria-multiselectable') === 'true' || /multi/.test(cls);
      let kind: FieldKind = 'textbox';
      if (tag === 'select') kind = multi ? 'multiselect' : 'dropdown';
      else if (tag === 'textarea') kind = 'textarea';
      else if (type === 'checkbox') kind = 'checkbox';
      else if (type === 'radio') kind = 'radio';
      else if (type === 'date' || type === 'datetime-local') kind = 'date';
      else if (type === 'number') kind = 'number';
      else if (type === 'email') kind = 'email';
      else if (type === 'tel') kind = 'phone';
      else if (role === 'combobox' || role === 'listbox' || popup === 'listbox' || /select|dropdown|choices/.test(cls)) kind = multi ? 'multiselect' : 'dropdown';
      else if (/date|calendar|picker/.test(cls) || /mm\/dd|dd\/mm|yyyy/.test(ph)) kind = 'date';
      return { kind, tag, disabled, readOnly };
    });
  }

  private async inRightSection(l: Locator): Promise<boolean> {
    const bounds = await this.rightSectionBounds();
    const b = await l.boundingBox().catch(() => null);
    return !b || !bounds || (b.x >= bounds.minX && b.y >= bounds.minY);   // hidden inputs have no box
  }

  /** The input / select / textarea belonging to a field label. */
  private async resolveControl(label: string, labelLocator: Locator, fieldId: string): Promise<Locator | null> {
    // The label lookup may already have returned the control itself (getByLabel)
    const isControl = await labelLocator
      .evaluate((e: Element) => ['input', 'select', 'textarea'].includes(e.tagName.toLowerCase()))
      .catch(() => false);
    if (isControl) return labelLocator;

    if (fieldId) {
      try {
        const byId = this.page.locator(fieldId);
        const n = await byId.count();
        for (let i = 0; i < n; i++) if (await this.inRightSection(byId.nth(i))) return byId.nth(i);
      } catch { /* not a valid selector — try the next strategy */ }
    }

    const exact = new RegExp(`^\\s*${flexRegex(label).source}\\s*\\*?\\s*:?\\s*$`, 'i');
    const byLabel = this.page.getByLabel(exact);
    const n = await byLabel.count();
    for (let i = 0; i < n; i++) if (await this.inRightSection(byLabel.nth(i))) return byLabel.nth(i);

    const next = labelLocator.locator(
      'xpath=following::*[self::input or self::select or self::textarea or @role="combobox" or @role="listbox"][1]');
    return (await next.count()) > 0 ? next.first() : null;
  }

  private async readControlValue(el: Locator, kind: string): Promise<string> {
    try {
      switch (kind) {
        case 'checkbox':
          return (await el.isChecked()) ? 'Yes' : 'No';
        case 'radio': {
          const name = await el.getAttribute('name');
          const checked = name
            ? this.page.locator(`input[type="radio"][name="${name.replace(/"/g, '\\"')}"]:checked`).first()
            : el;
          if ((await checked.count()) === 0) return '';
          return (await checked.evaluate((e: Element) => {
            const h = e as HTMLInputElement;
            return (h.labels?.[0]?.innerText || h.closest('label')?.textContent || h.value || '').trim();
          })).trim();
        }
        case 'multiselect': {
          const isSelect = await el.evaluate((e: Element) => e.tagName.toLowerCase() === 'select');
          if (isSelect) {
            return (await el.evaluate((e: Element) =>
              Array.from((e as HTMLSelectElement).selectedOptions).map(o => o.text.trim()).join('; ')));
          }
          return ((await el.innerText().catch(() => '')) || (await el.inputValue().catch(() => ''))).replace(/\s*\n\s*/g, '; ').trim();
        }
        case 'dropdown': {
          const isSelect = await el.evaluate((e: Element) => e.tagName.toLowerCase() === 'select');
          if (isSelect) {
            return (await el.evaluate((e: Element) => (e as HTMLSelectElement).selectedOptions?.[0]?.text || '')).trim();
          }
          return (await el.inputValue().catch(() => '')) || ((await el.innerText().catch(() => '')) || '').trim();
        }
        default:
          return (await el.inputValue().catch(async () => ((await el.textContent()) ?? '').trim())).trim();
      }
    } catch {
      return '';
    }
  }

  private valuesMatch(kind: string, expected: string, actual: string): boolean {
    const n = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
    if (kind === 'checkbox') {
      const want = /^(yes|true|y|checked|check|on|1|x)$/i.test(expected.trim());
      return want === (actual === 'Yes');
    }
    if (kind === 'date' || kind === 'phone') return expected.replace(/\D/g, '') === actual.replace(/\D/g, '');
    if (kind === 'multiselect') {
      const want = this.splitMulti(expected).map(n);
      const have = n(actual);
      return want.length > 0 && want.every(v => have.includes(v));
    }
    if (n(expected) === n(actual)) return true;
    if (kind === 'dropdown' || kind === 'radio') return n(actual).includes(n(expected));
    // numbers: "1,000" == "1000" == "$1,000.00"
    const num = (v: string) => v.replace(/[,$\s%]/g, '');
    return /^-?\d+(\.\d+)?$/.test(num(expected)) && /^-?\d+(\.\d+)?$/.test(num(actual)) &&
           Number(num(expected)) === Number(num(actual));
  }

  /** "A; B" / "A|B" / "A, B" → ["A","B"] (commas only when no ; or | is used). */
  private splitMulti(value: string): string[] {
    const parts = /[;|]/.test(value) ? value.split(/[;|]/) : value.split(',');
    return parts.map(p => p.trim()).filter(Boolean);
  }

  /** Enters / selects `value` according to the real control type. Throws if it cannot. */
  private async enterValue(el: Locator, kind: FieldKind, value: string): Promise<void> {
    const exactText = new RegExp(`^\\s*${flexRegex(value).source}\\s*$`, 'i');
    const firstInRight = async (set: Locator): Promise<Locator | null> => {
      const n = await set.count();
      for (let i = 0; i < n; i++) if (await this.inRightSection(set.nth(i))) return set.nth(i);
      return null;
    };

    switch (kind) {
      case 'checkbox': {
        const want = /^(yes|true|y|checked|check|on|1|x)$/i.test(value.trim());
        if (want) await el.check({ force: true }); else await el.uncheck({ force: true });
        if ((await el.isChecked()) !== want) await el.click({ force: true });   // custom checkboxes
        return;
      }
      case 'radio': {
        const option = (await firstInRight(this.page.getByRole('radio', { name: exactText })))
                    ?? (await firstInRight(this.page.getByText(exactText)));
        if (!option) throw new Error(`radio option "${value}" not found`);
        await option.check({ force: true }).catch(async () => { await option.click({ force: true }); });
        return;
      }
      case 'multiselect': {
        const values = this.splitMulti(value);
        const isSelect = await el.evaluate((e: Element) => e.tagName.toLowerCase() === 'select');
        if (isSelect) {
          await el.selectOption(values.map(label => ({ label })));
          return;
        }
        await el.click();                                                   // custom multi-select: open it
        for (const v of values) {
          const re = new RegExp(`^\\s*${flexRegex(v).source}\\s*$`, 'i');
          let option = (await firstInRight(this.page.getByRole('option', { name: re })))
                    ?? (await firstInRight(this.page.getByText(re)));
          if (!option) {                                                    // list closed after the previous pick
            await el.click().catch(() => undefined);
            option = (await firstInRight(this.page.getByRole('option', { name: re })))
                  ?? (await firstInRight(this.page.getByText(re)));
          }
          if (!option) throw new Error(`multi-select option "${v}" not found`);
          await option.click();
        }
        await this.page.keyboard.press('Escape').catch(() => undefined);
        return;
      }
      case 'dropdown': {
        const isSelect = await el.evaluate((e: Element) => e.tagName.toLowerCase() === 'select');
        if (isSelect) {
          await el.selectOption({ label: value }).catch(async () => { await el.selectOption(value); });
          return;
        }
        await el.click();                                                   // custom dropdown: open it
        const option = (await firstInRight(this.page.getByRole('option', { name: exactText })))
                    ?? (await firstInRight(this.page.getByText(exactText)));
        if (!option) throw new Error(`dropdown option "${value}" not found`);
        await option.click();
        return;
      }
      default:                                                              // textbox, textarea, date
        await el.fill(value);
        await el.press('Tab').catch(() => undefined);                       // blur → triggers validation / formatting
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  Rule 24 — discover → compare → populate (always in this order)
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * 24.1  Phase A — DISCOVERY. Reads every field the UI really shows in the right-hand
   * section of the opened form: label, control type and whether it can be edited.
   * Nothing is typed or clicked here.
   */
  private async discoverFormFields(): Promise<UiField[]> {
    const bounds = await this.rightSectionBounds();
    const args = { minX: bounds ? bounds.minX : null, minY: bounds ? bounds.minY : null };

    const scanFn = ({ minX, minY }: { minX: number | null; minY: number | null }) => {
      document.querySelectorAll('[data-fp-idx]').forEach(n => n.removeAttribute('data-fp-idx'));
      const clean = (t: string | null | undefined) =>
        (t || '').replace(/\s+/g, ' ').replace(/\s*[*:]\s*$/, '').trim();
      const ownText = (l: Element) => {
        const c = l.cloneNode(true) as HTMLElement;
        c.querySelectorAll('select, input, textarea, option').forEach(n => n.remove());
        return clean(c.textContent);
      };
      const countControls = (p: Element) => {
        const radios = new Set<string>(); let n = 0;
        p.querySelectorAll('input, select, textarea').forEach(c => {
          const ci = c as HTMLInputElement;
          if (ci.type === 'hidden') return;
          if (ci.type === 'radio') { if (radios.has(ci.name)) return; radios.add(ci.name); }
          n++;
        });
        return n;
      };

      const all = Array.from(document.querySelectorAll('input, select, textarea, [role="combobox"], [role="listbox"]')) as HTMLElement[];
      const out: Array<{ idx: number; label: string; kind: string; disabled: boolean; readOnly: boolean }> = [];
      const seenRadio = new Set<string>();
      let idx = 0; let unlabelled = 0;

      for (const e of all) {
        const h = e as HTMLInputElement;
        const tag = e.tagName.toLowerCase();
        const type = (h.type || '').toLowerCase();
        if (tag === 'input' && ['hidden', 'button', 'submit', 'reset', 'image', 'file'].includes(type)) continue;
        const outer = e.parentElement ? e.parentElement.closest('[role="combobox"], [role="listbox"]') : null;
        if (outer && outer !== e) continue;                                   // inner input of a custom dropdown

        let rect = e.getBoundingClientRect();
        if ((rect.width === 0 || rect.height === 0) && (type === 'checkbox' || type === 'radio')) {
          const l = (h.labels && h.labels[0]) || e.closest('label');          // custom checkbox: the label is what is drawn
          if (l) rect = l.getBoundingClientRect();
        }
        if (rect.width === 0 || rect.height === 0) continue;                  // not visible
        if (minX !== null && minY !== null && (rect.left < minX || rect.top < minY)) continue;   // not in the right section

        const cls = (e.getAttribute('class') || '').toLowerCase();
        const role = (e.getAttribute('role') || '').toLowerCase();
        const popup = (e.getAttribute('aria-haspopup') || '').toLowerCase();
        const ph = (e.getAttribute('placeholder') || '').toLowerCase();
        const multi = (e as HTMLSelectElement).multiple === true || e.getAttribute('aria-multiselectable') === 'true' || /multi/.test(cls);
        let kind = 'textbox';
        if (tag === 'select') kind = multi ? 'multiselect' : 'dropdown';
        else if (tag === 'textarea') kind = 'textarea';
        else if (type === 'checkbox') kind = 'checkbox';
        else if (type === 'radio') kind = 'radio';
        else if (type === 'date' || type === 'datetime-local') kind = 'date';
        else if (type === 'number') kind = 'number';
        else if (type === 'email') kind = 'email';
        else if (type === 'tel') kind = 'phone';
        else if (role === 'combobox' || role === 'listbox' || popup === 'listbox' || /select|dropdown|choices/.test(cls)) kind = multi ? 'multiselect' : 'dropdown';
        else if (/date|calendar|picker/.test(cls) || /mm\/dd|dd\/mm|yyyy/.test(ph)) kind = 'date';

        if (kind === 'radio') { if (seenRadio.has(h.name)) continue; seenRadio.add(h.name); }

        // label: the control's own label first (not for radios: their label is the option text)
        let label = '';
        if (kind !== 'radio') {
          const own = h.labels && h.labels[0];
          if (own) label = ownText(own);
          if (!label) label = clean(e.getAttribute('aria-label'));
          if (!label) {
            const lb = e.getAttribute('aria-labelledby');
            if (lb) label = clean(lb.split(/\s+/).map(id => (document.getElementById(id) || { textContent: '' }).textContent).join(' '));
          }
        }
        if (!label) {                                                          // nearest label-like text around it
          let p = e.parentElement;
          for (let i = 0; i < 5 && p && !label; i++, p = p.parentElement) {
            if (countControls(p) > 1) break;                                   // would belong to a different field
            const cands = Array.from(p.querySelectorAll('legend, label, [class*="label" i]'));
            for (const c of cands) {
              if (c.contains(e) || c.querySelector('input, select, textarea')) continue;
              const ctl = (c as HTMLLabelElement).control as HTMLInputElement | null;
              if (ctl && (ctl.type === 'radio' || ctl.type === 'checkbox')) continue;   // an option's label
              const t = clean(c.textContent);
              if (t && t.length < 120) { label = t; break; }
            }
          }
        }
        if (!label) label = clean(e.getAttribute('placeholder'));
        if (!label) { unlabelled++; continue; }

        const disabled = h.disabled === true || e.hasAttribute('disabled') || e.getAttribute('aria-disabled') === 'true';
        const readOnly = h.readOnly === true || e.hasAttribute('readonly') || e.getAttribute('aria-readonly') === 'true';
        e.setAttribute('data-fp-idx', String(idx));
        out.push({ idx, label, kind, disabled, readOnly });
        idx++;
      }
      return { fields: out, unlabelled };
    };

    // Text-only scan: used when the section shows field NAMES as plain text (no input controls)
    const textFn = ({ minX, minY }: { minX: number | null; minY: number | null }) => {
      document.querySelectorAll('[data-fp-idx]').forEach(n => n.removeAttribute('data-fp-idx'));
      const clean = (t: string | null | undefined) =>
        (t || '').replace(/\s+/g, ' ').replace(/\s*[*:]\s*$/, '').trim();
      const skipTags = new Set(['script', 'style', 'noscript', 'svg', 'path', 'option', 'button', 'head', 'title']);
      const seen = new Set<string>();
      const res: Array<{ idx: number; label: string }> = [];
      let idx = 0;
      for (const e of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
        if (skipTags.has(e.tagName.toLowerCase())) continue;
        const own = Array.from(e.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent || '').join(' ');
        const t = clean(own);
        if (!t || t.length > 120) continue;
        if (/^form fields\s*:?/i.test(t)) continue;
        const rect = e.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const cs = window.getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        if (minX !== null && minY !== null && (rect.left < minX || rect.top <= minY + 4)) continue;
        if (seen.has(t.toLowerCase())) continue;
        seen.add(t.toLowerCase());
        e.setAttribute('data-fp-idx', String(idx));
        res.push({ idx, label: t });
        idx++;
      }
      return res;
    };

    // the form's fields may render a moment after the heading appears
    const runOn = async (target: Page | Frame, a: { minX: number | null; minY: number | null }) => {
      let r = await target.evaluate(scanFn, a);
      for (let i = 0; i < 6 && r.fields.length === 0; i++) {
        await this.page.waitForTimeout(500);
        r = await target.evaluate(scanFn, a);
      }
      return r;
    };

    let target: Page | Frame = this.page;
    let result = await runOn(this.page, args);

    // fields rendered inside an iframe? (no position filter there: the frame has its own coordinates)
    if (result.fields.length === 0) {
      for (const fr of this.page.frames()) {
        if (fr === this.page.mainFrame()) continue;
        const r = await fr.evaluate(scanFn, { minX: null, minY: null }).catch(() => null);
        if (r && r.fields.length > 0) { result = r; target = fr; this.log(`    (fields found inside an iframe: ${fr.url().slice(0, 100)})`); break; }
      }
    }
    if (result.unlabelled > 0) this.log(`    (${result.unlabelled} control(s) without a recognisable label were ignored)`);

    if (result.fields.length > 0) {
      return result.fields.map(f => ({
        label: f.label, kind: f.kind as FieldKind, disabled: f.disabled, readOnly: f.readOnly,
        control: target.locator(`[data-fp-idx="${f.idx}"]`).first(),
      }));
    }

    // no input controls at all → the section lists the field NAMES as text
    const texts = await this.page.evaluate(textFn, args).catch(() => [] as Array<{ idx: number; label: string }>);
    if (texts.length > 0) {
      this.log(`    (no input controls in the right section: field names read as plain text — ${texts.length} item(s))`);
    }
    return texts.map(t => ({
      label: t.label, kind: 'unknown' as const, disabled: false, readOnly: false,
      control: this.page.locator(`[data-fp-idx="${t.idx}"]`).first(),
    }));
  }

  /** What the right-hand section really contains: text lines + HTML + screenshot (for diagnosing). */
  private async dumpRightSection(tag: string): Promise<void> {
    try {
      const heading = this.page.getByText(/^\s*Form Fields\s*:/i).first();
      const box = await heading.boundingBox().catch(() => null);
      this.warn(`    Right section diagnostics for "${tag}": heading visible=${!!box}, frames=${this.page.frames().length}`);
      const html = await heading.evaluate((el: Element) => {
        let p: Element = el;
        for (let i = 0; i < 3 && p.parentElement; i++) p = p.parentElement;      // the panel around the heading
        return p.outerHTML;
      }).catch(() => '');
      const text = await heading.evaluate((el: Element) => {
        let p: Element = el;
        for (let i = 0; i < 3 && p.parentElement; i++) p = p.parentElement;
        return (p as HTMLElement).innerText || '';
      }).catch(() => '');
      this.warn(`    Visible text near the heading: ${text.replace(/\s+/g, ' ').trim().slice(0, 700) || '(none)'}`);
      const safe = tag.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40);
      await test.info().attach(`form-fields-html-${safe}.html`, { body: html.slice(0, 40000) || '(no html)', contentType: 'text/plain' });
      await test.info().attach(`form-fields-${safe}.png`, { body: await this.page.screenshot(), contentType: 'image/png' });
    } catch { /* outside a test, or page closed */ }
  }

  /**
   * Rule 24 for ONE opened form:
   *   A  discover what the UI shows               (24.1)
   *   B  compare with Excel: name + type          (24.2, 24.3)
   *   C  log fields the UI shows but Excel lacks  (24.4)
   *   D  populate matching editable fields, verify, log non-editable (24.5)
   * Nothing is entered before A–C are finished, and no step stops the run.
   */
  private async validateFormFields(a: {
    formset: string; form: ExcelForm; report: ReconciliationReport; populate: boolean;
  }): Promise<void> {
    const { formset, form, report, populate } = a;
    const refOf = (f: ExcelForm['fields'][number]) => `[${formset}] ${form.label} › ${f.label} (Excel row ${f.excelRow ?? '?'})`;
    const norm = (t: string) => t.toLowerCase().replace(/[\u2018\u2019\u2032`]/g, "'").replace(/\s+/g, ' ').replace(/\s*[*:]\s*$/, '').trim();

    // ── A. discovery ────────────────────────────────────────────────────────
    let ui: UiField[] = [];
    try {
      ui = await this.discoverFormFields();
    } catch (err) {
      this.warn(`    ⚠ Field discovery failed (${String(err).split('\n')[0]}) — falling back to label search per Excel field`);
    }
    const textOnly = ui.length > 0 && ui.every(u => u.kind === 'unknown');
    this.log(`  A. Fields shown in the right section for "${form.label}" (${ui.length}): ` +
      (ui.length ? ui.map(u => `${u.label} [${u.kind}${u.disabled || u.readOnly ? ', not editable' : ''}]`).join(' | ') : '(none detected)'));
    if (ui.length === 0) this.warn('    ⚠ Nothing detected in the right section — see the diagnostics below');

    // ── B. compare with Excel ───────────────────────────────────────────────
    type Planned = {
      field: ExcelForm['fields'][number]; control: Locator | null; kind: FieldKind | null;
      disabled: boolean; readOnly: boolean; typeOk: boolean;
    };
    const plan: Planned[] = [];
    const matched = new Set<UiField>();
    let missingHere = 0;

    for (const field of form.fields) {
      report.fieldsChecked++;
      const key = norm(field.label);
      let hit = ui.find(u => !matched.has(u) && norm(u.label) === key);
      if (hit) matched.add(hit);

      const displayOnly = !!hit && hit.kind === 'unknown';
      let control: Locator | null = hit && !displayOnly ? hit.control : null;
      let kind: FieldKind | null = hit && !displayOnly ? (hit.kind as FieldKind) : null;
      let disabled = hit ? hit.disabled : false;
      let readOnly = hit ? hit.readOnly : false;

      if (!hit) {
        // label visible but the control was not discovered (e.g. a display-only value) → resolve from the layout
        const labelLoc = await this.findFieldInRightSection(field.label, 1_500);
        if (!labelLoc) {
          missingHere++;
          const msg = `${refOf(field)} — not shown in the Form Fields section`;
          report.missingFields.push(msg);
          this.warn(`    ✗ Field NOT found: ${msg}`);
          continue;                                                          // skipped: nothing will be entered
        }
        control = await this.resolveControl(field.label, labelLoc, field.fieldId).catch(() => null);
        if (control) {
          const info = await this.inspectControl(control).catch(() => null);
          if (info) { kind = info.kind; disabled = info.disabled; readOnly = info.readOnly; }
        }
      }
      this.log(`    ✓ Field present: ${field.label}`);

      let typeOk = true;
      const expected = this.canonicalType(field.type);
      if (displayOnly) {
        this.log(`    – ${field.label}: the UI shows the field name only (no input control) — type check and data entry skipped`);
      } else if (!control || !kind) {
        if (field.mapping) {
          this.log(`    – ${field.label}: pre-populated display field (no input control) — type check skipped`);
        } else {
          typeOk = false;
          const msg = `${refOf(field)} — no input control found for the field, so the type "${field.type || '?'}" could not be verified`;
          report.fieldTypeMismatches.push(msg);
          this.warn(`    ✗ ${msg}`);
        }
      } else if (expected === 'unknown') {
        this.warn(`    ⚠ Type "${field.type}" in Excel is not recognised — type check skipped for "${field.label}"`);
      } else if (expected === kind) {
        this.log(`    ✓ Field type OK: ${field.label} = ${field.type} (UI: ${kind})`);
      } else if (this.typeCompatible(expected, kind)) {
        this.log(`    ✓ Field type accepted: ${field.label} — Excel ${field.type}, UI is a ${kind} input (not distinguishable from the page)`);
      } else {
        typeOk = false;
        const msg = `${refOf(field)} — type in Excel "${field.type}" but the UI field is a ${kind}`;
        report.fieldTypeMismatches.push(msg);
        this.warn(`    ✗ Field type mismatch: ${msg}`);
      }
      plan.push({ field, control, kind, disabled, readOnly, typeOk });
    }

    // ── C. unexpected fields ────────────────────────────────────────────────
    if (textOnly) {
      this.log('    (unexpected-field detection skipped: the section shows names as plain text, so headings and notes cannot be told apart from fields)');
    }
    for (const u of ui.filter(x => !matched.has(x) && x.kind !== 'unknown')) {
      const msg = `[${formset}] ${form.label} › UI field "${u.label}" (${u.kind}) — shown in the UI but not defined in Excel; no data entered`;
      report.unexpectedFields.push(msg);
      this.warn(`    ✗ Unexpected field: ${msg}`);
    }
    this.log(`  B/C. ${form.fields.length - missingHere}/${form.fields.length} Excel field(s) found, ` +
             `${plan.filter(p => !p.typeOk).length} type problem(s), ${textOnly ? 0 : ui.length - matched.size} unexpected UI field(s)`);
    if (ui.length === 0 || textOnly || missingHere > 0) await this.dumpRightSection(form.label);

    // ── D. populate (only now) ──────────────────────────────────────────────
    for (const p of plan) {
      const { field, control, kind } = p;
      try {
        const current = control && kind ? await this.readControlValue(control, kind) : '';
        const preMapped = !!field.mapping;

        if (preMapped || p.disabled || p.readOnly) {
          const why = preMapped ? `pre-populated from "${field.mapping}"` : p.disabled ? 'disabled' : 'read-only';
          const line = `Form: ${form.label} | Field: ${field.label} | Type: ${field.type || kind || '?'} | Value: ${current || '(empty)'}  [${why}]`;
          report.nonEditableFields.push(line);
          this.log(`    ℹ Not editable — left untouched: ${line}`);
          continue;
        }
        if (!populate) continue;
        if (!field.testData) {
          const line = `Form: ${form.label} | Field: ${field.label} | Type: ${field.type || kind || '?'} (Excel row ${field.excelRow ?? '?'})`;
          report.noTestDataFields.push(line);
          this.log(`    – No test data provided in Excel: ${line} — existence and type validated, nothing entered`);
          continue;
        }
        if (!control || !kind) { continue; }                                 // already reported in phase B
        if (!p.typeOk) {
          this.warn(`    ⚠ Not populated: ${field.label} — field type differs from Excel (reported above)`);
          continue;
        }

        try {
          await this.enterValue(control, kind, field.testData);
        } catch (err) {
          const msg = `${refOf(field)} — editable ${kind} could not be populated with "${field.testData}": ${String(err).split('\n')[0]}`;
          report.populationFailures.push(msg);
          this.warn(`    ✗ ${msg}`);
          continue;
        }

        const after = await this.readControlValue(control, kind);
        if (this.valuesMatch(kind, field.testData, after)) {
          report.fieldsPopulated++;
          this.log(`    ✓ Populated and verified: ${field.label} = "${field.testData}"`);
        } else {
          const msg = `${refOf(field)} — expected "${field.testData}" after entry but the UI shows "${after}"`;
          report.valueMismatches.push(msg);
          this.warn(`    ✗ Value mismatch: ${msg}`);
        }
      } catch (err) {
        const msg = `${refOf(field)} — field processing failed: ${String(err).split('\n')[0]}`;
        report.populationFailures.push(msg);
        this.warn(`    ✗ ${msg}`);
      }
    }
    this.log(`  ${missingHere === 0 ? '✓' : '✗'} ${form.label}: ${form.fields.length - missingHere}/${form.fields.length} field(s) found`);
  }

  /** Clicks View Form Fields and waits for the panel (re-clicks once if it toggled closed). */
  private async openFormFieldsPanel(): Promise<boolean> {
    // Open = the Forms list (#form-group-panelDynamicButtons), the panel title "Form Fields",
    // or a "Form Fields: <form>" heading is visible
    const opened = () => this.formsListContainer.first()
      .or(this.page.getByText(/^\s*Form Fields\s*$/i).first())
      .or(this.page.getByText(/^\s*Form Fields\s*:/i).first())
      .first()
      .waitFor({ state: 'visible', timeout: 6_000 }).then(() => true, () => false);

    await this.viewFormFieldsButton.click();
    if (await opened()) return true;
    await this.viewFormFieldsButton.click();
    return opened();
  }

  /**
   * Validates EVERY applicable Excel row against the UI and returns a
   * consolidated report. Never stops at the first miss.
   *
   * @param rows            from loadApplicableRows()
   * @param testInfo        optional — attaches the report to the test
   * @param failOnMismatch  fail the test at the END if anything is missing (default true)
   */
  async reconcileFormsWithUi(
    rows:            FormManifestRow[],
    testInfo?:       TestInfo,
    failOnMismatch = true,
    /** true → forms with NO fields in Excel must ALSO appear in the Forms list (default: not required) */
    fieldlessFormsMustBeInList = false,
    /** true → editable fields are filled with the Excel "Test Data" value (default) */
    populateFields = true,
    /** true → fields shown in the UI but not defined in Excel count as failures (default); false → logged only */
    unexpectedFieldsAreIssues = true,
  ): Promise<ReconciliationReport> {

    const report: ReconciliationReport = {
      state: '', rowsEvaluated: rows.length, formsChecked: 0, formsWithoutFields: 0, fieldsChecked: 0,
      missingMandatoryForms: [], missingOptionalForms: [], formsNotInFormsList: [], formsNotOpened: [], missingFormsets: [],
      missingFields: [], unverifiedFields: [], unrecognisedCategoryRows: [],
      fieldTypeMismatches: [], populationFailures: [], valueMismatches: [], nonEditableFields: [], noTestDataFields: [], unexpectedFields: [], fieldsPopulated: 0,
      text: '', totalIssues: 0,
    };

    // Category values that are neither Mandatory nor Optional (reported, not guessed)
    for (const r of rows) {
      if (!/^\s*(mandatory|optional)\s*$/i.test(r.categoryRaw ?? r.category)) {
        report.unrecognisedCategoryRows.push(
          `Excel row ${r.excelRow ?? '?'}: Category="${r.categoryRaw ?? ''}" (treated as Optional)`,
        );
      }
    }

    const forms    = this.buildExcelForms(rows);
    const formsets = Array.from(new Set(forms.map(f => f.formset)));

    for (const formset of formsets) {
      this.log(`══ Reconciling formset "${formset}" ══`);
      const formsetForms = forms.filter(f => f.formset === formset);

      // Form Set must exist in the UI; if not, log it and continue with the next one
      const radioShown = await this.formsetRadio(formset)
        .waitFor({ state: 'attached', timeout: 5_000 }).then(() => true, () => false);
      if (!radioShown) {
        const msg = `[${formset}] Form Set applies in Excel for the selected state but has no radio button in the UI ` +
                    `(${formsetForms.length} form(s) not validated)`;
        report.missingFormsets.push(msg);
        this.warn(`  ✗ ${msg}`);
        for (const form of formsetForms) {
          report.unverifiedFields.push(`[${formset}] ${form.label} — Form Set not in UI`);
        }
        continue;
      }
      await this.selectFormset(formset);

      // ── Phase 1: each form must be in the section of ITS OWN category ─────
      const present: ExcelForm[] = [];

      for (const form of formsetForms) {
        report.formsChecked++;
        const isMandatory = form.category === 'Mandatory';
        const section     = isMandatory ? this.mandatoryFormsSection : this.optionalFormsSection;
        const sectionName = isMandatory ? 'Mandatory' : 'Optional';

        if (await this.isListed(section, form.label)) {
          present.push(form);
          this.log(`  ✓ ${sectionName} form present in ${sectionName} Forms: ${form.label}`);
          continue;
        }

        // Helpful hint when the form exists, but in the OTHER section
        const otherSection = isMandatory ? this.optionalFormsSection : this.mandatoryFormsSection;
        const inOther = await this.isListed(otherSection, form.label, 1_500);

        const msg =
          `[${formset}] ${form.label} (Excel row ${form.excelRows.join(',')}, Category="${form.categoryRaw}")` +
          (inOther
            ? ` — NOT in ${sectionName} Forms, but IS in ${isMandatory ? 'Optional' : 'Mandatory'} Forms: check the Category in Excel`
            : ` — NOT found in ${sectionName} Forms`);
        (isMandatory ? report.missingMandatoryForms : report.missingOptionalForms).push(msg);
        this.warn(`  ✗ ${msg}`);

        // Fields can only be validated once the form is found in the right section
        for (const f of form.fields) {
          report.unverifiedFields.push(`[${formset}] ${form.label} › ${f.label} (Excel row ${f.excelRow ?? '?'}) — form not found in ${sectionName} Forms`);
        }
      }

      // ── Phase 2: Select All → View Form Fields → same forms must be in the list ──
      //    (forms found in Phase 1 only)
      report.formsWithoutFields += present.filter(f => f.fields.length === 0).length;
      if (present.length === 0) continue;

      // 2a. Select All (Optional Forms) so every optional form is selected
      if (present.some(f => f.category === 'Optional')) {
        await this.selectAllOptionalForms();
      }

      // 2b. View Form Fields
      if (!(await this.openFormFieldsPanel())) {
        for (const form of present) {
          const needed = form.fields.length > 0 || fieldlessFormsMustBeInList;
          if (!needed) continue;
          report.formsNotInFormsList.push(`[${formset}] ${form.label} — "Form Fields" panel did not open`);
          for (const f of form.fields) {
            report.unverifiedFields.push(`[${formset}] ${form.label} › ${f.label} (Excel row ${f.excelRow ?? '?'}) — Form Fields panel did not open`);
          }
        }
        continue;
      }

      // 2c. Every form verified in Phase 1 must be in the Forms list.
      //     Forms WITHOUT fields in Excel are not required to be there (unless
      //     fieldlessFormsMustBeInList is true); forms WITH fields are validated below.
      {
        const expected = (cat: Category) =>
          present.filter(f => f.category === cat && (f.fields.length > 0 || fieldlessFormsMustBeInList)).length;
        const skipped = present.filter(f => f.fields.length === 0 && !fieldlessFormsMustBeInList).length;
        this.log(
          `Forms list check for "${formset}": expecting ${expected('Mandatory')} Mandatory + ` +
          `${expected('Optional')} Optional form(s) in the list; ${skipped} form(s) skipped (no fields in Excel)`,
        );
      }

      // What the Forms list actually contains (helps spot label-format differences)
      try {
        const entries = (await this.formsListContainer.getByRole('button').allInnerTexts())
          .concat(await this.formsListContainer.locator('li').allInnerTexts())
          .map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
        this.log(`Forms list (#form-group-panelDynamicButtons) shows ${new Set(entries).size} entr(ies): ` +
                 [...new Set(entries)].slice(0, 80).join(' | '));
      } catch { /* list container not present */ }

      let shotTaken = false;
      for (const form of present) {
        const hasFields = form.fields.length > 0;
        const item = await this.findFormInList(form.label);   // left "Forms" list only

        if (!item) {
          if (!hasFields && !fieldlessFormsMustBeInList) {
            this.log(`  – ${form.label}: no fields in Excel, not in Forms list (not required)`);
            continue;
          }
          const msg = `[${formset}] ${form.label} (Excel row ${form.excelRows.join(',')}) is in the ${form.category} section but NOT in the Forms list after View Form Fields` +
                      (hasFields ? ` (${form.fields.length} field(s) in Excel)` : '');
          report.formsNotInFormsList.push(msg);
          this.warn(`  ✗ ${msg}`);
          this.warn(`    (matches for this text anywhere on the page: ${await this.page.getByText(flexRegex(form.label)).count()}; ` +
                    `"Form Fields" panel top y=${Math.round(await this.panelTopY())})`);
          try {   // one screenshot per formset to show what the list looked like
            if (!shotTaken) {
              shotTaken = true;
              await this.dumpFormsList(formset);
              await test.info().attach(`forms-list-${formset}.png`, { body: await this.page.screenshot(), contentType: 'image/png' });
            }
          } catch { /* outside a test */ }
          for (const f of form.fields) {
            report.unverifiedFields.push(`[${formset}] ${form.label} › ${f.label} (Excel row ${f.excelRow ?? '?'}) — form not in Forms list`);
          }
          continue;
        }
        this.log(`  ✓ In Forms list: ${form.label}`);
        // Every form found in the list is clicked (with or without fields) to prove it is clickable

        // 2d. CLICK the form: its "Form Fields: <form>" details must open
        const headingFor = (text: string) => this.page
          .getByText(new RegExp(`Form Fields:\\s*${flexRegex(text).source}`, 'i')).first()
          .waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
        const idOnly = form.label.split(' - ')[0];          // heading may truncate the long name
        const headingShown = async () =>
          (await headingFor(form.label)) || (idOnly !== form.label && (await headingFor(idOnly)));

        this.log(`  → Clicking in Forms list: ${form.label} (visible=${await item.isVisible().catch(() => false)}, enabled=${await item.isEnabled().catch(() => false)})`);
        let opened = false;
        let clickedWith = '';
        let attemptNo = 0;
        const attempts: Array<() => Promise<unknown>> = [
          () => item.click({ timeout: 5_000 }),                                   // the text itself
          () => item.locator('xpath=ancestor::*[self::li or self::tr or self::a or self::button or @role="button" or @role="option" or @role="listitem"][1]')
                    .click({ timeout: 3_000 }),                                   // its row
          () => item.click({ force: true }),                                      // overlays / icons on top
          async () => {                                                           // real mouse click on the row's centre
            const b = await item.boundingBox();
            if (b) await this.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
          },
        ];
        const attemptNames = ['text click', 'row click', 'force click', 'mouse click'];
        for (const attempt of attempts) {
          attemptNo++;
          await item.scrollIntoViewIfNeeded().catch(() => undefined);
          await attempt().catch(() => undefined);
          if (await headingShown()) { opened = true; clickedWith = attemptNames[attemptNo - 1]; break; }
        }

        if (!opened) {
          const msg = `[${formset}] ${form.label} (Excel row ${form.excelRows.join(',')}) — NOT CLICKABLE: clicked in the Forms list (4 attempts) but its "Form Fields: …" details did not open`;
          report.formsNotOpened.push(msg);
          this.warn(`  ✗ ${msg}`);
          for (const f of form.fields) {
            report.unverifiedFields.push(`[${formset}] ${form.label} › ${f.label} (Excel row ${f.excelRow ?? '?'}) — form did not open`);
          }
          continue;
        }
        this.log(`  ✓ Clickable — clicked and opened (${clickedWith}): ${form.label}`);
        if (!hasFields) continue;

        // 2e. Rule 24: discover the UI fields → compare with Excel → log → populate → verify
        this.log(`  Fields of "${form.label}" (heading "Form Fields: ${idOnly}" is open)`);
        await this.validateFormFields({ formset, form, report, populate: populateFields });
      }
    }

    // ── Consolidated report ──────────────────────────────────────────────────
    const list = (title: string, items: string[]) =>
      `${title} (${items.length})\n` + (items.length ? items.map(i => `   ✗ ${i}`).join('\n') : '   none');

    const formsNotFound = [
      ...report.missingMandatoryForms, ...report.missingOptionalForms, ...report.formsNotInFormsList,
      ...report.formsNotOpened,
    ];
    const fieldsNotFound = [...report.missingFields, ...report.unverifiedFields];

    report.totalIssues =
      report.missingMandatoryForms.length + report.missingOptionalForms.length +
      report.formsNotInFormsList.length   + report.formsNotOpened.length +
      report.missingFields.length         + report.missingFormsets.length +
      report.fieldTypeMismatches.length   + report.populationFailures.length +
      report.valueMismatches.length       + (unexpectedFieldsAreIssues ? report.unexpectedFields.length : 0);

    report.text = [
      '════════ EXCEL ⇄ UI RECONCILIATION REPORT ════════',
      `Excel rows evaluated : ${report.rowsEvaluated}`,
      `Distinct forms       : ${report.formsChecked}  (${report.formsWithoutFields} presence-only: no fields in Excel)`,
      `Fields checked       : ${report.fieldsChecked}  (${report.fieldsPopulated} populated with Excel test data)`,
      '',
      list('0. FORM SETS IN EXCEL BUT NOT IN UI', report.missingFormsets),
      '',
      list('1. MISSING MANDATORY FORMS (Excel Category = Mandatory, not in Mandatory Forms)', report.missingMandatoryForms),
      '',
      list('2. MISSING OPTIONAL FORMS (Excel Category = Optional, not in Optional Forms)', report.missingOptionalForms),
      '',
      list('3. FORMS WITH FIELDS NOT SHOWN IN THE "FORMS" LIST (View Form Fields)', report.formsNotInFormsList),
      '',
      list('3b. FORMS IN THE LIST THAT DID NOT OPEN WHEN CLICKED', report.formsNotOpened),
      '',
      list('4. MISSING FIELDS (form found, field not shown under it)', report.missingFields),
      '',
      list('4b. FIELD TYPE MISMATCHES (Excel Type ≠ UI control)', report.fieldTypeMismatches),
      '',
      list('4c. EDITABLE FIELDS THAT COULD NOT BE POPULATED', report.populationFailures),
      '',
      list('4g. UNEXPECTED FIELDS (shown in the UI, not defined in Excel; never populated)', report.unexpectedFields),
      '',
      list('4d. VALUE MISMATCHES AFTER ENTRY (UI value ≠ Excel test data)', report.valueMismatches),
      '',
      `4e. NON-EDITABLE / PRE-POPULATED FIELDS — logged only, not modified (${report.nonEditableFields.length})\n` +
        (report.nonEditableFields.length ? report.nonEditableFields.map(i => `   • ${i}`).join('\n') : '   none'),
      '',
      `4f. FIELDS WITH NO TEST DATA IN EXCEL — existence and type checked only (${report.noTestDataFields.length})\n` +
        (report.noTestDataFields.length ? report.noTestDataFields.map(i => `   • ${i}`).join('\n') : '   none'),
      '',
      list('5. FORMS PRESENT IN EXCEL BUT NOT FOUND IN UI (1 + 2 + 3 + 3b)', formsNotFound),
      '',
      list('6. FIELDS PRESENT IN EXCEL BUT NOT FOUND IN UI (4 + fields that could not be checked)', fieldsNotFound),
      ...(report.unrecognisedCategoryRows.length
        ? ['', list('WARNING: ROWS WITH UNRECOGNISED CATEGORY', report.unrecognisedCategoryRows)]
        : []),
      '',
      report.totalIssues === 0 ? 'RESULT: PASS — Excel and UI match' : `RESULT: FAIL — ${report.totalIssues} discrepancy(ies)`,
      '═══════════════════════════════════════════════════',
    ].join('\n');

    this.log('\n' + report.text);
    if (testInfo) {
      await testInfo.attach('forms-reconciliation-report', { body: report.text, contentType: 'text/plain' });
    }

    if (failOnMismatch) {
      expect(report.totalIssues, report.text).toBe(0);
    }
    return report;
  }
}

// ── Utility ───────────────────────────────────────────────────────────────────

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive text matcher; tolerates extra whitespace and ' vs ’ apostrophes. */
function flexRegex(text: string): RegExp {
  const body = escapeRegex(text.trim()).replace(/\s+/g, '\\s+').replace(/['’]/g, "['’]");
  return new RegExp(body, 'i');
}
