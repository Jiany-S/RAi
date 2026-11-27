import { describe, expect, it } from 'vitest';
import { auditAgreement } from '../../../evals/benchmarks/reference-check/audit/agreement.js';

function audit(
  rows: readonly (readonly [kind: string, jad: string, amir: string])[],
) {
  const items = rows.map(([kind], i) => ({ id: 'item-' + (i + 1), kind }));
  const markdown = [
    '# Label audit',
    '',
    '| Item ID | Sentence | Jad | Amir |',
    '| --- | --- | --- | --- |',
    ...rows.map(
      ([, jad, amir], i) =>
        '| ' + items[i]!.id + ' | a \\| b | ' + jad + ' | ' + amir + ' |',
    ),
  ].join('\r\n');
  return auditAgreement(markdown, { items });
}

describe('label-audit agreement', () => {
  it('matches hand-computed kappa and Wilson bounds, with unsure as a category', () => {
    const result = audit([
      ['E1', 'yes', 'yes'],
      ['E1', 'yes', 'yes'],
      ['E1', 'yes', 'no'],
      ['E1', 'no', 'no'],
      ['control', 'unsure', 'unsure'],
      ['control', 'no', 'unsure'],
    ]);
    // Observed agreement 4/6. Chance agreement (3*2 + 2*2 + 1*2)/36 = 1/3.
    expect(result.sheet).toMatchObject({ paired: 6, agrees: 4, kappa: 0.5 });
    expect(result.byKind.E1?.kappa).toBe(0.5);
    expect(result.byKind.control?.kappa).toBe(0);
    expect(result.sheet.errorRate.jad).toMatchObject({
      errors: 2,
      determined: 5,
      unsure: 1,
      rate: 0.4,
    });
    expect(result.sheet.errorRate.jad.wilson95?.low).toBeCloseTo(0.11762, 5);
    expect(result.sheet.errorRate.jad.wilson95?.high).toBeCloseTo(0.76928, 5);
    expect(result.disagreements).toEqual([
      { id: 'item-3', kind: 'E1', jad: 'yes', amir: 'no' },
      { id: 'item-6', kind: 'control', jad: 'no', amir: 'unsure' },
    ]);
  });

  it('gives kappa one when all pairs agree across categories', () => {
    expect(
      audit([
        ['E1', 'yes', 'yes'],
        ['E1', 'no', 'no'],
      ]).sheet.kappa,
    ).toBe(1);
  });

  it('leaves kappa undefined when unanimous responses use just one category', () => {
    expect(audit([['E1', 'unsure', 'unsure']]).sheet).toMatchObject({
      agrees: 1,
      kappa: null,
      errorRate: { jad: { rate: null, wilson95: null } },
    });
  });

  it('gives kappa minus one for two opposing pairs', () => {
    expect(
      audit([
        ['E1', 'yes', 'no'],
        ['E1', 'no', 'yes'],
      ]).sheet,
    ).toMatchObject({ agrees: 0, disagrees: 2, kappa: -1 });
  });

  it('lists rows with one or both empty cells as unanswered', () => {
    const result = audit([
      ['E1', 'no', ''],
      ['E1', '', ''],
      ['E1', 'yes', 'yes'],
      ['E1', 'no', 'no'],
    ]);
    expect(result.sheet).toMatchObject({
      paired: 2,
      agrees: 2,
      disagrees: 0,
      unanswered: 2,
      kappa: 1,
    });
    expect(result.sheet.errorRate.jad).toMatchObject({
      errors: 2,
      determined: 3,
      unanswered: 1,
    });
    expect(result.unanswered).toEqual([
      { id: 'item-1', kind: 'E1', jad: 'no', amir: null },
      { id: 'item-2', kind: 'E1', jad: null, amir: null },
    ]);
    expect(result.disagreements).toEqual([]);
  });
});
