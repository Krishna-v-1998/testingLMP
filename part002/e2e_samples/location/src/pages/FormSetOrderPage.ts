/**
 * FormSetOrderPage.ts
 *
 * Page Object for the "Form Set Order" tab within a Quote / Binder / Policy.
 * Handles form reordering and finalization.
 */

import { type Locator, expect } from '@playwright/test';
import { BasePage }             from './base/BasePage';

export class FormSetOrderPage extends BasePage {

  get tabFormSetOrder(): Locator {
    return this.page.getByRole('tab', { name: /form\s*set\s*order/i });
  }

  get btnFinalize(): Locator {
    return this.page.getByRole('button', { name: /^finalize$/i });
  }

  /**
   * Row for a given form number or name in the Form Set Order list.
   */
  formOrderRow(formNumberOrName: string): Locator {
    return this.page.getByRole('row').filter({ hasText: formNumberOrName }).first();
  }

  /**
   * All order rows that belong to a specific formset section.
   *
   * Strategy (tries widest to narrowest):
   *  1. A container element whose heading/label contains the formset name —
   *     returns all descendant form-order rows inside it.
   *  2. Falls back to all rows on the page that follow a heading containing
   *     the formset name and precede the next heading.
   *
   * Callers should handle the case where the returned locator has count 0
   * (formset grouping not present in the DOM).
   */
  formOrderRowsInFormset(formsetName: string): Locator {
    // Try a semantic container first (section, fieldset, article, div[data-formset])
    const container = this.page
      .locator('section, fieldset, article, [data-formset], [class*="formset"], [class*="Formset"]')
      .filter({ hasText: formsetName })
      .first();

    return container.locator(
      '[data-testid="form-order-row"], .form-order-row, [class*="formOrderRow"], [class*="order-row"], tr'
    );
  }

  moveUpBtn(formNumberOrName: string): Locator {
    return this.formOrderRow(formNumberOrName).getByRole('button', { name: /move\s*up|↑/i });
  }

  moveDownBtn(formNumberOrName: string): Locator {
    return this.formOrderRow(formNumberOrName).getByRole('button', { name: /move\s*down|↓/i });
  }

  async goToFormSetOrderTab(): Promise<void> {
    this.log('Going to Form Set Order tab');
    await this.tabFormSetOrder.click();
    await this.page.waitForLoadState('networkidle');
  }

  async clickFinalize(): Promise<void> {
    this.log('Clicking Finalize on Form Set Order');
    await this.btnFinalize.click();
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Reorders forms to match the desired order by clicking Move Up / Move Down.
   * PLACEHOLDER: requires confirmation of exact DOM structure.
   */
  async reorderForms(desiredOrder: string[]): Promise<void> {
    this.log(`Reordering forms to: ${desiredOrder.join(', ')}`);
    // TODO: implement after DOM structure confirmed
    throw new Error(
      'FormSetOrderPage.reorderForms() is a placeholder. ' +
      'Inspect the live DOM to confirm row drag-and-drop vs. move buttons.',
    );
  }
}
