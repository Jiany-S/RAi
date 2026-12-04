import { expect, it } from 'vitest';
import {
  reviewPanelSchema,
  type ReviewPanel,
} from '../../src/chatgpt-review/contracts.js';
import { presentReviewProgress } from '../../src/chatgpt-review/progress-presentation.js';
import {
  nativeDownloadLabel,
  reviewIntakeSummary,
  reviewOutputCopy,
} from '../../src/citation-projects/review-output-copy.js';

it('explains manuscript PDF output, PDF text limits, and the native save location before selection', () => {
  const pdf = reviewOutputCopy.manuscriptPdf;
  expect(pdf.label).toBe('Manuscript PDF');
  expect(pdf.preserved).toBe('Your original PDF stays unchanged.');
  expect(pdf.deliverables).toBe(
    'rai-review.html contains page-anchored recommendations and all decisions.',
  );
  expect(pdf.saved).toBe(
    "Reopen your saved review and decisions in ChatGPT's RAi app.",
  );
  expect(pdf.limits).toContain(
    'Scanned pages yield no text. There is no OCR or edited PDF.',
  );
  for (const copy of [Object.values(pdf).join(' '), reviewIntakeSummary]) {
    expect(copy).not.toMatch(/sync|also (appear|show)|updated PDF/i);
  }
  expect(reviewIntakeSummary).toBe(
    "A manuscript PDF gives you an HTML report with page-anchored recommendations. Your original PDF stays unchanged. A LaTeX/BibTeX source ZIP gives you an HTML review report, plus a project ZIP with accepted edits and a ZIP of only the changed TeX/Bib files. Your review and decisions are saved in ChatGPT's RAi app.",
  );
});

it.each([
  [
    'sourceZip',
    'Complete LaTeX/BibTeX source ZIP',
    'original ZIP',
    'owned source snapshot',
  ],
  [
    'selectedSources',
    'Selected TeX/Bib/asset files',
    'original files',
    'prepared set of supplied files',
  ],
] as const)(
  'explains preservation, saved work, and the three deliverables for %s',
  (key, label, originals, saved) => {
    const copy = reviewOutputCopy[key];
    expect(copy.label).toBe(label);
    expect(copy.preserved).toContain(originals);
    expect(copy.saved).toContain(saved);
    expect(copy.saved).toContain("ChatGPT's RAi app");
    expect(copy.deliverables).toContain(
      'rai-review.html records the findings and decisions',
    );
    expect(copy.deliverables).toContain(
      'rai-corrected-project.zip keeps the project files and assets with only accepted edits applied',
    );
    expect(copy.deliverables).toContain(
      'rai-accepted-sources.zip contains only changed TeX/Bib files',
    );
    expect(copy.limits).toContain(
      'Source ZIP downloads require accepted edits.',
    );
    if (key === 'selectedSources')
      expect(copy.limits).toContain('only the files you supplied');
  },
);

it('describes supporting PDF evidence, preservation, and where portal users can find it', () => {
  const paper = reviewOutputCopy.supportingPdf;
  expect(paper.label).toBe('Supporting-paper PDF');
  expect(paper.preserved).toContain(
    'Your manuscript and the supporting PDF stay unchanged.',
  );
  expect(paper.preserved).toContain('evidence for the current manuscript');
  expect(paper.deliverables).toContain(
    'inspected page text and any access and identity limits',
  );
  expect(paper.saved).toBe(
    'The portal’s Supporting papers section lists each paper and shows any available page text.',
  );
  expect(paper.limits).toContain(
    'Changing a supporting paper invalidates older decisions.',
  );
});

it.each([
  ['pdf', 'Download page-anchored review report (HTML)'],
  ['latex', 'Download review report (HTML)'],
] as const)(
  'matches the %s HTML and ZIP download labels to the native export contract',
  (format, reportLabel) => {
    const kinds = reviewPanelSchema.shape.exports.element.shape.kind.options;
    expect(
      Object.fromEntries(
        kinds.map((kind) => [kind, nativeDownloadLabel(kind, format)]),
      ),
    ).toEqual({
      'review-report': reportLabel,
      'corrected-project-zip': 'Download project with accepted edits (ZIP)',
      'accepted-source-zip': 'Download changed TeX/Bib files (ZIP)',
    });
  },
);

const reportExport = {
  kind: 'review-report',
  label: 'Download review report',
  available: true,
} as const;

function progressPanel(overrides: Partial<ReviewPanel> = {}): ReviewPanel {
  return reviewPanelSchema.parse({
    schemaVersion: 'rai-review-panel@1',
    ref: { handle: 'progress-fixture', version: 1 },
    state: 'ready',
    manuscript: { name: 'paper.zip', format: 'latex' },
    progress: { assessed: 12, prepared: 12, total: 12, unit: 'paragraphs' },
    saved: { state: 'saved' },
    counts: { pending: 3, accepted: 0, rejected: 0, unresolved: 0 },
    findings: [],
    nextCursor: null,
    limitations: [],
    exports: [reportExport],
    ...overrides,
  });
}

const current = { snapshotOnly: false, blocked: null } as const;
const allDecided = { pending: 0, accepted: 1, rejected: 1, unresolved: 1 };
const allInspected = 'All available text inspected (12 of 12 paragraphs)';

it.each(['ready', 'partial'] as const)(
  'keeps legacy total-only counts neutral in state %s',
  (state) => {
    const value = progressPanel({
      state,
      progress: { assessed: 2, total: 2, unit: 'paragraphs' },
    });
    const original = structuredClone(value);
    const summary = presentReviewProgress(value, current);
    expect(summary.text.headline).toBe('2 of 2 paragraphs inspected');
    expect(summary.text.progressLabel).toBe(
      'Text inspected: 2 of 2 paragraphs',
    );
    expect(summary.decisions.headline).toBe('3 findings need your decision');
    expect(value).toEqual(original);
  },
);

it.each([
  { snapshotOnly: true, blocked: null },
  { snapshotOnly: false, snapshotCheckFailed: true, blocked: null },
  { snapshotOnly: false, blocked: 'stale' },
  { snapshotOnly: false, blocked: 'auth' },
] as const)(
  'does not certify completed text for an unverified or blocked context %j',
  (context) => {
    expect(presentReviewProgress(progressPanel(), context).text.headline).toBe(
      '12 of 12 paragraphs inspected',
    );
  },
);

it.each(['failed', 'stale', 'needs-input'] as const)(
  'does not certify completed text in invalid review state %s',
  (state) => {
    expect(
      presentReviewProgress(progressPanel({ state }), current).text.headline,
    ).toBe('12 of 12 paragraphs inspected');
  },
);

it('finishes only the prepared text and keeps unavailable scope separate from decisions', () => {
  const value = progressPanel({
    state: 'partial',
    progress: { assessed: 2, prepared: 2, total: 5, unit: 'paragraphs' },
  });
  const original = structuredClone(value);
  const summary = presentReviewProgress(value, current);
  expect(summary.text.headline).toBe(
    'All available text inspected (2 of 2 available paragraphs)',
  );
  expect(summary.text.progressLabel).toBe(
    'Text inspected: 2 of 2 available paragraphs',
  );
  expect(summary.text.scope).toContain(
    '3 paragraphs were not available to this review',
  );
  expect(summary.decisions.headline).toBe('3 findings need your decision');
  expect(value).toEqual(original);
});

it('retains in-progress inspection for remaining prepared text', () => {
  const summary = presentReviewProgress(
    progressPanel({
      state: 'reviewing',
      progress: { assessed: 1, prepared: 2, total: 5, unit: 'paragraphs' },
    }),
    current,
  );
  expect(summary.text.headline).toBe(
    '1 of 2 available paragraphs inspected so far. Inspection is still running.',
  );
  expect(summary.text.scope).toContain(
    '3 paragraphs were not available to this review',
  );
});

it('does not describe an empty prepared scope as fully inspected', () => {
  const summary = presentReviewProgress(
    progressPanel({
      state: 'partial',
      progress: { assessed: 0, prepared: 0, total: 3, unit: 'paragraphs' },
    }),
    current,
  );
  expect(summary.text.headline).toBe('0 of 0 available paragraphs inspected');
  expect(summary.text.scope).toContain(
    '3 paragraphs were not available to this review',
  );
});

it.each([
  {
    name: 'all text inspected with three decisions pending',
    panel: progressPanel(),
    context: current,
    text: allInspected,
    decisions: '3 findings need your decision',
    counts: '0 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saved',
  },
  {
    name: 'all decisions made with a failed save',
    panel: progressPanel({ counts: allDecided, saved: { state: 'failed' } }),
    context: current,
    text: allInspected,
    decisions: '1 finding needs follow-up',
    counts: '1 accepted · 1 rejected · 1 marked unresolved',
    saveSource: 'Not saved',
  },
  {
    name: 'all decisions made with a stale source',
    panel: progressPanel({ counts: allDecided, state: 'stale' }),
    context: current,
    text: '12 of 12 paragraphs inspected',
    decisions: '1 finding needs follow-up',
    counts: '1 accepted · 1 rejected · 1 marked unresolved',
    saveSource:
      'Saved · Source is stale. The manuscript or supporting papers changed.',
    outputsHeading: 'Outputs in this snapshot',
  },
  {
    name: 'all available text inspected with partial input',
    panel: progressPanel({ counts: allDecided, state: 'partial' }),
    context: current,
    text: allInspected,
    scope: 'Scope: Available text only.',
    decisions: '1 finding needs follow-up',
    counts: '1 accepted · 1 rejected · 1 marked unresolved',
    saveSource: 'Saved',
  },
  {
    name: 'all text inspected in selected files',
    panel: progressPanel({
      manuscript: {
        name: 'paper.tex',
        format: 'latex',
        origin: {
          repository: 'https://github.com/research/paper',
          commit: 'a'.repeat(40),
          scope: 'selected-files',
        },
      },
    }),
    context: current,
    text: allInspected,
    scope: 'Scope: Available text from only the files you supplied.',
    decisions: '3 findings need your decision',
    counts: '0 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saved',
  },
  {
    name: 'inspection running with one decision pending',
    panel: progressPanel({
      state: 'reviewing',
      progress: { assessed: 8, total: 12, unit: 'paragraphs' },
      counts: { pending: 1, accepted: 0, rejected: 0, unresolved: 0 },
      saved: { state: 'saving' },
    }),
    context: current,
    text: '8 of 12 paragraphs inspected so far. Inspection is still running.',
    progressLabel: 'Text inspected: 8 of 12 paragraphs',
    decisions: '1 finding needs your decision',
    counts: '0 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saving…',
  },
  {
    name: 'zero findings',
    panel: progressPanel({
      counts: { pending: 0, accepted: 0, rejected: 0, unresolved: 0 },
    }),
    context: current,
    text: allInspected,
    decisions: 'No concerns were recorded in the text inspected',
    counts: '0 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saved',
  },
  {
    name: 'report-only PDF with an accepted recommendation',
    panel: progressPanel({
      manuscript: { name: 'paper.pdf', format: 'pdf' },
      progress: { assessed: 3, prepared: 3, total: 3, unit: 'pages' },
      counts: { pending: 0, accepted: 1, rejected: 0, unresolved: 0 },
      exports: [
        reportExport,
        {
          kind: 'corrected-project-zip',
          label: 'Download project',
          available: false,
          reason:
            'PDF mode exports accepted text recommendations, not a rewritten original PDF.',
        },
      ],
    }),
    context: current,
    text: 'All available text inspected (3 of 3 pages)',
    progressLabel: 'Text inspected: 3 of 3 pages',
    decisions: 'No decisions left',
    counts: '1 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saved',
    outputs: [
      'Ready: page-anchored review report (HTML)',
      'Unavailable: project with accepted edits (ZIP) — PDF mode exports accepted text recommendations, not a rewritten original PDF.',
    ],
  },
  {
    name: 'LaTeX with no accepted edits',
    panel: progressPanel({
      exports: [
        reportExport,
        {
          kind: 'corrected-project-zip',
          label: 'Download project',
          available: false,
          reason: 'Accept a supported source edit first.',
        },
        {
          kind: 'accepted-source-zip',
          label: 'Download changed sources',
          available: false,
        },
      ],
    }),
    context: current,
    text: allInspected,
    decisions: '3 findings need your decision',
    counts: '0 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saved',
    outputs: [
      'Ready: review report (HTML)',
      'Unavailable: project with accepted edits (ZIP) — Accept a supported source edit first.',
      'Unavailable: changed TeX/Bib files (ZIP) — Accept a supported source edit first.',
    ],
  },
  {
    name: 'a saved snapshot being checked',
    panel: progressPanel(),
    context: { snapshotOnly: true, blocked: null } as const,
    text: '12 of 12 paragraphs inspected',
    decisions: '3 findings need your decision',
    counts: '0 accepted · 0 rejected · 0 marked unresolved',
    saveSource: 'Saved snapshot – checking latest',
    outputsHeading: 'Outputs in this snapshot',
  },
  {
    name: 'an unsaved snapshot with access blocked',
    panel: progressPanel({ counts: allDecided, saved: { state: 'failed' } }),
    context: {
      snapshotOnly: true,
      snapshotCheckFailed: true,
      blocked: 'auth',
    } as const,
    text: '12 of 12 paragraphs inspected',
    decisions: '1 finding needs follow-up',
    counts: '1 accepted · 1 rejected · 1 marked unresolved',
    saveSource:
      'Not saved · Earlier snapshot – latest status unavailable · Access blocked. Check your RAi connection in this app.',
    outputsHeading: 'Outputs in this snapshot',
  },
])('separates status for $name', (testCase) => {
  const summary = presentReviewProgress(testCase.panel, testCase.context);
  expect(summary.text).toEqual({
    headline: testCase.text,
    scope: testCase.scope,
    progressLabel:
      testCase.progressLabel ?? 'Text inspected: 12 of 12 paragraphs',
  });
  expect(summary.decisions).toEqual({
    headline: testCase.decisions,
    counts: testCase.counts,
  });
  expect(summary.saveSource).toBe(testCase.saveSource);
  expect(summary.outputs).toEqual({
    heading: testCase.outputsHeading ?? 'Outputs',
    lines: testCase.outputs ?? ['Ready: review report (HTML)'],
  });
  expect(JSON.stringify(summary)).not.toMatch(
    /complete|verified|all citations|citations are correct/i,
  );
});

it('uses the unavailable reason on either ZIP when supplied and does not infer availability from counts', () => {
  const zip = {
    kind: 'accepted-source-zip',
    label: 'Download changed sources',
    available: false,
    reason: 'Accept a supported source edit first.',
  } as const;
  expect(
    presentReviewProgress(
      progressPanel({ counts: allDecided, exports: [zip] }),
      current,
    ).outputs.lines,
  ).toEqual([
    'Unavailable: changed TeX/Bib files (ZIP) — Accept a supported source edit first.',
  ]);
  expect(
    presentReviewProgress(progressPanel({ exports: [] }), current).outputs
      .lines,
  ).toEqual(['No outputs listed.']);
});

it.each([
  ['partial', '8 of 12 paragraphs inspected', 'Scope: Available text only.'],
  ['ready', '8 of 12 paragraphs inspected', undefined],
  [
    'preparing',
    '8 of 12 paragraphs inspected so far. Inspection is still running.',
    undefined,
  ],
] as const)(
  'uses inspection wording for a %s panel below full coverage',
  (state, headline, scope) => {
    const summary = presentReviewProgress(
      progressPanel({
        state,
        progress: { assessed: 8, total: 12, unit: 'paragraphs' },
      }),
      current,
    );
    expect(summary.text.headline).toBe(headline);
    expect(summary.text.scope).toBe(scope);
  },
);

it('falls back for unavailable LaTeX ZIPs only when none were accepted and the service supplied no reason', () => {
  const project = {
    kind: 'corrected-project-zip',
    label: 'Project',
    available: false,
  } as const;
  const changed = {
    kind: 'accepted-source-zip',
    label: 'Changed',
    available: false,
  } as const;
  const report = { ...reportExport, available: false };
  const exports = [project, changed, report];
  expect(
    presentReviewProgress(progressPanel({ exports }), current).outputs.lines,
  ).toEqual([
    'Unavailable: project with accepted edits (ZIP) — Accept a supported source edit first.',
    'Unavailable: changed TeX/Bib files (ZIP) — Accept a supported source edit first.',
    'Unavailable: review report (HTML)',
  ]);
  expect(
    presentReviewProgress(
      progressPanel({ exports, counts: allDecided }),
      current,
    ).outputs.lines,
  ).toEqual([
    'Unavailable: project with accepted edits (ZIP)',
    'Unavailable: changed TeX/Bib files (ZIP)',
    'Unavailable: review report (HTML)',
  ]);
  const pdf = progressPanel({
    exports: [project],
    manuscript: { name: 'paper.pdf', format: 'pdf' },
  });
  expect(presentReviewProgress(pdf, current).outputs.lines).toEqual([
    'Unavailable: project with accepted edits (ZIP)',
  ]);
});
