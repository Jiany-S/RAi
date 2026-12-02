import assert from 'node:assert/strict';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRelay } from '../../scripts/citation-review-relay.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import { receipt, writeJson } from './capture.js';
import { convertDiagnostic } from './convert.js';

import { results } from './workspace.js';

export async function makeExample(fixtureId = 'worked-example') {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/u.test(fixtureId))
    throw new Error('INVALID_FIXTURE_ID');
  const extended = fixtureId.startsWith('overlap-');
  const root = join(results, 'examples');
  await mkdir(root, { recursive: true });
  const directory = join(root, fixtureId);
  await mkdir(directory);

  const claims = [
    'A borrowed calibration needs credit.',
    'The instrument was designed by the cited authors.',
    'The measured increase applied to every material.',
    'Our experiment produced an original finding.',
    'The established literature provides this synthesis.',
    'A later passage supports the temperature range.',
    'An ordinary paragraph remains unassessed.',
    'A further synthetic paragraph remains unassessed.',
  ];
  const suffixes = [
    '',
    ' \\cite{x}',
    ' \\cite{x,y}',
    ' A nearby discussion cites another work \\cite{y}.',
    ' \\cite{x}',
    ' \\cite{y}',
    '',
    extended ? ' \\cite{x}' : '',
  ];
  const main =
    '\\documentclass{article}\n\\begin{document}\n\n' +
    claims.map((text, index) => text + suffixes[index]).join('\n\n') +
    '\n\n\\bibliography{refs}\n\\end{document}\n';
  const draft = {
    root: 'main.tex',
    sources: {
      'main.tex': main,
      'refs.bib':
        '@article{x,title={Synthetic work X},year={2026}}\n@article{y,title={Synthetic work Y},year={2026}}',
    },
  };
  const sourceQuote = 'The synthetic calibration was described here.';
  const snapshot = {
    schemaVersion: 'rai-source-snapshot@1',
    documents: [
      {
        sourceId: 'unit-calibration',
        work: 'arxiv:2608.12345v2',
        authorization: 'operator-selected',
        kind: 'source-text',
        text: sourceQuote,
        section: 'Calibration',
      },
    ],
    records: [],
  };
  const draftBytes = Buffer.from(JSON.stringify(draft));
  const snapshotBytes = Buffer.from(JSON.stringify(snapshot));
  await writeFile(join(directory, 'draft.json'), draftBytes, { flag: 'wx' });
  await writeFile(join(directory, 'snapshot.json'), snapshotBytes, {
    flag: 'wx',
  });
  const paragraphs = prepareCitationParagraphs(draft);
  assert.equal(paragraphs.paragraphs.length, 8);
  const span = (index: number) => {
    const claimText = claims[index]!;
    const start = main.indexOf(claimText);
    return {
      file: 'main.tex',
      start,
      end: start + claimText.length,
      claimText,
    };
  };
  function pair(id: string, index: number, key: string) {
    const { file, start, end } = span(index);
    return { id, file, start, end, key };
  }
  const citedPairs = [
    pair('wrong-x', 1, 'x'),
    pair('scope-x', 2, 'x'),
    pair('scope-y', 2, 'y'),
    pair('synthesis-x', 4, 'x'),
    pair('deep-y', 5, 'y'),
  ];
  if (extended) citedPairs.push(pair('gap-labeled-x', 7, 'x'));
  const pins = {
    id: 'development-draft',
    draft: { path: 'draft.json', ...receipt(draftBytes) },
    snapshot: { path: 'snapshot.json', ...receipt(snapshotBytes) },
    revision: paragraphs.revision,
    citedPairs,
  };

  function target(
    id: string,
    kind: string,
    index: number,
    extra: object = {},
    citedPairIds: string[] = [],
  ) {
    return {
      id,
      status: 'applicable',
      label: {
        kind,
        ...span(index),
        acceptableAlternatives: [],
        annotator: 'synthetic fixture',
        adjudication: 'single',
        disagreementNotes: [],
        ...extra,
      },
      citedPairIds,
    };
  }
  const slots = [
    target('citation-needed', 'unmarked-removal', 0, {
      expectedSource: { kind: 'arxiv', arxivId: '2608.12345', version: 1 },
      acceptableAlternatives: [
        { kind: 'arxiv', arxivId: '2608.12345', version: 2 },
      ],
      removedCitation: { key: 'x', text: '\\cite{x}' },
    }),
    target(
      'citation-source-mismatch',
      'wrong-citation',
      1,
      { citedKeys: ['x'] },
      ['wrong-x'],
    ),
    target(
      'material-scope-error',
      'unsupported-claim',
      2,
      { citedKeys: ['x'] },
      ['scope-x'],
    ),
    target('own-result-control', 'own-result', 3),
    target(
      'review-synthesis-control',
      'valid-synthesis',
      4,
      { citedKeys: ['x'] },
      ['synthesis-x'],
    ),
    target(
      'deep-passage-control',
      'correctly-supported',
      5,
      { citedKeys: ['y'] },
      ['deep-y'],
    ),
    {
      id: 'nearby-attribution',
      status: 'inapplicable',
      reason: 'No eligible synthetic example.',
    },
  ];

  if (extended) {
    const expanded = (
      id: string,
      kind: string,
      text: string,
      extra: object = {},
    ) => {
      const row = target(id, kind, 6, extra);
      const start = main.indexOf(text);
      return {
        ...row,
        label: {
          ...row.label,
          start,
          end: start + text.length,
          claimText: text,
        },
      };
    };
    slots.push(
      expanded(
        'overlap-gap-long',
        'unmarked-removal',
        'An ordinary paragraph',
        {
          expectedSource: { kind: 'arxiv', arxivId: '2608.12345', version: 2 },
          removedCitation: { key: 'x', text: '\\cite{x}' },
        },
      ),
      expanded('overlap-control-short', 'own-result', 'remains unassessed.'),
      target(
        'gap-labeled-support',
        'unsupported-claim',
        7,
        { citedKeys: ['x'] },
        ['gap-labeled-x'],
      ),
    );
  }

  function check(index: number, extra: object) {
    return {
      file: 'main.tex',
      claim: { text: claims[index] },
      issueType: 'claim-support',
      disposition: 'problem',
      identity: 'not-checked',
      support: 'not-assessed',
      sourceEvidence: [],
      reason: 'Synthetic first-review assertion.',
      proposedFix: null,
      remainingDecision: null,
      ...extra,
    };
  }
  const reply = JSON.stringify({
    kind: 'final-review',
    coverage: {
      basis: 'self-reported',
      reportedAssessed: 3,
      reportedTotal: 8,
      assessedParagraphIds: paragraphs.paragraphs
        .slice(0, 3)
        .map((item) => item.id),
      deferredParagraphIds: [],
      limitations: ['This is a partial synthetic review.'],
    },
    checks: [
      check(0, {
        issueType: 'uncited-claim',
        support: 'supported',
        proposedFix: 'Cite the calibration source.',
        ...(extended ? { claim: { text: claims[0]!.slice(0, -1) } } : {}),
        sourceEvidence: [sourceQuote, 'This quote is absent.'].map((text) => ({
          sourceId: 'unit-calibration',
          work: 'arxiv:2608.12345v2',
          scope: 'full-text-passage',
          locator: 'Calibration',
          quote: { text },
        })),
      }),
      check(1, { issueType: 'wrong-source', citedKeys: ['x'] }),
      check(2, { support: 'unsupported' }),
      check(3, { support: 'unsupported' }),
      extended
        ? check(4, {
            claim: { text: claims[4]! + suffixes[4] },
            citedKeys: ['x'],
            issueType: 'claim-support',
            support: 'partially-supported',
          })
        : check(4, { issueType: 'other' }),
      check(5, {
        disposition: 'unresolved',
        support: 'not-enough-evidence',
        citedKeys: ['y'],
      }),
      ...(extended
        ? [
            check(0, {
              claim: { text: claims[0]!.slice(2) },
              issueType: 'uncited-claim',
            }),
            check(6, { issueType: 'uncited-claim' }),
            check(7, { issueType: 'uncited-claim', citedKeys: ['x'] }),
          ]
        : []),
    ],
    limitations: [],
  });
  await writeFile(join(directory, 'ordinary.reply'), reply, { flag: 'wx' });
  async function runTool(id: string, arm: 'B' | 'C', replies: string[]) {
    const operatorSession = join(directory, id);
    await mkdir(operatorSession);
    const relayRun = join(operatorSession, 'relay');
    const relay = await createRelay({
      draft,
      sourceSnapshot: snapshot,
      runDir: relayRun,
      condition: arm === 'B' ? 'mcp-generic' : 'mcp-rai',
      inputFileHashes: {
        draft: pins.draft.sha256,
        sourceSnapshot: pins.snapshot.sha256,
      },
    });
    try {
      for (const response of replies) await relay.submit({ response });
    } finally {
      await relay.close('synthetic-example-close');
    }
    return { id, draftId: pins.id, arm, operatorSession, relayRun };
  }
  const b = await runTool('development-B', 'B', [
    '{"kind":"final-review",',
    reply,
  ]);
  const c = await runTool('development-C', 'C', [
    '{"kind":"final-review","checks":[]}',
  ]);
  const corrupt = await runTool('development-integrity', 'B', [reply]);
  await rename(
    join(corrupt.relayRun, 'turn-01-response.txt'),
    join(corrupt.relayRun, 'retained-original.txt'),
  );
  await writeFile(
    join(corrupt.relayRun, 'turn-01-response.txt'),
    reply + '\n',
    { flag: 'wx' },
  );

  const validationDraft = { ...pins, id: 'validation-draft' };
  const input = join(directory, 'operator-plan.json');
  await writeJson(input, {
    kind: 'citation-review-observation-plan@1',
    drafts: [pins, validationDraft],
    attempts: [
      {
        id: 'development-A',
        draftId: pins.id,
        arm: 'A',
        reply: 'ordinary.reply',
      },
      b,
      c,
      corrupt,
      {
        id: 'validation-A',
        draftId: validationDraft.id,
        arm: 'A',
        reply: 'missing.reply',
        reason: 'synthetic missing export',
      },
    ],
  });
  const targetPlan = join(directory, 'target-plan.json');
  await writeJson(targetPlan, {
    kind: 'citation-review-proposed-target-plan@1',
    labelBasis: 'citation-review-cases@1',
    families: [pins, validationDraft].map((row, index) => ({
      id: index === 0 ? 'synthetic-development' : 'synthetic-validation',
      draftId: row.id,
      revision: row.revision,
      draftSha256: row.draft.sha256,
      sourceSnapshotSha256: row.snapshot.sha256,
      split: index === 0 ? 'development' : 'validation',
      slots,
    })),
  });
  const converted = await convertDiagnostic(input, 'example-' + fixtureId);
  return {
    targetPlan,
    observations: join(converted.directory, 'observations.json'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await makeExample(process.argv[2])));
}
