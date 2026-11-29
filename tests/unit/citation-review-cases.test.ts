import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  caseLabelsSchema,
  caseSchema,
  labelSchema,
  splitManifestSchema,
} from '../../evals/benchmarks/citation-review/schema.js';
import {
  validateCaseInputs,
  validateCaseSplits,
  validateLabelSpans,
  validateSplitManifest,
} from '../../evals/benchmarks/citation-review/validation.js';

const prefix = 'evals/benchmarks/citation-review/synthetic/';
const fixture = (name: string) =>
  readFileSync(new URL(`../../${prefix}${name}`, import.meta.url));
const json = (name: string): unknown =>
  JSON.parse(fixture(name).toString('utf8'));
const reviewCase = caseSchema.parse(json('inputs/case.json'));
const labels = caseLabelsSchema.parse(json('gold/labels.json'));
const labelPath = prefix + 'gold/labels.json';
const labelFiles = new Map([[labelPath, labels]]);
const manifest = splitManifestSchema.parse(json('manifest.json'));
const visibleFiles = new Map([
  [reviewCase.draft.path, fixture('inputs/draft.tex')],
  [prefix + 'inputs/references.bib', fixture('inputs/references.bib')],
]);
const draft = fixture('inputs/draft.tex').toString('utf8');
const draftText = new Map([[reviewCase.draft.path, draft]]);
const evaluatorFiles = new Map([
  ...visibleFiles,
  [prefix + 'inputs/case.json', fixture('inputs/case.json')],
  [labelPath, fixture('gold/labels.json')],
]);

describe('citation-review case contracts', () => {
  it('validates the separate synthetic case, span labels and file inventory', () => {
    expect(validateCaseInputs(reviewCase, visibleFiles, labelFiles)).toEqual(
      reviewCase,
    );
    expect(labels.labels.map(({ kind }) => kind)).toEqual([
      'unmarked-removal',
      'own-result',
    ]);
    expect(() => validateLabelSpans(labels, draftText)).not.toThrow();
    expect(() =>
      validateSplitManifest(manifest, [reviewCase], evaluatorFiles),
    ).not.toThrow();
    expect(() =>
      validateSplitManifest(
        { ...manifest, frozen: true },
        [reviewCase],
        evaluatorFiles,
      ),
    ).not.toThrow();
  });

  it('enforces version and strict case, label and manifest fields', () => {
    expect(
      caseSchema.safeParse({ ...reviewCase, labels: labelPath }).success,
    ).toBe(false);
    expect(
      caseSchema.safeParse({
        ...reviewCase,
        schemaVersion: 'citation-review-cases@2',
      }).success,
    ).toBe(false);
    expect(
      caseSchema.safeParse({
        ...reviewCase,
        draft: { ...reviewCase.draft, path: '../draft.tex' },
      }).success,
    ).toBe(false);
    expect(
      caseLabelsSchema.safeParse({
        ...labels,
        labels: labels.labels.map((label) => ({
          ...label,
          kind: 'natural-gap',
        })),
      }).success,
    ).toBe(false);
    expect(
      splitManifestSchema.safeParse({ ...manifest, extra: true }).success,
    ).toBe(false);
  });

  it('requires an expected source identity only for unmarked removals', () => {
    for (const label of labels.labels) {
      const { expectedSource, ...withoutSource } = label;
      if (label.kind === 'unmarked-removal') {
        expect(expectedSource).toEqual({
          kind: 'doi',
          doi: '10.0000/synthetic-strips.1999',
        });
        expect(labelSchema.safeParse(withoutSource).success).toBe(false);
      } else {
        expect(labelSchema.safeParse(withoutSource).success).toBe(true);
      }
    }
  });

  it('keeps PDF and TeX variants of the same family in one split', () => {
    const pdf = {
      ...reviewCase,
      caseId: 'synthetic-pdf',
      format: 'pdf',
    } as const;
    expect(() => validateCaseSplits([reviewCase, pdf])).not.toThrow();
    expect(() =>
      validateCaseSplits([reviewCase, { ...pdf, split: 'held-out' }]),
    ).toThrow('PAPER_FAMILY_SPLIT_CONFLICT');
    expect(() => validateCaseSplits([reviewCase, reviewCase])).toThrow(
      'DUPLICATE_CASE_ID',
    );
  });

  it('rejects a shifted span, out-of-range span or missing draft file', () => {
    for (const [start, end] of [
      [1, 5],
      [0, draft.length + 1],
    ] as const) {
      const shifted = {
        ...labels,
        labels: labels.labels.map((label) => ({ ...label, start, end })),
      };
      expect(() => validateLabelSpans(shifted, draftText)).toThrow(
        'LABEL_SPAN_MISMATCH',
      );
    }
    expect(() => validateLabelSpans(labels, new Map())).toThrow(
      'LABEL_SPAN_MISMATCH',
    );
  });

  it('rejects label file paths in metadata, source access and visible files', () => {
    expect(() =>
      validateCaseInputs(
        { ...reviewCase, authorization: labelPath.replaceAll('/', '\\') },
        visibleFiles,
        labelFiles,
      ),
    ).toThrow('GOLD_IN_CASE_INPUT');
    expect(() =>
      validateCaseInputs(
        {
          ...reviewCase,
          sourceAccess: [
            {
              source: { path: labelPath, sha256: reviewCase.draft.sha256 },
              access: 'full-text',
            },
          ],
        },
        visibleFiles,
        labelFiles,
      ),
    ).toThrow('GOLD_IN_CASE_INPUT');
    expect(() =>
      validateCaseInputs(
        reviewCase,
        new Map([...visibleFiles, [labelPath, fixture('gold/labels.json')]]),
        labelFiles,
      ),
    ).toThrow('GOLD_IN_CASE_INPUT');
  });

  it.each(['gold', 'label-sharing'] as const)(
    'rejects draft, companion and source files in %s directories',
    (layout) => {
      const directory =
        layout === 'gold' ? 'private/GOLD/nested/' : 'private/annotations/';
      const labelInventory = new Map([
        [prefix + 'private/annotations/answers.json', labels],
      ]);
      const file = {
        path: prefix + directory + 'document.tex',
        sha256: reviewCase.draft.sha256,
      };
      const bytes = fixture('inputs/draft.tex');
      for (const input of [
        { ...reviewCase, draft: file },
        { ...reviewCase, companionFiles: [...reviewCase.companionFiles, file] },
        {
          ...reviewCase,
          sourceAccess: [{ source: file, access: 'full-text' }],
        },
      ]) {
        expect(caseSchema.safeParse(input).success).toBe(true);
        const files = new Map(visibleFiles).set(file.path, bytes);
        if (input.draft === file) files.delete(reviewCase.draft.path);
        expect(() => validateCaseInputs(input, files, labelInventory)).toThrow(
          'GOLD_IN_CASE_INPUT',
        );
      }
    },
  );

  it('rejects removed keys and text in metadata, drafts, bibliography and rendered views', () => {
    const removal = labels.labels.find(
      (label) => label.kind === 'unmarked-removal',
    );
    if (!removal) throw new Error('Missing synthetic removal');
    const { key, text } = removal.removedCitation;
    expect(() =>
      validateCaseInputs(
        { ...reviewCase, authorization: key },
        visibleFiles,
        labelFiles,
      ),
    ).toThrow('GOLD_IN_CASE_INPUT');
    for (const [path, leak] of [
      [reviewCase.draft.path, text],
      [prefix + 'inputs/references.bib', key],
    ] as const) {
      const contaminated = new Map(visibleFiles);
      contaminated.set(
        path,
        Buffer.concat([
          visibleFiles.get(path) ?? Buffer.alloc(0),
          Buffer.from(leak),
        ]),
      );
      expect(() =>
        validateCaseInputs(reviewCase, contaminated, labelFiles),
      ).toThrow('GOLD_IN_CASE_INPUT');
    }
    expect(() =>
      validateCaseInputs(reviewCase, visibleFiles, labelFiles, [text]),
    ).toThrow('GOLD_IN_CASE_INPUT');
  });

  it('requires the declared draft and companion bytes', () => {
    expect(() =>
      validateCaseInputs(
        reviewCase,
        new Map([[reviewCase.draft.path, fixture('inputs/draft.tex')]]),
        labelFiles,
      ),
    ).toThrow('CASE_FILE_HASH_MISMATCH');
    expect(() =>
      validateCaseInputs(
        reviewCase,
        new Map([
          ...visibleFiles,
          [reviewCase.draft.path, Buffer.from('changed')],
        ]),
        labelFiles,
      ),
    ).toThrow('CASE_FILE_HASH_MISMATCH');
  });

  it('rejects manifest membership drift even before freeze', () => {
    expect(() =>
      validateSplitManifest(
        {
          ...manifest,
          splits: {
            development: [],
            validation: [reviewCase.caseId],
            'held-out': [],
          },
        },
        [reviewCase],
        evaluatorFiles,
      ),
    ).toThrow('MANIFEST_SPLIT_MISMATCH');
  });

  it('rejects changed, missing or extra files in a frozen inventory', () => {
    const frozen = { ...manifest, frozen: true };
    const changed = new Map(evaluatorFiles).set(
      labelPath,
      Buffer.from('revised adjudication'),
    );
    const missing = new Map(evaluatorFiles);
    missing.delete(labelPath);
    const extra = new Map(evaluatorFiles).set(
      prefix + 'extra.tex',
      Buffer.from('extra'),
    );
    for (const files of [changed, missing, extra]) {
      expect(() => validateSplitManifest(frozen, [reviewCase], files)).toThrow(
        'MANIFEST_FILE_HASH_MISMATCH',
      );
    }
  });
});
