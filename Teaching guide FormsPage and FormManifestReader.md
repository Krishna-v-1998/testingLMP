# Teaching guide: how FormsPage.ts and FormManifestReader.ts work, line by line

This guide teaches the ideas first, then walks through the code in the order it runs. Each code block is followed by what every line does and why it is written that way.

---

# Part 0 — Ideas you need first

## 0.1 The big picture

```
Excel file ──► FormManifestReader ──► rows/forms in memory ──► FormsPage ──► clicks and checks the real UI ──► report
```

- **FormManifestReader** only deals with Excel. It never touches the browser.
- **FormsPage** only deals with the browser. It asks the reader for data, then compares it with what is on screen.

## 0.2 `async` / `await` / Promise
Anything that takes time (reading a file, clicking, waiting for a page) returns a **Promise**, which means "the result will arrive later".
- `await x` pauses *this function* until the promise finishes, then gives you the result.
- A function that uses `await` must be marked `async`, and it returns a Promise itself.
- If you forget `await`, the code carries on before the click or read has finished. That is the most common source of flaky tests.

## 0.3 Locator
In Playwright, `page.getByText('x')` does **not** search the page immediately. It returns a *Locator*, a description of how to find something. The search happens only when you act on it (`click()`, `isVisible()`, `count()`) and it re-runs every time. That is why Playwright tolerates elements that appear late.
Useful locator tools used in this code:
- `.first()` / `.nth(i)`: pick one match.
- `.filter({ has: X })`: keep only elements that contain X.
- `.filter({ hasNot: X })`: keep only elements that do NOT contain X.
- `.or(other)`: match this locator or the other one.
- `.locator('xpath=...')`: find with an XPath expression.

## 0.4 `expect` vs `expect.soft`
- `expect(...)` fails the test at once and stops it.
- `expect.soft(...)` records the failure, lets the test keep running, and fails the test at the end. This code uses it so a single missing form does not hide the problems that follow.

## 0.5 Regular expressions (regex)
`/^\s*Mandatory Forms\s*$/i` means: the start of the text (`^`), any whitespace (`\s*`), the words, any whitespace, the end of the text (`$`), ignoring case (`i`). Using regexes lets the code match text that differs by spacing or capital letters.

## 0.6 TypeScript symbols used a lot
| Symbol | Meaning |
|---|---|
| `a ?? b` | use `a`, unless it is `null` or `undefined`, then use `b` |
| `a?.b` | read `b` only if `a` exists, otherwise `undefined` |
| `x!` | "trust me, this is not null" (turns off a null check) |
| `Map` | a key → value dictionary |
| `Set` | a list with no duplicates |
| `type` / `interface` | describes the shape of an object; erased when the code runs |
| `private` | usable only inside this class |
| `get name()` | a property that runs code when you read it (`this.formsTab`, with no brackets) |

---

# Part 1 — FormManifestReader.ts

## 1.1 The constants

```ts
const SHEET_NAME = 'Forms';

const COL_MAP: Record<string, keyof FormManifestRow> = {
  product:          'product',
  subsegment:       'subSegment',
  ...
  fields:           'fieldLabel',
  fieldid:          'fieldId',
  type:             'fieldType',
  mapping:          'mapping',
};
```
- `SHEET_NAME`: the sheet to read. If it is missing, the code falls back to the first sheet.
- `COL_MAP` translates **Excel header text → property name in code**. Notice the keys are lower-case with no spaces. Later, each header is cleaned the same way (`"Sub Segment"` → `subsegment`) and looked up here. A header that is not in the map is simply ignored. Because the file lists a few spellings of the same header, small typos do not break it.
- `Record<string, keyof FormManifestRow>` tells TypeScript the keys are strings and the values must be real property names, so a typo in a value is caught at compile time.

## 1.2 The class

```ts
export class FormManifestReader {
  private rows: FormManifestRow[] = [];
  private loaded = false;
  constructor(private readonly excelPath: string) {}
```
- `rows`: every parsed Excel row, filled once.
- `loaded`: a flag so the file is only read once.
- `constructor(private readonly excelPath: string) {}`: the shorthand `private readonly` creates the property and assigns the argument in one step. The `{}` body is empty because nothing else is needed.

## 1.3 `ensureLoaded()` — reading the Excel file

```ts
if (this.loaded) return;
```
If the file was already read, stop. This is what makes repeated calls cheap.

```ts
const resolvedPath = path.isAbsolute(this.excelPath)
  ? this.excelPath
  : path.resolve(process.cwd(), this.excelPath);
```
If the path is absolute (`C:\...`) use it. Otherwise it is relative, so attach it to the current working directory (`process.cwd()`, the folder you run Playwright from). That is why `test-data/form-manifest.xlsx` works from the project root.

```ts
const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(resolvedPath);
```
Creates an empty workbook object and loads the file into it. `await` is needed because reading a file takes time.

```ts
const sheet = workbook.getWorksheet(SHEET_NAME) ?? workbook.worksheets[0];
if (!sheet) throw new Error(...);
```
Take the sheet called `Forms`; if there is none (`??`), take the first sheet. If the workbook has no sheets at all, stop with a clear error. A warning is logged when the fallback is used.

```ts
const colIndex: Partial<Record<keyof FormManifestRow, number>> = {};
const headerRow = sheet.getRow(1);
headerRow.eachCell((cell, colNumber) => {
  const header = String(cell.value ?? '').replace(/\s+/g, '').toLowerCase();
  const prop   = COL_MAP[header];
  if (prop) colIndex[prop] = colNumber;
});
```
This builds a lookup of "which column holds which property".
1. `colIndex` starts empty.
2. `getRow(1)` is the header row.
3. For every header cell: convert its value to text (`?? ''` guards against empty cells), remove all spaces (`replace(/\s+/g, '')`), lower-case it.
4. Look it up in `COL_MAP`. If it is known, store its column number. For example, `colIndex.fieldLabel = 12`.

The result is that the reader finds columns **by header name, not by position**, so you can reorder the Excel columns.

```ts
let prev: FormManifestRow | undefined;
sheet.eachRow((row, rowNumber) => {
  if (rowNumber === 1) return;
```
`prev` remembers the previous data row. `eachRow` runs the function for every row, and `return` inside it only skips that one row (the header).

```ts
const get = (prop) => {
  const idx = colIndex[prop];
  if (idx === undefined) return '';
  const cell = row.getCell(idx);
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map(rt => rt.text).join('').trim();
    if ('result' in value)   return String(value.result ?? '').trim();
    if ('text' in value)     return String(value.text ?? '').trim();
    if (value instanceof Date) return value.toLocaleDateString('en-US');
  }
  return String(value).trim();
};
```
`get('formName')` returns the cleaned text of that column for the current row.
- Column not found → `''`.
- Empty cell → `''`.
- Excel cells are not always plain text: a cell with mixed formatting is `richText` (joined back into one string), a formula cell is `{ result }` (we want the calculated result), a hyperlink is `{ text }`, and a date is a `Date` object.
- Anything else is converted to text and trimmed.

```ts
const rowData: FormManifestRow = {
  product: get('product'),
  ...
  formOrder: Number(get('formOrder')) || 0,
  category: (/^\s*mandatory\s*$/i.test(get('category')) ? 'Mandatory' : 'Optional') as Category,
  statesApplicableRaw: get('statesApplicableRaw') || 'ALL',
  ...
  excelRow: rowNumber,
  categoryRaw: get('category'),
};
```
- `Number(...) || 0`: convert to a number, and use 0 if the result is `NaN` or 0.
- **Category**: the regex test is true only when the cell says exactly "mandatory" in any capitalisation. Anything else becomes `Optional`. `categoryRaw` keeps what Excel really said, so the report can show it.
- `|| 'ALL'`: an empty States cell means "applies to all states".
- `excelRow` lets the report say "Excel row 17".

```ts
const hasFormIdentity = !!(rowData.formName || rowData.lotusNotesFormId || rowData.unqorkFormNumber);
if (!hasFormIdentity && prev) {
  rowData.formName = prev.formName; ... (and the other form-level columns)
}
```
`!!x` turns any value into true/false. If this row has **no name, no Lotus ID and no Unqork number**, it is a continuation row: the author only typed the next field and left the form columns blank (as in a merged cell). So those form-level values are copied from the row above.

```ts
if (!rowData.product && !rowData.unqorkFormNumber && !rowData.formName && !rowData.fieldLabel) return;
prev = rowData;
this.rows.push(rowData);
```
Skip rows that are completely empty, otherwise remember this row and add it to the list.

After the loop, `this.loaded = true`.

## 1.4 `filterRows()` — which rows apply?

```ts
const norm = (s: string) => s.trim().toLowerCase();
return this.rows.filter(row => { ... });
```
`filter` keeps a row when the function returns `true`. Each check below returns `false` to throw the row out.

```ts
if (opts.product && norm(row.product) !== norm(opts.product)) return false;
```
Only checked if a product was requested (`opts.product &&`). Case and spaces are ignored.

```ts
const txList = row.transactionRaw.split(/[|/,;]/).map(t => norm(t.trim())).filter(Boolean);
if (!txList.includes(norm(opts.transaction))) return false;
```
Split `Quote|Binder` into `['quote','binder']`. `.filter(Boolean)` removes empty pieces. Keep the row only if the wanted transaction is in the list.

```ts
const states = row.statesApplicableRaw.split(/[|,;]/).map(s => s.trim().toUpperCase()).filter(Boolean);
if (!states.includes('ALL') && !states.includes(opts.state.toUpperCase())) return false;
```
`NY|TX|CA` → `['NY','TX','CA']`. The row is kept when the list contains `ALL`, or contains the selected state. Example: state `NY` keeps rows `NY`, `NY|TX|CA` and `All`, and drops `CA`.

## 1.5 `buildEntries()` — many rows become one form

```ts
const formKey = (r) => `${r.product}||${r.subSegment}||${r.formset}||${r.unqorkFormNumber}||${r.lotusNotesFormId}||${r.formName}||${r.category}`;
```
A "fingerprint" of a form. Two rows with the same fingerprint are the same form. Earlier the key used only the Unqork number; when that was blank every form collapsed into one, which is why only the first form was validated.

```ts
const entryMap = new Map<string, FormEntry>();
for (const row of rows) {
  const key = formKey(row);
  if (!entryMap.has(key)) { entryMap.set(key, { ...new form with fields: [] ... }); }
```
First time a fingerprint is seen, create the form with an empty field list. `displayLabel` is built as `` `${lotusNotesFormId} - ${formName}` ``, exactly the text shown in the UI.

```ts
const fieldLabel = row.fieldLabel?.trim();
if (!fieldLabel) continue;
```
A row that has no field text adds nothing to the form; skip to the next row.

```ts
if (fieldType === 'statement') entryMap.get(key)!.requiredStatements.push(fieldLabel);
else entryMap.get(key)!.fields.push({ fieldLabel, fieldId, fieldType, mapping });
```
`statement` rows hold text that appears in the printed PDF, not a UI field, so they go in a separate list. Everything else is a field. `entryMap.get(key)!` — the `!` is safe because the entry was just created above.

`Array.from(entryMap.values())` turns the map back into a normal list.

## 1.6 `getFormsetGroups()`
Filter → build forms → group by formset name (a `Map` from name to `{ mandatoryForms, optionalForms }`) → push each form into the right list by its category → sort each list by `formOrder` (`a.formOrder - b.formOrder` sorts ascending) → return the groups.

## 1.7 `getManifestReader()`

```ts
const _cache = new Map<string, FormManifestReader>();
export function getManifestReader(excelPath) {
  if (!_cache.has(excelPath)) _cache.set(excelPath, new FormManifestReader(excelPath));
  return _cache.get(excelPath)!;
}
```
One reader per file path, created on the first request and reused afterwards, so the Excel file is opened only once per test run.

---

# Part 2 — FormsPage.ts

## 2.1 Class setup

```ts
export class FormsPage extends BasePage {
  private readonly manifestPath: string | undefined;
  constructor(page, manifestPath?: string) {
    super(page);
    this.manifestPath = manifestPath;
  }
```
- `extends BasePage` gives this class `this.page`, `this.log()` and `this.warn()`.
- `super(page)` must run first; it hands the Playwright page to the parent class.
- `manifestPath?` is optional. Without it you can still use the UI methods, but not the Excel loading methods.

## 2.2 `loadFormsetGroups()`

```ts
if (!this.manifestPath) throw new Error('...');
const reader = getManifestReader(this.manifestPath);
const groups = await reader.getFormsetGroups(product, subSegment, transaction, state);
for (const g of groups) this.log(...);
return groups;
```
Fail with a helpful message if no path was given; get the shared reader; await the groups; log how Excel classified each form (so a wrong category shows up in the log before anything is tested); return the groups. If `return groups;` is missing, the caller receives `undefined`, and `formsetGroups.length` throws "Cannot read properties of undefined".

## 2.3 Navigation

```ts
async gotoFormsTab() {
  await this.formsTab.click();
  await this.page.waitForLoadState('networkidle');
}
```
Click the tab, then wait until the browser has had no network traffic for a short while, which means the page finished loading.

```ts
get formsTab(): Locator {
  return this.page
    .getByRole('tab', { name: /^\s*(0?2\s*)?forms\s*$/i })
    .or(this.page.locator('button, [role="button"]').filter({ hasText: /^\s*(0?2\s*)?forms\s*$/i }))
    .first();
}
```
The regex means: the text is exactly "forms" or "02 forms" (the `(0?2\s*)?` part is optional), case-insensitive. Because it has to match the **whole** text, it cannot accidentally match "Forms Preview" or "Form Set Order". It first looks for a real tab, or else any button with that text; `.first()` picks one.

```ts
formsetRadio(name) {
  return this.page.getByRole('radio', { name })
    .or(this.page.locator('label').filter({ hasText: name }).locator('input[type="radio"]'))
    .first();
}
```
Finds the radio by its accessible name, or a radio inside a label containing the name.

## 2.4 Finding the Mandatory and Optional sections

```ts
get mandatoryFormsSection(): Locator {
  return this.page
    .locator('section, div, fieldset')
    .filter({ has: this.page.getByText(/^\s*Mandatory Forms\s*$/i) })
    .filter({ hasNot: this.page.getByText(/^\s*Optional Forms/i) })
    .first();
}
```
Read it as a sentence: "among all sections, divs and fieldsets, keep those that **contain** the text 'Mandatory Forms', then drop those that **also contain** 'Optional Forms', then take the first".
Why this works: a big wrapper div contains both headings, so it is removed by the second filter. The smallest container that holds only the Mandatory heading remains. Searching inside it can never hit an Optional checkbox. That is what keeps a form that appears in both sections from being counted in the wrong one. The Optional version is the mirror image.

## 2.5 `verifyMandatoryForms()`

```ts
for (const group of groups) {
  const { mandatoryForms } = group;
  ...
  for (const form of mandatoryForms) {
    const label = form.displayLabel || form.formName;
    const formRow = this.mandatoryFormsSection.getByText(label).first();
    await expect.soft(formRow, `message`).toBeVisible({ timeout: 10_000 });
  }
}
```
- `const { mandatoryForms } = group` pulls one property out of the object.
- `displayLabel || formName`: use the label, or the name if the label is empty.
- It searches **inside the Mandatory section only**, then asserts the text is visible, waiting up to 10 seconds. `10_000` is just `10000` written readably.
- It is a soft assertion, so the loop carries on after a failure.

`verifyOptionalForms` is identical but uses the Optional section.

## 2.6 `selectAllOptionalForms()`

```ts
const selectAll = section.getByRole('checkbox', { name: /select all/i }).first();
try {
  if (!(await selectAll.isChecked())) await selectAll.check({ force: true });
} catch {
  await section.getByText(/^\s*Select All\s*$/i).first().click();
}
```
Find the Select All checkbox; if it is not ticked, tick it. `force: true` skips Playwright's "is anything covering it" check, which is needed for custom checkboxes hidden under a label. If anything throws, fall back to clicking the text "Select All".

```ts
const boxes = section.getByRole('checkbox');
for (let i = 0; i < total; i++) {
  const box = boxes.nth(i);
  if (await box.isDisabled().catch(() => false)) continue;
  if (await box.isChecked().catch(() => true)) continue;
  await box.check({ force: true }).catch(async () => { await box.click({ force: true }); });
}
```
Walk through every checkbox in the Optional section. Skip disabled ones and ones already ticked. `.catch(() => false)` converts an error into a harmless default. Otherwise tick it, and if `check` fails, click it. This second pass exists because "Select All" does not always tick every box, and only ticked forms appear in the Forms list later.

## 2.7 `getSelectedState()`

```ts
const toCode = (raw) => {
  const m = raw.trim().match(/^([A-Za-z]{2})(?:\b|\s*[-–:])/);
  return m ? m[1].toUpperCase() : '';
};
```
Takes the first two letters at the start of the text ("NY-New York" gives "NY") and upper-cases them. No match gives an empty string.

The method then tries a list of candidate locators in order (one you pass in, a field labelled State, or the input after a "State" label). For each candidate that exists, it reads the value (`inputValue()` for inputs, `textContent()` for dropdown text), converts it to a code and returns the first non-empty one. If none works it uses the fallback you passed (the state from the submission data) and warns, or throws if there is none.

## 2.8 `buildExcelForms()`

```ts
const label = id && name ? `${id} - ${name}` : (id || name);
const key = `${r.formset}||${r.category}||${label.toLowerCase()}`;
```
The label is built exactly like the UI text. The key is formset + category + label, so the same form listed as both Mandatory and Optional stays as **two separate forms**.

```ts
if (fieldLabel && r.fieldType !== 'statement' && !form.fields.some(f => f.label.toLowerCase() === fieldLabel.toLowerCase())) {
  form.fields.push({ label: fieldLabel, excelRow: r.excelRow });
}
```
Add a field only if it has text, is not a PDF statement, and is not already in the list (so duplicated Excel rows do not create duplicate checks).

## 2.9 `flexRegex()` and `escapeRegex()`

```ts
function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function flexRegex(text) {
  const body = escapeRegex(text.trim()).replace(/\s+/g, '\\s+').replace(/['’]/g, "['’]");
  return new RegExp(body, 'i');
}
```
- `escapeRegex` puts a backslash before characters that mean something in a regex (`.`, `(`, `*`, ...). Without it a form name containing `(` or `.` would break the search.
- `flexRegex` first escapes the text, then turns every run of spaces into `\s+` (so one or many spaces both match), and turns any apostrophe into "either kind of apostrophe" (so `Builder's` matches `Builder’s`). The `i` makes it case-insensitive. It matches **anywhere inside** the text, since it has no `^` or `$`.

## 2.10 `findFormInList()` — finding an entry in the Forms list

```ts
const norm = (t) => t.toLowerCase().replace(/[‘’′`]/g, "'").replace(/[–—]/g, '-').replace(/[^a-z0-9]+/g, ' ').trim();
const full   = norm(label);
const idPart = norm(label.split(' - ')[0]);
```
`norm` makes two pieces of text comparable: lower-case, all apostrophe types the same, all dash types the same, then every run of anything that is not a letter or digit becomes a single space. `full` is the whole label, `idPart` is the text before the first ` - ` (the form ID).

```ts
const pick = async (container, key) => {
  const els = container.locator('button, a, li, [role="button"], [role="option"], [role="listitem"], label, span, p, div');
  const n = Math.min(await els.count(), 400);
  let best = null; let bestLen = Infinity;
  for (let i = 0; i < n; i++) {
    const el = els.nth(i);
    const text = norm(await el.innerText({ timeout: 500 }).catch(() => ''));
    if (!text || !text.includes(key) || text.length >= bestLen) continue;
    if (!(await el.isVisible().catch(() => false))) continue;
    best = el; bestLen = text.length;
  }
  return best;
};
```
Inside the container, look at up to 400 candidate elements. For each one, read its text and normalise it. Skip it if it is empty, does not contain the key, or is longer than the best so far. Skip hidden ones. Keep the **shortest** matching element. Why shortest: a big wrapper div also "contains" the label, but the shortest match is the actual row you want to click.

```ts
do {
  const container = this.formsListContainer.first();
  if ((await container.count()) > 0) {
    const byFull = await pick(container, full);
    if (byFull) return byFull;
    if (idPart) { const byId = await pick(container, idPart); if (byId) { warn(...); return byId; } }
  } else {
    const found = await this.findBelowPanelTop(re, 1_000);
    if (found) return found;
  }
  await this.page.waitForTimeout(300);
} while (Date.now() < deadline);
return null;
```
A retry loop for up to 8 seconds: try the full label, then the ID alone, wait 300 ms and try again. If the container does not exist at all, fall back to a position-based search. Returns `null` if nothing is found.

## 2.11 `findBelowPanelTop()` and `panelTopY()`

`panelTopY` returns the vertical pixel position (`boundingBox().y`) of the "Form Fields" title. `findBelowPanelTop` takes every text match, ignores those above that position (so the checkboxes in the sections above are never picked), and returns the one furthest to the left. It uses positions only, so it does not depend on how the page's HTML is structured.

## 2.12 `rightSectionBounds()` and `findFieldInRightSection()`

```ts
const heading = await this.page.getByText(/^\s*Form Fields\s*:/i).first().boundingBox().catch(() => null);
if (heading) return { minX: heading.x - 2, minY: heading.y };
```
The right section starts where the `Form Fields: <form>` heading starts. Its x and y are the left and top edges of that section (the `- 2` allows for rounding).

```ts
const exact = new RegExp(`^\\s*${body}\\s*\\*?\\s*:?\\s*$`, 'i');
```
An exact label match, allowing a trailing `*` (required marker) and `:`. The whole text must be the label, so "PROJECT NAME" does not match "PROJECT NAME 2".

The method then checks text matches and input labels; for each, `boundingBox()` gives its position, and it is accepted only if `box.x >= minX` and `box.y >= minY`, meaning it is inside the right-hand section. Retries for 2 seconds.

## 2.13 `openFormFieldsPanel()`

```ts
const opened = () => this.formsListContainer.first()
  .or(this.page.getByText(/^\s*Form Fields\s*$/i).first())
  .or(this.page.getByText(/^\s*Form Fields\s*:/i).first())
  .first()
  .waitFor({ state: 'visible', timeout: 6_000 }).then(() => true, () => false);
await this.viewFormFieldsButton.click();
if (await opened()) return true;
await this.viewFormFieldsButton.click();
return opened();
```
`opened()` waits up to 6 seconds for any one of three signs that the panel is open, and turns the result into `true` or `false` (`.then(() => true, () => false)` converts success and timeout). The button is clicked; if the panel did not appear, it is clicked once more, because the button may toggle the panel closed.

## 2.14 `reconcileFormsWithUi()` — the main flow

**Setup**
```ts
const report = { state: '', rowsEvaluated: rows.length, ..., missingMandatoryForms: [], ... };
```
A report object with all counters at 0 and all problem lists empty.

**Category sanity check:** every row whose Category is not exactly Mandatory or Optional is added to `unrecognisedCategoryRows`, so a typo like "Mandatroy" is visible instead of silently becoming Optional.

**Group the data**
```ts
const forms    = this.buildExcelForms(rows);
const formsets = Array.from(new Set(forms.map(f => f.formset)));
```
Build the distinct forms; collect the distinct formset names (the `Set` removes duplicates).

**For each formset**
1. *Radio exists?* `waitFor({ state: 'attached', timeout: 5000 })` then `.then(() => true, () => false)`. If the radio is not there, the problem is recorded in `missingFormsets`, every form in that set goes to `unverifiedFields`, and `continue` skips to the next formset.
2. `selectFormset(formset)` clicks the radio.

**Phase 1: forms in their own section**
```ts
const section = isMandatory ? this.mandatoryFormsSection : this.optionalFormsSection;
if (await this.isListed(section, form.label)) { present.push(form); continue; }
```
Pick the section by the Excel category and check the form is visible there. If found, remember it in `present`. If not found, check the *other* section for a more useful message: "NOT in Optional Forms, but IS in Mandatory Forms: check the Category in Excel". The miss goes into `missingMandatoryForms` or `missingOptionalForms`. Nothing stops.

**Phase 2: only for forms that were found**
- 2a: if any is Optional, `selectAllOptionalForms()`.
- 2b: `openFormFieldsPanel()`. If it fails, every form that needs the list is reported and `continue` moves to the next formset.
- 2c: logs how many forms it expects in the list, and the actual list contents (so you can compare).
- 2d, for each present form: `findFormInList(form.label)`.
  - Not found: if the form has no fields in Excel, that is fine (the list only shows forms with fields). Otherwise it is recorded in `formsNotInFormsList`, the diagnostics dump and a screenshot are taken once per formset, and its fields are recorded as unverified.
  - Found: it is clicked. The `attempts` array has four click methods. The loop runs them one at a time: scroll into view, run the attempt (errors ignored with `.catch(() => undefined)`), then check whether the `Form Fields: <form>` heading appeared. The first success sets `opened = true` and stops. If all four fail, the form is reported as NOT CLICKABLE.
- 2e, for forms with fields: for every Excel field, `findFieldInRightSection` is called. Found → logged. Not found → added to `missingFields`. A "found/total" line is logged per form.

**The report**
- `totalIssues` adds up every problem list.
- The report text is built with `list(title, items)`, a small helper that prints the title with a count, then each item or "none".
- It is logged, attached to the test as `forms-reconciliation-report`, and finally `expect(report.totalIssues, report.text).toBe(0)` fails the test if anything is wrong. The report text is used as the failure message, so the failure itself shows what was missing.

## 2.15 Why the design looks like this
1. **Soft failures and collected lists**: the test can show *every* problem in one run.
2. **Text and position instead of CSS classes**: the page's classes change often; visible text rarely does.
3. **Retries inside the code** (loops with short waits): the UI renders late, and a single check would fail randomly.
4. **Excel read once, filtered by state first**: only forms that should appear for that state are tested.
5. **Each form checked only in its own section**: a form in both sections is tested once per category, so a wrong category in Excel is caught rather than hidden.

---

## Exercise: trace one form by hand
Take the Excel row `Optional | NY|TX|CA | IM 8010 08 15 | WINDSTORM... | Deductible %`, with state NY.
1. `filterRows`: `NY|TX|CA` contains `NY`, so the row is kept.
2. `buildExcelForms`: label `IM 8010 08 15 - WINDSTORM...`, category Optional, one field `Deductible %`.
3. Phase 1: looked up only inside the Optional section.
4. Select All ticks it, then View Form Fields opens the panel.
5. `findFormInList` finds the entry in `#form-group-panelDynamicButtons`.
6. It is clicked; the heading `Form Fields: IM 8010 08 15 ...` appears, so it is clickable.
7. `findFieldInRightSection('Deductible %')` looks for that exact text right of and below the heading.
8. A miss would appear in section 4 of the report as `Excel row N — not shown in the Form Fields section`.
