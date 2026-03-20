import type { Auditor, AuditResult, AuditIssue } from '../types/audit';

/** Shape returned by the browser-side evaluate function. */
interface FormEvalResult {
  formFieldCount: number;
  labeledFieldCount: number;
  unlabeledFields: { selector: string; tag: string; type: string }[];
  requiredFieldCount: number;
  indicatedRequiredCount: number;
  unindicatedRequired: { selector: string; tag: string; type: string }[];
  fieldsetGroupCount: number;
  relatedGroupCount: number;
  ungroupedRelated: { groupType: string; selectors: string[] }[];
}

/**
 * Browser-side function that inspects form fields for label association,
 * required field indication, and fieldset grouping.
 * Serialized and sent to page.evaluate — runs in browser context.
 */
/* istanbul ignore next -- runs in browser, not testable in Node */
function collectFormData(): FormEvalResult {
  // All form fields that should have labels
  const FORM_FIELD_SELECTORS = [
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"])',
    'select',
    'textarea',
  ].join(',');

  const formFields = document.querySelectorAll(FORM_FIELD_SELECTORS);
  const formFieldCount = formFields.length;

  let labeledFieldCount = 0;
  const unlabeledFields: { selector: string; tag: string; type: string }[] = [];

  formFields.forEach((field) => {
    const tag = field.tagName.toLowerCase();
    const type = field.getAttribute('type') || (tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : 'text');
    const id = field.getAttribute('id');

    // Check label association methods
    const hasAriaLabel = field.hasAttribute('aria-label') && field.getAttribute('aria-label')!.trim() !== '';
    const hasAriaLabelledby = field.hasAttribute('aria-labelledby') && field.getAttribute('aria-labelledby')!.trim() !== '';
    const hasForLabel = id ? document.querySelector(`label[for="${id}"]`) !== null : false;
    const hasWrappingLabel = field.closest('label') !== null;
    const hasTitle = field.hasAttribute('title') && field.getAttribute('title')!.trim() !== '';
    const hasPlaceholder = field.hasAttribute('placeholder') && field.getAttribute('placeholder')!.trim() !== '';

    if (hasAriaLabel || hasAriaLabelledby || hasForLabel || hasWrappingLabel || hasTitle || hasPlaceholder) {
      labeledFieldCount++;
    } else {
      let selector = tag;
      if (id) selector += `#${id}`;
      else {
        const cls = field.getAttribute('class');
        if (cls) selector += `.${cls.split(/\s+/)[0]}`;
      }
      if (type !== tag) selector += `[type="${type}"]`;
      unlabeledFields.push({ selector, tag, type });
    }
  });

  // Required field indication
  let requiredFieldCount = 0;
  let indicatedRequiredCount = 0;
  const unindicatedRequired: { selector: string; tag: string; type: string }[] = [];

  formFields.forEach((field) => {
    const isRequired = field.hasAttribute('required') || field.getAttribute('aria-required') === 'true';
    if (!isRequired) return;

    requiredFieldCount++;

    const tag = field.tagName.toLowerCase();
    const type = field.getAttribute('type') || (tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : 'text');
    const id = field.getAttribute('id');

    // Check if the required state is visually/programmatically indicated
    const hasAriaRequired = field.getAttribute('aria-required') === 'true';
    const hasRequiredAttr = field.hasAttribute('required');

    // Check if the associated label has a visual indicator (asterisk or "required" text)
    let labelHasIndicator = false;
    if (id) {
      const label = document.querySelector(`label[for="${id}"]`);
      if (label) {
        const labelText = label.textContent || '';
        labelHasIndicator = /\*|required/i.test(labelText);
      }
    }
    const wrappingLabel = field.closest('label');
    if (wrappingLabel) {
      const labelText = wrappingLabel.textContent || '';
      if (/\*|required/i.test(labelText)) {
        labelHasIndicator = true;
      }
    }

    if (hasAriaRequired || hasRequiredAttr || labelHasIndicator) {
      indicatedRequiredCount++;
    } else {
      let selector = tag;
      if (id) selector += `#${id}`;
      else {
        const cls = field.getAttribute('class');
        if (cls) selector += `.${cls.split(/\s+/)[0]}`;
      }
      if (type !== tag) selector += `[type="${type}"]`;
      unindicatedRequired.push({ selector, tag, type });
    }
  });

  // Fieldset grouping for related fields (radio groups, checkbox groups)
  const radioGroups = new Map<string, Element[]>();
  const checkboxGroups = new Map<string, Element[]>();

  document.querySelectorAll('input[type="radio"]').forEach((radio) => {
    const name = radio.getAttribute('name') || '__unnamed__';
    if (!radioGroups.has(name)) radioGroups.set(name, []);
    radioGroups.get(name)!.push(radio);
  });

  document.querySelectorAll('input[type="checkbox"][name]').forEach((checkbox) => {
    const name = checkbox.getAttribute('name') || '';
    // Only consider groups with multiple checkboxes sharing the same name
    if (!checkboxGroups.has(name)) checkboxGroups.set(name, []);
    checkboxGroups.get(name)!.push(checkbox);
  });

  // Count related groups that need fieldset
  let relatedGroupCount = 0;
  let fieldsetGroupCount = 0;
  const ungroupedRelated: { groupType: string; selectors: string[] }[] = [];

  // Radio groups with 2+ radios
  radioGroups.forEach((radios, name) => {
    if (radios.length < 2) return;
    relatedGroupCount++;
    const isInFieldset = radios[0].closest('fieldset') !== null;
    if (isInFieldset) {
      fieldsetGroupCount++;
    } else {
      const selectors = radios.map((r) => {
        const id = r.getAttribute('id');
        return id ? `input#${id}` : `input[type="radio"][name="${name}"]`;
      });
      ungroupedRelated.push({ groupType: 'radio', selectors });
    }
  });

  // Checkbox groups with 2+ sharing same name
  checkboxGroups.forEach((checkboxes, name) => {
    if (checkboxes.length < 2) return;
    relatedGroupCount++;
    const isInFieldset = checkboxes[0].closest('fieldset') !== null;
    if (isInFieldset) {
      fieldsetGroupCount++;
    } else {
      const selectors = checkboxes.map((c) => {
        const id = c.getAttribute('id');
        return id ? `input#${id}` : `input[type="checkbox"][name="${name}"]`;
      });
      ungroupedRelated.push({ groupType: 'checkbox', selectors });
    }
  });

  return {
    formFieldCount,
    labeledFieldCount,
    unlabeledFields,
    requiredFieldCount,
    indicatedRequiredCount,
    unindicatedRequired,
    fieldsetGroupCount,
    relatedGroupCount,
    ungroupedRelated,
  };
}

/**
 * Form auditor — analyzes form field label association, required field
 * indication, and fieldset grouping in the live DOM.
 *
 * Metrics (all numbers):
 * - label_association_ratio: proportion of form fields with accessible labels
 * - required_indication_ratio: proportion of required fields with visible/programmatic indication
 * - fieldset_ratio: proportion of related field groups wrapped in fieldset
 *
 * Non-interactive: reads DOM structure only, does not submit forms.
 */
export const formAuditor: Auditor = async (context) => {
  try {
    const data: FormEvalResult = await context.page.evaluate(collectFormData);

    const labelAssociationRatio = data.formFieldCount > 0
      ? data.labeledFieldCount / data.formFieldCount
      : 1;

    const requiredIndicationRatio = data.requiredFieldCount > 0
      ? data.indicatedRequiredCount / data.requiredFieldCount
      : 1;

    const fieldsetRatio = data.relatedGroupCount > 0
      ? data.fieldsetGroupCount / data.relatedGroupCount
      : 1;

    const issues: AuditIssue[] = [];

    // Issues for unlabeled form fields
    for (const field of data.unlabeledFields) {
      issues.push({
        severity: 'major',
        element: field.selector,
        description: `Form field <${field.tag}> (type="${field.type}") has no accessible label (aria-label, aria-labelledby, <label>, title, or placeholder)`,
        wcagCriteria: '1.3.1',
        recommendation: 'Associate a <label> element using the "for" attribute, or add aria-label or aria-labelledby.',
      });
    }

    // Issues for uninidcated required fields
    for (const field of data.unindicatedRequired) {
      issues.push({
        severity: 'major',
        element: field.selector,
        description: `Required form field <${field.tag}> (type="${field.type}") lacks programmatic required indication (no required attribute or aria-required="true")`,
        wcagCriteria: '3.3.2',
        recommendation: 'Add the "required" attribute or aria-required="true" to indicate required fields programmatically.',
      });
    }

    // Issues for ungrouped related fields
    for (const group of data.ungroupedRelated) {
      issues.push({
        severity: 'major',
        element: group.selectors[0],
        description: `Related ${group.groupType} group (${group.selectors.length} fields) is not wrapped in a <fieldset> with <legend>`,
        wcagCriteria: '1.3.1',
        recommendation: 'Wrap related radio buttons or checkboxes in a <fieldset> element with a descriptive <legend>.',
      });
    }

    return {
      auditorName: 'form',
      metrics: {
        label_association_ratio: labelAssociationRatio,
        required_indication_ratio: requiredIndicationRatio,
        fieldset_ratio: fieldsetRatio,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'form',
      metrics: {},
      issues: [
        {
          severity: 'critical',
          element: 'N/A',
          description: `Auditor failed: ${error instanceof Error ? error.message : String(error)}`,
          recommendation: 'Investigate auditor failure; page may have unexpected structure.',
        },
      ],
    };
    return result;
  }
};
