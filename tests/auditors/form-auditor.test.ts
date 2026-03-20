import { formAuditor } from '../../src/auditors/form-auditor';
import type { PageAuditContext } from '../../src/types/context';

const mockEvaluate = jest.fn();

function makeContext(evaluateResult: unknown): PageAuditContext {
  return {
    url: 'https://example.com',
    pageName: 'test',
    accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
    domContent: '<html></html>',
    page: {
      evaluate: mockEvaluate.mockResolvedValue(evaluateResult),
    } as unknown as PageAuditContext['page'],
    timestamp: new Date().toISOString(),
  };
}

/** Default "clean" page data returned by page.evaluate */
function cleanFormData(overrides: Record<string, unknown> = {}) {
  return {
    formFieldCount: 0,
    labeledFieldCount: 0,
    unlabeledFields: [],
    requiredFieldCount: 0,
    indicatedRequiredCount: 0,
    unindicatedRequired: [],
    fieldsetGroupCount: 0,
    relatedGroupCount: 0,
    ungroupedRelated: [],
    ...overrides,
  };
}

describe('formAuditor', () => {
  beforeEach(() => {
    mockEvaluate.mockReset();
  });

  it('returns auditorName "form"', async () => {
    const result = await formAuditor(makeContext(cleanFormData()));
    expect(result.auditorName).toBe('form');
  });

  it('returns all 3 expected metric keys', async () => {
    const result = await formAuditor(makeContext(cleanFormData()));
    const expectedKeys = [
      'label_association_ratio',
      'required_indication_ratio',
      'fieldset_ratio',
    ];
    for (const key of expectedKeys) {
      expect(result.metrics).toHaveProperty(key);
    }
  });

  it('returns ratio 1.0 for all metrics on a page with no form fields', async () => {
    const result = await formAuditor(makeContext(cleanFormData()));
    expect(result.metrics.label_association_ratio).toBe(1);
    expect(result.metrics.required_indication_ratio).toBe(1);
    expect(result.metrics.fieldset_ratio).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it('computes label_association_ratio correctly', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 10,
      labeledFieldCount: 7,
    })));
    expect(result.metrics.label_association_ratio).toBeCloseTo(0.7);
  });

  it('label_association_ratio is between 0 and 1', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 5,
      labeledFieldCount: 3,
    })));
    expect(result.metrics.label_association_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.label_association_ratio).toBeLessThanOrEqual(1);
  });

  it('computes required_indication_ratio correctly', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      requiredFieldCount: 4,
      indicatedRequiredCount: 3,
    })));
    expect(result.metrics.required_indication_ratio).toBeCloseTo(0.75);
  });

  it('required_indication_ratio is 1.0 when no required fields exist', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 5,
      labeledFieldCount: 5,
      requiredFieldCount: 0,
      indicatedRequiredCount: 0,
    })));
    expect(result.metrics.required_indication_ratio).toBe(1);
  });

  it('computes fieldset_ratio correctly', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      relatedGroupCount: 3,
      fieldsetGroupCount: 2,
    })));
    expect(result.metrics.fieldset_ratio).toBeCloseTo(2 / 3);
  });

  it('fieldset_ratio is 1.0 when no related groups exist', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      relatedGroupCount: 0,
      fieldsetGroupCount: 0,
    })));
    expect(result.metrics.fieldset_ratio).toBe(1);
  });

  it('generates major issue for each unlabeled form field', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 3,
      labeledFieldCount: 1,
      unlabeledFields: [
        { selector: 'input[type="text"]', tag: 'input', type: 'text' },
        { selector: 'select.category', tag: 'select', type: 'select' },
      ],
    })));
    const labelIssues = result.issues.filter(
      (i) => i.description.includes('no accessible label'),
    );
    expect(labelIssues).toHaveLength(2);
    expect(labelIssues[0].severity).toBe('major');
    expect(labelIssues[0].wcagCriteria).toBe('1.3.1');
    expect(labelIssues[0].element).toBe('input[type="text"]');
    expect(labelIssues[1].element).toBe('select.category');
  });

  it('generates major issue for uninidcated required fields', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      requiredFieldCount: 2,
      indicatedRequiredCount: 0,
      unindicatedRequired: [
        { selector: 'input#email', tag: 'input', type: 'email' },
        { selector: 'input#phone', tag: 'input', type: 'tel' },
      ],
    })));
    const reqIssues = result.issues.filter(
      (i) => i.description.includes('required indication'),
    );
    expect(reqIssues).toHaveLength(2);
    expect(reqIssues[0].severity).toBe('major');
    expect(reqIssues[0].wcagCriteria).toBe('3.3.2');
    expect(reqIssues[0].element).toBe('input#email');
    expect(reqIssues[1].element).toBe('input#phone');
  });

  it('generates major issue for ungrouped related fields', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      relatedGroupCount: 1,
      fieldsetGroupCount: 0,
      ungroupedRelated: [
        { groupType: 'radio', selectors: ['input#opt1', 'input#opt2', 'input#opt3'] },
      ],
    })));
    const groupIssues = result.issues.filter(
      (i) => i.description.includes('not wrapped in a <fieldset>'),
    );
    expect(groupIssues).toHaveLength(1);
    expect(groupIssues[0].severity).toBe('major');
    expect(groupIssues[0].wcagCriteria).toBe('1.3.1');
    expect(groupIssues[0].description).toContain('radio');
    expect(groupIssues[0].description).toContain('3 fields');
    expect(groupIssues[0].element).toBe('input#opt1');
  });

  it('generates issue for ungrouped checkbox groups', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      relatedGroupCount: 1,
      fieldsetGroupCount: 0,
      ungroupedRelated: [
        { groupType: 'checkbox', selectors: ['input#cb1', 'input#cb2'] },
      ],
    })));
    const groupIssues = result.issues.filter(
      (i) => i.description.includes('not wrapped in a <fieldset>'),
    );
    expect(groupIssues).toHaveLength(1);
    expect(groupIssues[0].description).toContain('checkbox');
  });

  it('no issues when all fields are properly labeled', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 5,
      labeledFieldCount: 5,
      unlabeledFields: [],
    })));
    const labelIssues = result.issues.filter(
      (i) => i.description.includes('no accessible label'),
    );
    expect(labelIssues).toHaveLength(0);
  });

  it('no issues when all required fields are indicated', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      requiredFieldCount: 3,
      indicatedRequiredCount: 3,
      unindicatedRequired: [],
    })));
    const reqIssues = result.issues.filter(
      (i) => i.description.includes('required indication'),
    );
    expect(reqIssues).toHaveLength(0);
  });

  it('no issues when all related groups are in fieldsets', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      relatedGroupCount: 2,
      fieldsetGroupCount: 2,
      ungroupedRelated: [],
    })));
    const groupIssues = result.issues.filter(
      (i) => i.description.includes('fieldset'),
    );
    expect(groupIssues).toHaveLength(0);
  });

  it('all metric values are numbers', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 10,
      labeledFieldCount: 7,
      requiredFieldCount: 3,
      indicatedRequiredCount: 2,
      relatedGroupCount: 2,
      fieldsetGroupCount: 1,
    })));
    for (const [, value] of Object.entries(result.metrics)) {
      expect(typeof value).toBe('number');
    }
  });

  it('all ratios are between 0 and 1', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 10,
      labeledFieldCount: 6,
      requiredFieldCount: 4,
      indicatedRequiredCount: 1,
      relatedGroupCount: 3,
      fieldsetGroupCount: 2,
    })));
    expect(result.metrics.label_association_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.label_association_ratio).toBeLessThanOrEqual(1);
    expect(result.metrics.required_indication_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.required_indication_ratio).toBeLessThanOrEqual(1);
    expect(result.metrics.fieldset_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.fieldset_ratio).toBeLessThanOrEqual(1);
  });

  it('combines all issue types in a complex scenario', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 8,
      labeledFieldCount: 5,
      unlabeledFields: [
        { selector: 'input.a', tag: 'input', type: 'text' },
        { selector: 'input.b', tag: 'input', type: 'email' },
        { selector: 'textarea.c', tag: 'textarea', type: 'textarea' },
      ],
      requiredFieldCount: 3,
      indicatedRequiredCount: 1,
      unindicatedRequired: [
        { selector: 'input#r1', tag: 'input', type: 'text' },
        { selector: 'input#r2', tag: 'input', type: 'email' },
      ],
      relatedGroupCount: 2,
      fieldsetGroupCount: 0,
      ungroupedRelated: [
        { groupType: 'radio', selectors: ['input#ra', 'input#rb'] },
        { groupType: 'checkbox', selectors: ['input#ca', 'input#cb'] },
      ],
    })));

    // 3 unlabeled + 2 uninidcated required + 2 ungrouped
    expect(result.issues).toHaveLength(7);
    expect(result.issues.filter((i) => i.description.includes('no accessible label'))).toHaveLength(3);
    expect(result.issues.filter((i) => i.description.includes('required indication'))).toHaveLength(2);
    expect(result.issues.filter((i) => i.description.includes('fieldset'))).toHaveLength(2);
    expect(result.issues.every((i) => i.severity === 'major')).toBe(true);
  });

  it('never throws — returns failed AuditResult on Error', async () => {
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockRejectedValue(new Error('page crashed')),
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await formAuditor(ctx);
    expect(result.auditorName).toBe('form');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('page crashed');
  });

  it('never throws — handles non-Error thrown values', async () => {
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockRejectedValue('string error'),
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await formAuditor(ctx);
    expect(result.auditorName).toBe('form');
    expect(result.issues[0].description).toContain('string error');
  });

  it('issue descriptions include field tag and type', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 1,
      labeledFieldCount: 0,
      unlabeledFields: [
        { selector: 'input#name', tag: 'input', type: 'text' },
      ],
    })));
    expect(result.issues[0].description).toContain('<input>');
    expect(result.issues[0].description).toContain('type="text"');
  });

  it('issue recommendations provide actionable guidance', async () => {
    const result = await formAuditor(makeContext(cleanFormData({
      formFieldCount: 1,
      labeledFieldCount: 0,
      unlabeledFields: [
        { selector: 'input#x', tag: 'input', type: 'text' },
      ],
      requiredFieldCount: 1,
      indicatedRequiredCount: 0,
      unindicatedRequired: [
        { selector: 'input#y', tag: 'input', type: 'text' },
      ],
      relatedGroupCount: 1,
      fieldsetGroupCount: 0,
      ungroupedRelated: [
        { groupType: 'radio', selectors: ['input#a', 'input#b'] },
      ],
    })));
    expect(result.issues[0].recommendation).toContain('label');
    expect(result.issues[1].recommendation).toContain('required');
    expect(result.issues[2].recommendation).toContain('fieldset');
  });
});
