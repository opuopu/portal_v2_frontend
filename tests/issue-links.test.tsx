import { describe, expect, it } from 'vitest';
import { COLUMNS, blankRow, createBody, fromIssue, safeLink, type Issue } from '../src/lib/issues/grid';

describe('link cells', () => {
  it('has Screenshot and Document columns before Risk, as links', () => {
    const keys = COLUMNS.map((c) => c.key);
    expect(keys.indexOf('screenshotUrl')).toBe(keys.indexOf('pmAction') + 1);
    expect(keys.indexOf('documentUrl')).toBe(keys.indexOf('screenshotUrl') + 1);
    expect(keys.indexOf('riskLevel')).toBe(keys.indexOf('documentUrl') + 1);
    expect(COLUMNS.filter((c) => c.link).map((c) => c.key)).toEqual(['screenshotUrl', 'documentUrl']);
  });

  it('opens web links only', () => {
    expect(safeLink(' https://drive.example/a ')).toBe('https://drive.example/a');
    expect(safeLink('http://x.test')).toBe('http://x.test/');
    expect(safeLink('javascript:alert(1)')).toBeNull();
    expect(safeLink('data:text/html,hi')).toBeNull();
    expect(safeLink('not a link')).toBeNull();
    expect(safeLink('')).toBeNull();
  });

  it('shows saved links on the row and sends typed links when a row is created', () => {
    const row = fromIssue({ id: 'i', orderNumber: 'FO1', clientName: 'c', summary: 's', status: 'OPEN', riskLevel: 'LOW', serviceLineId: 'sl', version: 1, projectId: null, screenshotUrl: 'https://a.test/x', documentUrl: null } as Issue);
    expect(row.values.screenshotUrl).toBe('https://a.test/x');
    expect(row.values.documentUrl).toBe('');
    const draft = blankRow('n');
    draft.projectId = 'p1';
    draft.values = { ...draft.values, orderNumber: 'FO1', summary: 'Late', screenshotUrl: 'https://a.test/y' };
    const made = createBody(draft);
    expect(made.ok && made.body).toMatchObject({ orderNumber: 'FO1', summary: 'Late', screenshotUrl: 'https://a.test/y' });
  });
});
