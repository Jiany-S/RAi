import { expect, it } from 'vitest';
import type { ConfirmedTemplate } from '../../src/references/audit/format.js';
import type { Draft } from '../../src/references/audit/scan.js';
import {
  manuscriptCitationTemplate,
  savedCitationTemplateCompatible,
} from '../../src/citation-projects/citation-template.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { savedSourceProposalZip } from '../../src/citation-projects/saved-source-proposal.js';
import { sourceProposalZip } from '../../src/citation-projects/source-proposal-zip.js';
import type { StoredReviewCheckpoint } from '../../src/citation-projects/review-journal.js';
import { createSyntheticDemoSessions } from '../../src/review-ui/demo.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { reviewOwner, sourceReviewAccess } from '../helpers/owned-review.js';

const generic: ConfirmedTemplate = {
  id: 'operator-generic-citep@1',
  citationCommand: 'citep',
  punctuation: 'before',
  required: ['authors', 'year'],
};
const claim = 'Synthetic exposure improved recall.';
const draft = (preamble = '', prose = '') => ({
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\r\n' +
      preamble +
      '\r\n\\begin{document}\r\n' +
      prose +
      '\r\n\r\n' +
      claim +
      '\r\n\r\n\\bibliographystyle{plain}\r\n\\bibliography{refs}\r\n\\end{document}\r\n',
    'refs.bib':
      '@article{synthetic,\r\n title={Synthetic exposure improves recall},\r\n author={Demo, Alex},\r\n year={2026},\r\n journal={Synthetic Fixture Journal},\r\n doi={10.0000/rai.synthetic.example}\r\n}\r\n',
  },
});

it('chooses an ordinary manuscript-compatible command and reports it through the actual owned bridge', async () => {
  const input = draft('', 'Earlier work used \\cite{synthetic}.');
  const template = manuscriptCitationTemplate(input, generic)!;
  expect(template).toEqual({
    ...generic,
    id: 'manuscript-generic-cite@1',
    citationCommand: 'cite',
  });
  const access = await sourceReviewAccess(input.sources);
  const reviews = createOwnedReviewBridge(
    {
      async getCurrentReviewSnapshot() {
        return access;
      },
    },
    { template: generic },
  );
  try {
    const opened = await reviews.open(
      reviewOwner,
      { projectId: access.project.id, snapshotId: access.snapshot.id },
      new AbortController().signal,
    );
    expect(opened.template).toEqual(template);
  } finally {
    reviews.close();
  }
});

it('preserves supported generic conventions and leaves explicit venue templates unchanged', () => {
  expect(
    manuscriptCitationTemplate(
      draft('\\usepackage[round]{graphicx, natbib}'),
      generic,
    ),
  ).toBe(generic);
  expect(
    manuscriptCitationTemplate(
      draft('', 'Earlier \\citep{synthetic}.'),
      generic,
    ),
  ).toBe(generic);
  for (const command of ['parencite', 'autocite'] as const) {
    const template = {
      ...generic,
      id: 'operator-generic-' + command + '@1',
      citationCommand: command,
    };
    expect(
      manuscriptCitationTemplate(draft('\\RequirePackage{biblatex}'), template),
    ).toBe(template);
    expect(
      savedCitationTemplateCompatible(
        draft('\\RequirePackage{biblatex}'),
        template,
      ),
    ).toBe(true);
  }
  const venue = { ...generic, id: 'explicit-venue-template' };
  expect(manuscriptCitationTemplate(draft(), venue)).toBe(venue);
  expect(manuscriptCitationTemplate(draft(), undefined)).toBeUndefined();
});

it.each([
  '% \\usepackage{natbib}\r\n',
  '\\newcommand{\\example}{\\usepackage{natbib}}',
  '\\verb|\\usepackage{natbib}|',
  '\\texttt{\\usepackage{natbib}}',
  '\\iffalse\\usepackage{natbib}\\fi',
  '\\usepackage{\\dynamic}',
])(
  'does not treat inactive or dynamic package examples as command availability: %s',
  (preamble) => {
    expect(
      manuscriptCitationTemplate(draft(preamble), generic)?.citationCommand,
    ).toBe('cite');
    expect(savedCitationTemplateCompatible(draft(preamble), generic)).toBe(
      false,
    );
  },
);

it('uses only reachable source and refuses ambiguous or malformed generic source representations', () => {
  const input = draft();
  const unreachable = {
    ...input,
    sources: { ...input.sources, 'archive/old.tex': '\\usepackage{natbib}' },
  };
  expect(
    manuscriptCitationTemplate(unreachable, generic)?.citationCommand,
  ).toBe('cite');
  const malformed = {
    root: 'main.tex',
    sources: { 'main.tex': '\\documentclass{article}\\begin{verbatim}' },
  };
  expect(manuscriptCitationTemplate(malformed, generic)).toBeUndefined();
  expect(savedCitationTemplateCompatible(malformed, generic)).toBe(false);
  const ambiguous = {
    sources: {
      'a.tex': '\\documentclass{article}',
      'b.tex': '\\documentclass{article}',
    },
  };
  expect(manuscriptCitationTemplate(ambiguous, generic)).toBeUndefined();
  expect(
    savedCitationTemplateCompatible(draft(), {
      ...generic,
      id: 'operator-generic-cite@1',
    }),
  ).toBe(false);
});

/** Real parser/evidence/preview/decision mechanics; declared synthetic evidence, no model. */
async function accepted(
  template: ConfirmedTemplate,
  input: string | Draft = '',
) {
  const synthetic = createSyntheticDemoSessions();
  const sessions = new ReviewSessions({
    ...synthetic.options,
    template,
    decisionActor: reviewOwner.subject,
  });
  const opened = sessions.open(
    typeof input === 'string' ? draft(input) : input,
  );
  const ref = { sessionId: opened.sessionId, revision: opened.revision };
  const batch = sessions.nextBatch(ref)!;
  sessions.recordAssessment({
    ...ref,
    assessment: {
      batchId: batch.id,
      revision: ref.revision,
      attribution: {
        host: 'synthetic citation compatibility fixture',
        model: 'no-inference',
      },
      paragraphs: batch.paragraphs.map((p) => ({
        paragraphId: p.id,
        findings: p.text.includes(claim)
          ? [
              {
                claim,
                kind: 'uncited-claim',
                reason: 'Synthetic mechanical finding.',
                ambiguous: false,
              },
            ]
          : [],
      })),
    },
  });
  const gap = sessions.report(ref).findings[0]!.gap;
  const candidate = (
    await sessions.inspectEvidence(
      { ...ref, claimId: gap.id, input: {} },
      new AbortController().signal,
    )
  ).candidates[0]!;
  sessions.recordEvidenceAssessment({
    ...ref,
    claimId: gap.id,
    evidenceId: candidate.id,
    assessment: {
      attribution: {
        host: 'synthetic citation compatibility fixture',
        model: 'no-inference',
      },
      answer: {
        label: 'supported',
        explanation: 'Exact synthetic text, not semantic acceptance.',
        sentenceQuotes: [{ text: claim, start: 0, end: claim.length }],
        abstractQuotes: [{ text: claim, start: 0, end: claim.length }],
      },
    },
  });
  const preview = sessions.previewCitation({
    ...ref,
    claimId: gap.id,
    evidenceId: candidate.id,
    templateId: template.id,
  });
  if (preview.status !== 'proposed') throw Error(preview.reason);
  sessions.decide({
    ...ref,
    generation: opened.generation,
    claimId: gap.id,
    evidenceId: candidate.id,
    previewId: preview.id,
    action: 'accept',
  });
  const artifact = sessions.export(ref);
  const checkpoint: Extract<
    StoredReviewCheckpoint,
    { schemaVersion: 'rai-owned-review-checkpoint@2' }
  > = {
    schemaVersion: 'rai-owned-review-checkpoint@2',
    reviewId: ref.sessionId,
    revision: ref.revision,
    projectId: 'fixture-project',
    snapshotId: 'fixture-snapshot',
    rawHash: 'a'.repeat(64),
    derivedHash: 'b'.repeat(64),
    report: artifact.report,
    savedBy: reviewOwner.subject,
    savedAt: '2026-12-03T00:00:00Z',
    source: {
      projectId: 'fixture-project',
      documentId: 'fixture-document',
      snapshotId: 'fixture-snapshot',
      rawHash: 'a'.repeat(64),
      extractionDerivedHash: 'b'.repeat(64),
      root: 'main.tex',
      sourceHash: 'c'.repeat(64),
      sourceBytes: 1,
      sourceFiles: 2,
      inspectedFiles: 2,
      intakeState: 'partial',
      parserLimitations: { count: 0, sha256: 'd'.repeat(64) },
      intakeLimitations: { count: 0, sha256: 'e'.repeat(64) },
    },
    warnings: [],
    limitations: [],
  };
  sessions.close();
  synthetic.close();
  return { artifact, checkpoint };
}

it.each([
  [
    {
      ...generic,
      id: 'operator-generic-cite@1',
      citationCommand: 'cite' as const,
    },
    '',
  ],
  [generic, '\\usepackage{natbib}'],
])(
  'keeps a compatible historical acceptance byte-identical in saved export',
  async (template, preamble) => {
    const { artifact, checkpoint } = await accepted(template, preamble);
    const changed = Object.fromEntries(
      Object.entries(artifact.proposedSources).filter(
        ([file, text]) => artifact.draft.sources[file] !== text,
      ),
    );
    expect(savedSourceProposalZip(checkpoint, artifact.draft)).toEqual(
      sourceProposalZip(changed),
    );
    expect(checkpoint).not.toHaveProperty('saveSequence');
  },
);

it('refuses an incompatible older acceptance without altering its edits, evidence or decision', async () => {
  const { artifact, checkpoint } = await accepted(generic);
  expect(artifact.proposedSources['main.tex']).toContain('\\citep{synthetic}');
  const preserved = structuredClone(checkpoint);
  expect(() => savedSourceProposalZip(checkpoint, artifact.draft)).toThrow(
    'REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE',
  );
  expect(checkpoint).toEqual(preserved);
});

it.each([
  ['citep', 'natbib'],
  ['parencite', 'biblatex'],
  ['autocite', 'biblatex'],
] as const)(
  'preserves a first accepted %s citation when its package is loaded through nested preamble inputs',
  async (citationCommand, packageName) => {
    const template = {
      ...generic,
      id: 'operator-generic-' + citationCommand + '@1',
      citationCommand,
    };
    const original = draft('\\input{config/preamble}');
    const input = {
      ...original,
      sources: {
        ...original.sources,
        'config/preamble.tex': '\\input packages\n',
        'config/packages.tex': '\\RequirePackage{' + packageName + '}\n',
      },
    };
    const { artifact, checkpoint } = await accepted(template, input);
    expect(artifact.proposedSources['main.tex']).toContain(
      '\\' + citationCommand + '{synthetic}',
    );
    const preserved = structuredClone(checkpoint);
    expect(savedSourceProposalZip(checkpoint, artifact.draft)).toEqual(
      sourceProposalZip(
        Object.fromEntries(
          Object.entries(artifact.proposedSources).filter(
            ([file, text]) => artifact.draft.sources[file] !== text,
          ),
        ),
      ),
    );
    expect(checkpoint).toEqual(preserved);
    expect(manuscriptCitationTemplate(input, template)).toBe(template);
  },
);

it.each([
  ['% \\input{preamble}\n', ''],
  ['\\newcommand{\\example}{\\input{preamble}}', ''],
  ['\\texttt{\\input{preamble}}', ''],
  ['\\iffalse\\input{preamble}\\fi', ''],
  ['', '\\input{preamble}'],
])(
  'ignores inactive or body-only preamble includes: %s / %s',
  (before, body) => {
    const original = draft(before, body);
    const input = {
      ...original,
      sources: { ...original.sources, 'preamble.tex': '\\usepackage{natbib}' },
    };
    expect(manuscriptCitationTemplate(input, generic)?.citationCommand).toBe(
      'cite',
    );
    expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
  },
);

it('stops at an included document start before later root packages', () => {
  const original = draft('\\input{preamble}\n\\usepackage{natbib}');
  const input = {
    ...original,
    sources: {
      ...original.sources,
      'preamble.tex': '\\begin{document}\n\\usepackage{natbib}',
    },
  };
  expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
});

it('refuses ambiguous include paths and terminates preamble cycles', () => {
  const original = draft('\\input{config/preamble}');
  const input = {
    ...original,
    sources: {
      ...original.sources,
      'config/preamble.tex': '\\input{packages}',
      'config/packages.tex': '\\usepackage{natbib}',
      'packages.tex': '\\usepackage{natbib}',
    },
  };
  expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
  const cyclic = {
    ...original,
    sources: {
      ...original.sources,
      'config/preamble.tex': '\\input{preamble}\n\\usepackage{natbib}',
    },
  };
  expect(savedCitationTemplateCompatible(cyclic, generic)).toBe(true);
});
it.each(['\n', '\r\n', '\r'])(
  'does not emit a natbib command declared after an included file ends with %j',
  async (lineEnding) => {
    const original = draft('\\input{preamble}');
    const input = {
      ...original,
      sources: {
        ...original.sources,
        'preamble.tex':
          '\\endinput' + lineEnding + '\\usepackage{natbib}' + lineEnding,
      },
    };
    const { artifact } = await accepted(
      manuscriptCitationTemplate(input, generic)!,
      input,
    );
    expect(artifact.proposedSources['main.tex']).toContain('\\cite{synthetic}');
  },
);

it('honors declarations on the same line as endinput and resumes the parent', () => {
  const original = draft('\\input{preamble}\n\\usepackage{biblatex}');
  const input = {
    ...original,
    sources: {
      ...original.sources,
      'preamble.tex': '\\endinput\\usepackage{natbib}\n',
    },
  };
  const biblatex: ConfirmedTemplate = {
    ...generic,
    id: 'operator-generic-parencite@1',
    citationCommand: 'parencite',
  };
  expect(manuscriptCitationTemplate(input, generic)).toBe(generic);
  expect(manuscriptCitationTemplate(input, biblatex)).toBe(biblatex);
});

const includedPreamble = (text: string, parent = ''): Draft => {
  const input = draft('\\input{preamble}\n' + parent);
  return { ...input, sources: { ...input.sources, 'preamble.tex': text } };
};

it.each(['\n', '\r\n', '\r'])(
  'treats balanced-group endinput as executable through the current line only (%j)',
  (ending) => {
    for (const group of [
      '{\\endinput}',
      '{{\\endinput}}',
      '\\begingroup\\endinput\\endgroup',
    ]) {
      const input = includedPreamble(
        group + ending + '\\usepackage{natbib}' + ending,
      );
      const original = structuredClone(input);
      expect(manuscriptCitationTemplate(input, generic)?.citationCommand).toBe(
        'cite',
      );
      expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
      expect(input).toEqual(original);
    }
  },
);

it.each(['\n', '\r\n', '\r'])(
  'finishes the grouped endinput line and resumes the parent with zero brace depth (%j)',
  (ending) => {
    const stopped = includedPreamble(
      '{\\endinput}' + ending + '\\usepackage{natbib}' + ending,
      '\\RequirePackage{biblatex}',
    );
    const biblatex: ConfirmedTemplate = {
      ...generic,
      id: 'operator-generic-parencite@1',
      citationCommand: 'parencite',
    };
    expect(manuscriptCitationTemplate(stopped, generic)?.citationCommand).toBe(
      'cite',
    );
    expect(manuscriptCitationTemplate(stopped, biblatex)).toBe(biblatex);
    const sameLine = includedPreamble(
      '{\\endinput}\\usepackage{natbib}' + ending,
    );
    expect(manuscriptCitationTemplate(sameLine, generic)).toBe(generic);
    expect(savedCitationTemplateCompatible(sameLine, generic)).toBe(true);
  },
);

it.each([
  '% {\\endinput}\n',
  '\\newcommand{\\stopExample}{{\\endinput}}\n',
  '\\def\\stopExample{{\\endinput}}\n',
  '\\verb|{\\endinput}|\n',
  '\\begin{verbatim}\n{\\endinput}\n\\end{verbatim}\n',
  '{\\newif\\ifdraft}\n',
])(
  'does not execute masked endinput examples or newif declarator names: %s',
  (example) => {
    const input = includedPreamble(example + '\\usepackage{natbib}\n');
    expect(manuscriptCitationTemplate(input, generic)).toBe(generic);
    expect(savedCitationTemplateCompatible(input, generic)).toBe(true);
  },
);

it.each(['\\iffalse{\\endinput}\\fi\n', '{\\iffalse\\endinput\\fi}\n'])(
  'does not evaluate even a literal false branch to certify package text after its possible stop: %s',
  (condition) => {
    const input = includedPreamble(condition + '\\usepackage{natbib}\n');
    expect(manuscriptCitationTemplate(input, generic)?.citationCommand).toBe(
      'cite',
    );
    expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
  },
);

it('uses the safe fresh command and refuses an old incompatible saved acceptance without repairing it', async () => {
  const input = includedPreamble('{\\endinput}\r\n\\usepackage{natbib}\r\n');
  const selected = manuscriptCitationTemplate(input, generic)!;
  const fresh = await accepted(selected, input);
  expect(fresh.artifact.proposedSources['main.tex']).toContain(
    '\\cite{synthetic}',
  );
  expect(fresh.artifact.proposedSources['main.tex']).not.toContain(
    '\\citep{synthetic}',
  );
  expect(fresh.artifact.draft.sources['preamble.tex']).toBe(
    input.sources['preamble.tex'],
  );
  const old = await accepted(generic, input),
    preserved = structuredClone(old.checkpoint);
  expect(old.artifact.proposedSources['main.tex']).toContain(
    '\\citep{synthetic}',
  );
  expect(() =>
    savedSourceProposalZip(old.checkpoint, old.artifact.draft),
  ).toThrow('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
  expect(old.checkpoint).toEqual(preserved);
  expect(old.artifact.draft.sources).toEqual(input.sources);
});

it('preserves a valid same-line package acceptance byte-for-byte in saved export', async () => {
  const input = includedPreamble('{\\endinput}\\usepackage{natbib}\n');
  const { artifact, checkpoint } = await accepted(generic, input);
  const changed = Object.fromEntries(
    Object.entries(artifact.proposedSources).filter(
      ([path, text]) => artifact.draft.sources[path] !== text,
    ),
  );
  expect(savedSourceProposalZip(checkpoint, artifact.draft)).toEqual(
    sourceProposalZip(changed),
  );
});

it('processes an input on the same grouped-endinput line before resuming the parent', () => {
  const original = includedPreamble('{\\endinput}\\input{packages}\n');
  const input = {
    ...original,
    sources: { ...original.sources, 'packages.tex': '\\usepackage{natbib}\n' },
  };
  expect(manuscriptCitationTemplate(input, generic)).toBe(generic);
  expect(savedCitationTemplateCompatible(input, generic)).toBe(true);
});

it('does not inspect body-only grouped endinput or packages as preamble availability', () => {
  const input = draft('', '{\\endinput}\\usepackage{natbib}');
  expect(manuscriptCitationTemplate(input, generic)?.citationCommand).toBe(
    'cite',
  );
  expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
});

it.each(['\n', '\r\n', '\r'])(
  'withholds later package availability after a possibly executed conditional stop (%j)',
  (ending) => {
    for (const condition of [
      '\\iftrue\\endinput\\fi',
      '\\ifdraft\\endinput\\fi',
      '\\ifdraft\\else\\endinput\\fi',
      '\\newif\\ifdraft\\ifdraft\\endinput\\fi',
      '\\ifdraft{\\ifodd1\\endinput\\fi}\\fi',
      '\\ifcase0\\or\\endinput\\fi',
    ]) {
      const input = includedPreamble(
        condition + ending + '\\usepackage{natbib}' + ending,
      );
      const before = structuredClone(input);
      expect(manuscriptCitationTemplate(input, generic)?.citationCommand).toBe(
        'cite',
      );
      expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
      expect(input).toEqual(before);
    }
  },
);

it('preserves known unconditional packages, same-line commands and parent continuation around a possible stop', () => {
  const before = includedPreamble(
    '\\usepackage{natbib}\n\\ifdraft\\endinput\\fi\n',
  );
  expect(manuscriptCitationTemplate(before, generic)).toBe(generic);
  const sameLine = includedPreamble(
    '\\iftrue\\endinput\\fi\\usepackage{natbib}\n',
  );
  expect(manuscriptCitationTemplate(sameLine, generic)).toBe(generic);
  const parent = includedPreamble(
    '\\ifdraft{\\endinput}\\fi\n\\usepackage{natbib}\n',
    '\\RequirePackage{biblatex}',
  );
  const biblatex: ConfirmedTemplate = {
    ...generic,
    id: 'operator-generic-parencite@1',
    citationCommand: 'parencite',
  };
  expect(manuscriptCitationTemplate(parent, generic)?.citationCommand).toBe(
    'cite',
  );
  expect(manuscriptCitationTemplate(parent, biblatex)).toBe(biblatex);
});

it('refuses old saved conditional-stop citep acceptance without changing its evidence, edits or source bytes', async () => {
  const input = includedPreamble(
    '\\iftrue\\endinput\\fi\n\\usepackage{natbib}\n',
  );
  const old = await accepted(generic, input),
    preserved = structuredClone(old.checkpoint);
  expect(savedCitationTemplateCompatible(old.artifact.draft, generic)).toBe(
    false,
  );
  expect(() =>
    savedSourceProposalZip(old.checkpoint, old.artifact.draft),
  ).toThrow('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
  expect(old.checkpoint).toEqual(preserved);
  expect(old.artifact.draft.sources).toEqual(input.sources);
  const fresh = await accepted(
    manuscriptCitationTemplate(input, generic)!,
    input,
  );
  expect(fresh.artifact.proposedSources['main.tex']).toContain(
    '\\cite{synthetic}',
  );
});

it.each(['\n', '\r\n', '\r'])(
  'does not infer citep from inactive citations or includes after endinput with %j',
  async (lineEnding) => {
    for (const inactive of [
      'Ignored \\citep{synthetic}.',
      '\\input{ignored}',
    ]) {
      const original = draft('\\input{preamble}');
      const input = {
        ...original,
        sources: {
          ...original.sources,
          'preamble.tex': '\\endinput' + lineEnding + inactive + lineEnding,
          'ignored.tex': 'Inactive descendant \\citep{synthetic}.',
        },
      };
      const template = manuscriptCitationTemplate(input, generic)!;
      expect(template.citationCommand).toBe('cite');
      expect(savedCitationTemplateCompatible(input, generic)).toBe(false);
      const { artifact } = await accepted(template, input);
      expect(artifact.proposedSources['main.tex']).toContain(
        '\\cite{synthetic}',
      );
      expect(artifact.proposedSources['main.tex']).not.toContain(
        '\\citep{synthetic}',
      );
    }
  },
);

it('retains active same-line citations and resumes citation conventions in the parent', () => {
  for (const [preamble, body] of [
    ['\\endinput Active \\citep{synthetic}.\n', ''],
    ['\\endinput\n', 'Active parent \\citep{synthetic}.'],
  ]) {
    const original = draft('\\input{preamble}', body);
    const input = {
      ...original,
      sources: { ...original.sources, 'preamble.tex': preamble! },
    };
    expect(manuscriptCitationTemplate(input, generic)).toBe(generic);
  }
});
