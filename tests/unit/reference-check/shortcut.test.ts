import { describe, expect, it } from 'vitest';
import {
  auditShortcuts,
  nullCalibration,
  type AuditPaper,
} from '../../../evals/benchmarks/reference-check/audit/shortcut.js';

describe('EV-01 shortcut audit', () => {
  it('draws reproducible within-paper null samples without mutating inputs', () => {
    const papers: AuditPaper[] = Array.from({ length: 4 }, (_, i) => ({
      id: String(i),
      examples: [
        { kind: 'E1', features: { x: 100 } },
        ...[0, 1, 2].map((x) => ({
          kind: 'control' as const,
          features: { x: i + x },
        })),
      ],
    }));
    const before = JSON.stringify(papers);
    const first = nullCalibration(papers, 6);
    expect(first).toEqual(nullCalibration(papers, 6));
    expect(first.values).toHaveLength(6);
    expect(first.maximum).toBe(first.values.at(-1));
    expect(first.mean).toBeGreaterThanOrEqual(0);
    expect(first.mean).toBeLessThanOrEqual(1);
    expect(JSON.stringify(papers)).toBe(before);
  });
  it('gives AUC 1.0 for both models on a separable feature across papers', () => {
    const papers: AuditPaper[] = Array.from({ length: 4 }, (_, i) => ({
      id: String(i),
      examples: [
        { kind: 'E1', features: { 'title words': 12 + i } },
        { kind: 'control', features: { 'title words': 2 + i } },
      ],
    }));
    const { perKind } = auditShortcuts(papers);
    expect(perKind.E1?.models['logistic regression']).toEqual({
      auc: 1,
      n: 8,
      top: ['title words'],
    });
    expect(perKind.E1?.models['depth-2 decision tree']).toEqual({
      auc: 1,
      n: 8,
      top: ['title words'],
    });
    expect(perKind.hard?.models['depth-2 decision tree']?.auc).toBeNull();
  });
});
