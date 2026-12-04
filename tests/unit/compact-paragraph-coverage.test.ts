import { describe, expect, it } from 'vitest';
import {
  admitCompactCoverage,
  issueCompactCoverage,
  type ObservedDispatch,
} from '../../evals/agents/compact-paragraph-coverage.js';
import {
  prepareCitationParagraphs,
  type Draft,
} from '../../src/references/audit/scan.js';

const firstParagraph = 'The bench 🧪 used the method in \\cite{bench}.';
const secondParagraph = 'Our measurements covered one afternoon.';

function fixture() {
  const draft = {
    root: 'paper.tex',
    sources: {
      'paper.tex': [
        '\\begin{document}',
        firstParagraph,
        '',
        secondParagraph,
        '',
        '\\bibliography{references}',
        '\\end{document}',
      ].join('\n'),
      'references.bib':
        '@article{bench, author={Example, Ada}, title={Bench Notes}, year={2024}}',
    },
  };
  const issued = issueCompactCoverage(draft, 'review.attempt:1');
  const dispatched: ObservedDispatch = {
    receipt: structuredClone(issued.receipt),
    manuscript: structuredClone(draft),
    paragraphIndex: structuredClone(issued.reviewer.paragraphIndex),
  };
  const report = {
    kind: 'finish',
    report: 'The cited setup and the new measurements were assessed.  \n',
    coverage: [
      {
        paragraphLabel: 'p1',
        assessment: 'finding',
        note: '  Preserve the scope of the cited setup.  ',
      },
      {
        paragraphLabel: 'p2',
        assessment: 'no-issue-found',
        note: 'Original measurement.',
      },
    ],
  };
  return { draft, issued, dispatched, report };
}

describe('compact paragraph coverage', () => {
  it('uses native order and UTF-16 locations and preserves the reported text and order', () => {
    const { draft, issued, dispatched, report } = fixture();
    const paper = draft.sources['paper.tex'];
    const prepared = prepareCitationParagraphs(draft);
    const expectedPointers = [firstParagraph, secondParagraph].map(
      (text, index) => {
        const start = paper.indexOf(text);
        return {
          label: 'p' + (index + 1),
          file: 'paper.tex',
          start,
          end: start + text.length,
        };
      },
    );
    expect(issued.reviewer.paragraphIndex).toEqual(expectedPointers);
    expect(issued.canonicalIndex).toEqual(
      prepared.paragraphs.map(({ id, file, start, end }) => ({
        id,
        file,
        start,
        end,
      })),
    );
    expect(issued.receipt.revision).toBe(prepared.revision);
    expect(
      admitCompactCoverage(draft, issued, dispatched, {
        ...report,
        coverage: [...report.coverage].reverse(),
      }),
    ).toEqual({
      status: 'admitted',
      result: {
        kind: 'finish',
        report: report.report,
        coverage: [
          {
            paragraphId: prepared.paragraphs[1]!.id,
            assessment: 'no-issue-found',
            note: report.coverage[1]!.note,
          },
          {
            paragraphId: prepared.paragraphs[0]!.id,
            assessment: 'finding',
            note: report.coverage[0]!.note,
          },
        ],
      },
    });
  });

  it.each(['paper.tex', 'references.bib'] as const)(
    'rejects a report when the current %s has changed',
    (filename) => {
      const { draft, issued, dispatched, report } = fixture();
      const revised = {
        ...draft,
        sources: {
          ...draft.sources,
          [filename]: draft.sources[filename] + '\n% revised',
        },
      };
      expect(admitCompactCoverage(revised, issued, dispatched, report)).toEqual(
        {
          status: 'rejected',
          code: 'STALE_REVISION',
        },
      );
    },
  );

  it('requires exactly one entry for each issued label', () => {
    const { draft, issued, dispatched, report } = fixture();
    const [first, second] = report.coverage;
    expect(
      admitCompactCoverage(draft, issued, dispatched, {
        ...report,
        coverage: [first],
      }),
    ).toEqual({ status: 'rejected', code: 'MISSING_LABELS' });
    expect(
      admitCompactCoverage(draft, issued, dispatched, {
        ...report,
        coverage: [first, first],
      }),
    ).toEqual({ status: 'rejected', code: 'DUPLICATE_LABEL' });
    expect(
      admitCompactCoverage(draft, issued, dispatched, {
        ...report,
        coverage: [first, { ...second, paragraphLabel: 'p3' }],
      }),
    ).toEqual({ status: 'rejected', code: 'UNKNOWN_LABEL' });
  });

  it.each(['p0', 'p01', 'p1\n', ' p1', 'P1', '__proto__', 'p1000'])(
    'rejects the invalid label %j without coercion',
    (paragraphLabel) => {
      const { draft, issued, dispatched, report } = fixture();
      expect(
        admitCompactCoverage(draft, issued, dispatched, {
          ...report,
          coverage: [
            { ...report.coverage[0], paragraphLabel },
            report.coverage[1],
          ],
        }),
      ).toEqual({ status: 'rejected', code: 'INVALID_REPORT' });
    },
  );

  it('rejects an altered canonical pointer or native preparation fingerprint', () => {
    const { draft, issued, dispatched, report } = fixture();
    const [first, second] = issued.canonicalIndex;
    const alteredIndex = {
      ...issued,
      canonicalIndex: [{ ...first!, id: second!.id }, second!],
    };
    expect(
      admitCompactCoverage(draft, alteredIndex, dispatched, report),
    ).toEqual({ status: 'rejected', code: 'ALTERED_PREPARATION' });
    const alteredPreparation = {
      ...issued,
      receipt: { ...issued.receipt, nativePreparationSha256: '0'.repeat(64) },
    };
    expect(
      admitCompactCoverage(draft, alteredPreparation, dispatched, report),
    ).toEqual({ status: 'rejected', code: 'ALTERED_PREPARATION' });
  });

  it('rejects reordered transmitted pointers or changed transmitted draft bytes', () => {
    const { draft, issued, dispatched, report } = fixture();
    const alteredIndex = {
      ...dispatched,
      paragraphIndex: [...dispatched.paragraphIndex].reverse(),
    };
    expect(admitCompactCoverage(draft, issued, alteredIndex, report)).toEqual({
      status: 'rejected',
      code: 'RESPONSE_BINDING_MISMATCH',
    });
    const alteredDraft = {
      ...dispatched,
      manuscript: {
        ...draft,
        sources: {
          ...draft.sources,
          'paper.tex': draft.sources['paper.tex'] + '\n% revised after capture',
        },
      },
    };
    expect(admitCompactCoverage(draft, issued, alteredDraft, report)).toEqual({
      status: 'rejected',
      code: 'RESPONSE_BINDING_MISMATCH',
    });
  });

  it('rejects a receipt for a different request with the same revision and index', () => {
    const { draft, issued, dispatched, report } = fixture();
    const otherRequest = issueCompactCoverage(draft, 'review.attempt:2');
    expect(otherRequest.reviewer).toEqual(issued.reviewer);
    expect(
      admitCompactCoverage(
        draft,
        issued,
        { ...dispatched, receipt: otherRequest.receipt },
        report,
      ),
    ).toEqual({ status: 'rejected', code: 'RESPONSE_BINDING_MISMATCH' });
  });

  it('requires a nonblank report, a nonblank note and an explicit assessment', () => {
    const { draft, issued, dispatched, report } = fixture();
    for (const invalid of [
      { ...report, report: ' \n\t' },
      {
        ...report,
        coverage: [
          { ...report.coverage[0], note: ' \n\t' },
          report.coverage[1],
        ],
      },
      {
        ...report,
        coverage: [
          { paragraphLabel: 'p1', note: 'Assessment omitted.' },
          report.coverage[1],
        ],
      },
    ]) {
      expect(admitCompactCoverage(draft, issued, dispatched, invalid)).toEqual({
        status: 'rejected',
        code: 'INVALID_REPORT',
      });
    }
  });

  it('refuses to issue labels for an empty or partial native preparation', () => {
    const empty: Draft = {
      root: 'empty.tex',
      sources: { 'empty.tex': '\\begin{document}\n\\end{document}' },
    };
    expect(() => issueCompactCoverage(empty, 'review.attempt:1')).toThrow(
      'INCOMPLETE_NATIVE_INDEX',
    );

    const { draft } = fixture();
    const oversize = {
      ...draft,
      sources: {
        ...draft.sources,
        'paper.tex': draft.sources['paper.tex'].replace(
          secondParagraph,
          'This paragraph exceeds the preparation bound. '.repeat(400),
        ),
      },
    };
    expect(prepareCitationParagraphs(oversize)).toMatchObject({
      totalParagraphs: 2,
      paragraphs: [expect.any(Object)],
      limitations: ['paper.tex: paragraph-too-large'],
    });
    expect(() => issueCompactCoverage(oversize, 'review.attempt:1')).toThrow(
      'INCOMPLETE_NATIVE_INDEX',
    );
  });

  it('preserves the original TeX and bibliography when issuing and admitting coverage', () => {
    const { draft, dispatched, report } = fixture();
    const before = structuredClone(draft);
    Object.freeze(draft.sources);
    Object.freeze(draft);
    const issued = issueCompactCoverage(draft, 'review.attempt:1');
    expect(admitCompactCoverage(draft, issued, dispatched, report).status).toBe(
      'admitted',
    );
    expect(draft).toEqual(before);
    expect(dispatched.manuscript).toEqual(before);
  });
});
