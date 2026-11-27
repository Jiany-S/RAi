import { describe, expect, it } from 'vitest';
import {
  expectedVolume,
  finalE1Key,
  identifierYears,
  organizationTokens,
  validGivenName,
} from '../../../evals/benchmarks/reference-check/e1-consistency.js';
import { parse } from '../../../src/references/bibtex/index.js';

function entry(fields: string) {
  const parsed = parse('@article{k,' + fields + '}');
  if (!parsed.ok || !parsed.document.entries[0]) throw new Error('fixture');
  return parsed.document.entries[0];
}

describe('E1 venue and author consistency', () => {
  it('adjusts yearly volumes and keeps evidence-free volumes at the donor value', () => {
    const base = entry('year=2020, volume=20, journal={Example Journal}');
    const witness = entry('year=2021, volume=21, journal={Example Journal}');
    const fabricated = entry('year=2023, volume=19, journal={Example Journal}');
    const annual = entry('year=2024, volume=2024, journal={Yearly Review}');
    expect(expectedVolume(fabricated, base, [base, witness])).toBe('23');
    expect(expectedVolume(fabricated, base, [base])).toBe('20');
    expect(expectedVolume(fabricated, annual, [])).toBe('2023');
  });

  it('rejects organisation tokens and all-uppercase given names', () => {
    const tokens = organizationTokens([entry('author={{Qwen Team}}')]);
    expect(validGivenName('Qwen', tokens)).toBe(false);
    expect(validGivenName('GLM', tokens)).toBe(false);
    expect(validGivenName('A', tokens)).toBe(false);
    expect(validGivenName('Ana', tokens)).toBe(true);
  });

  it('uses a final-title word while preserving the key width', () => {
    expect(
      finalE1Key('bao2010ar', 'Geometry of onshore forms', new Set(), false),
    ).toEqual({
      key: 'bao2010of',
      word: 'of',
      prefix: 'bao2010',
    });
  });

  it('checks the year of modern and legacy arXiv identifiers', () => {
    expect(
      identifierYears(entry('journal={arXiv preprint math-ph/0411027}'), 2004),
    ).toBe(true);
    expect(identifierYears(entry('eprint={2401.12345}'), 2023)).toBe(false);
  });
});
