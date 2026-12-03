import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'vitest';
import { createRelay } from '../../scripts/citation-review-relay.js';
import { writeArmAAttachments } from '../../evals/retrieval-study/arm-a-attachments.js';
import { score } from '../../evals/retrieval-study/score.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import {
  prepareCapture,
  receipt,
  writeJson,
} from '../../evals/retrieval-study/capture.js';
import {
  captureDualCopy,
  DUAL_COPY_ROUTE,
  stageDualCopyCapture,
} from '../../evals/retrieval-study/dual-copy-capture.js';
import { convertDiagnostic as convert } from '../../evals/retrieval-study/convert.js';

import { results } from '../../evals/retrieval-study/workspace.js';
const sample = 'A same synthetic claim.';
const otherFile = 'sections/results.tex';
const otherClaim = '𝛼 and cafe\u0301 with \\textbf{raw TeX} remain.';
const draft = {
  root: 'main.tex',
  sources: {
    'main.tex': [
      '\\documentclass{article}',
      '\\begin{document}',
      '',
      sample + ' \\cite{one,two}',
      '',
      sample + ' More discussion.',
      '',
      '\\input{sections/results}',
      '\\bibliography{refs}',
      '\\end{document}',
    ].join('\r\n'),
    [otherFile]: otherClaim + '\r\n\r\nThe synthetic run ends here.\r\n',
    'refs.bib':
      '@article{one,title={Fake source A},year={2026}}\n@article{two,title={Fake source B},year={2026}}',
  },
};
const sourceQuote = 'Synthetic evidence for 𝛼.';
const sourceText = sourceQuote + '\r\n' + sourceQuote;
const snapshot = {
  schemaVersion: 'rai-source-snapshot@1',
  documents: [
    {
      sourceId: 'fixture-unit',
      work: 'arxiv:2608.12345v2',
      authorization: 'operator-selected',
      kind: 'abstract',
      section: 'Synthetic abstract',
      text: sourceText,
    },
  ],
  records: [],
};
const prepared = prepareCitationParagraphs(draft);
const firstOffset = draft.sources['main.tex'].indexOf(sample);
const secondOffset = draft.sources['main.tex'].indexOf(sample, firstOffset + 1);
const para = prepared.paragraphs.find(
  (row) => row.file === 'main.tex' && row.start === firstOffset,
)!;
const pairs = ['one', 'two'].map((key) => ({
  id: 'pair-' + key,
  file: 'main.tex',
  key,
  start: firstOffset,
  end: firstOffset + sample.length,
}));
const check = {
  file: 'main.tex',
  claim: { text: sample },
  issueType: 'claim-support',
  disposition: 'no-issue',
  identity: 'consistent',
  support: 'supported',
  sourceEvidence: [],
  reason: 'Synthetic check.',
  proposedFix: null,
  remainingDecision: null,
};
const review = {
  kind: 'final-review',
  coverage: {
    basis: 'self-reported',
    reportedAssessed: 1,
    reportedTotal: prepared.paragraphs.length,
    assessedParagraphIds: [para.id, para.id, 'unknown-paragraph-id'],
    deferredParagraphIds: [],
    limitations: ['Only one paragraph checked.'],
  },
  limitations: ['Synthetic limitations.'],
  checks: [
    {
      ...check,
      paragraphId: para.id,
      citedKeys: ['one'],
      sourceEvidence: [
        {
          work: 'self-reported-work',
          sourceId: 'fixture-unit',
          scope: 'full-text-passage',
          quote: {
            text: sourceQuote,
            start: sourceText.lastIndexOf(sourceQuote),
            end: sourceText.length,
          },
          locator: 'Synthetic abstract',
        },
      ],
    },
    { ...check, paragraphId: para.id },
    {
      ...check,
      claim: {
        text: sample,
        start: secondOffset,
        end: secondOffset + sample.length,
      },
    },
    { ...check },
    {
      ...check,
      file: otherFile,
      claim: { text: otherClaim },
      issueType: 'uncited-claim',
      disposition: 'problem',
      proposedFix: 'Consider a citation.',
      support: 'not-enough-evidence',
    },
    { ...check, file: 'unknown.tex' },
    { ...check, support: 'contradiction-from-no-source' },
    {
      ...check,
      paragraphId: para.id,
      citedKeys: ['two'],
      sourceEvidence: [
        {
          work: 'arxiv:2608.12345v2',
          sourceId: 'fixture-unit',
          scope: 'abstract-only',
          quote: { text: 'A quote absent from the frozen unit.' },
          locator: 'Synthetic abstract',
        },
      ],
    },
  ],
};
function fenced(value: unknown) {
  return (
    '\ufeff```json\r\n' +
    JSON.stringify(value, null, 2).replace(/\n/g, '\r\n') +
    '\r\n```'
  );
}
const valid = fenced(review);

async function setup() {
  const testRoot = join(results, 'test-inputs');
  await mkdir(testRoot, { recursive: true });
  const folder = await mkdtemp(join(testRoot, 'synthetic-'));
  const draftBytes = Buffer.from(JSON.stringify(draft));
  const snapshotBytes = Buffer.from(JSON.stringify(snapshot));
  await writeFile(join(folder, 'draft.json'), draftBytes, { flag: 'wx' });
  await writeFile(join(folder, 'snapshot.json'), snapshotBytes, { flag: 'wx' });
  const pins = {
    id: 'sample',
    draft: { path: 'draft.json', ...receipt(draftBytes) },
    snapshot: { path: 'snapshot.json', ...receipt(snapshotBytes) },
    revision: prepared.revision,
    citedPairs: pairs,
  };

  async function open(t: TestContext, id: string, arm: 'B' | 'C') {
    const operatorSession = join(folder, id);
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
    t.onTestFinished(() => relay.close('test-cleanup').then(() => {}));
    return {
      relay,
      slot: { id, arm, draftId: 'sample', relayRun, operatorSession },
      operatorSession,
    };
  }

  async function plan(
    attempts: object[],
    name = 'plan.json',
    entries: object[] = [pins],
  ) {
    const path = join(folder, name);
    await writeJson(path, {
      kind: 'citation-review-observation-plan@1',
      drafts: entries,
      attempts,
    });
    return path;
  }
  const outputId = (label: string) => label + '-' + randomUUID().slice(0, 8);
  return { folder, pins, plan, open, outputId };
}

test('the same BOM/CRLF multi-file review has identical proposed observations in A, B and C', async (t) => {
  const { folder, plan, open, outputId } = await setup();
  const path = join(folder, 'ordinary.reply');
  await writeFile(path, valid, { flag: 'wx' });
  const b = await open(t, 'B1', 'B');
  const c = await open(t, 'C1', 'C');
  const boot = b.relay.bootstrap.handle as object;
  function requests(rows: object[]) {
    return b.relay.submit({
      response: JSON.stringify({ kind: 'tool-requests', requests: rows }),
    });
  }
  const frame = await requests([
    {
      name: 'rai_review_next_batch',
      arguments: { ...boot, maxParagraphs: 20 },
    },
  ]);
  const resultRows = frame.results as {
    result: {
      structuredContent: {
        result: {
          id: string;
          paragraphs: { id: string }[];
        };
      };
    };
  }[];
  const batch = resultRows[0]!.result.structuredContent.result;
  await requests([
    {
      name: 'rai_review_record_assessment',
      arguments: {
        ...boot,
        assessment: {
          batchId: batch.id,
          revision: prepared.revision,
          attribution: { host: 'synthetic', model: 'fixture' },
          paragraphs: batch.paragraphs.map(({ id }: { id: string }) => ({
            paragraphId: id,
            findings: [],
          })),
        },
      },
    },
    { name: 'rai_review_cited_report', arguments: boot },
    { name: 'rai_review_open', arguments: boot },
  ]);
  for (const item of [b, c])
    assert.equal(
      (await item.relay.submit({ response: valid })).kind,
      'final-retained',
    );
  const planPath = await plan([
    { id: 'A1', arm: 'A', draftId: 'sample', reply: path },
    b.slot,
    c.slot,
  ]);
  const { directory, report } = await convert(
    planPath,
    outputId('equivalence'),
  );
  const [a, generic, rai] = report.attempts;
  assert.ok(a && generic && rai);
  const observation = a.firstFinal!.observations;
  assert.equal(report.rules, 'proposed-rules');
  assert.ok(observation.status === 'valid');
  assert.deepEqual(generic.firstFinal?.observations, observation);
  assert.deepEqual(rai.firstFinal?.observations, observation);
  assert.deepEqual(generic.relayAcceptedFinal?.observations, observation);
  assert.deepEqual(rai.relayAcceptedFinal?.observations, observation);
  for (const attempt of report.attempts) {
    assert.equal(attempt.status, 'completed');
    assert.equal(attempt.finalComparison.differs, false);
    assert.deepEqual(
      await readFile(join(directory, attempt.firstFinal!.capture.path)),
      Buffer.from(valid),
    );
  }
  assert.equal(a.server, null);
  assert.equal(
    generic.server?.paragraphs.report?.coverage.assessed,
    prepared.paragraphs.length,
  );
  assert.equal(
    generic.server?.paragraphs.assessedIds.length,
    prepared.paragraphs.length,
  );
  assert.equal(
    generic.server?.citedClaims.report?.coverage.hostAssessedClaimPairs,
    0,
  );
  assert.equal(generic.server?.toolErrors[0]?.code, 'TOOL_DENIED');
  assert.equal(generic.server?.toolErrors[0]?.dispatched, false);
  assert.equal(rai.server?.citedClaims.report, null);
  assert.equal(observation.paragraphs.status, 'incomplete');
  assert.equal(observation.paragraphs.assessed, 1);
  assert.deepEqual(observation.paragraphs.unknownAssessedIds, [
    'unknown-paragraph-id',
  ]);
  assert.deepEqual(observation.citedClaims, {
    planned: 2,
    reported: 2,
    reportedPairIds: ['pair-one', 'pair-two'],
  });
  const [
    grounded,
    ambiguous,
    explicit,
    repeated,
    unicode,
    unknown,
    invalid,
    absent,
  ] = observation.checks;
  assert.ok(grounded?.status === 'located' && grounded.evidence[0]?.grounded);
  assert.deepEqual(grounded.evidence[0], {
    sourceId: 'fixture-unit',
    grounded: true,
    locatorGrounding: 'section-confirmed',
    locatorParts: [
      { kind: 'section', reported: 'Synthetic abstract', status: 'match' },
    ],
    span: {
      start: sourceText.lastIndexOf(sourceQuote),
      end: sourceText.length,
    },
    reported: {
      work: 'self-reported-work',
      version: null,
      scope: 'full-text-passage',
      locator: 'Synthetic abstract',
    },
    frozen: {
      work: 'arxiv:2608.12345v2',
      version: 'v2',
      scope: 'abstract-only',
      locator: {
        section: 'Synthetic abstract',
        page: null,
        sourceTextSha256: receipt(Buffer.from(sourceText)).sha256,
        utf16Length: sourceText.length,
      },
    },
    provenance: {
      work: 'mismatch',
      version: 'uncheckable',
      scope: 'mismatch',
      locator: 'match',
    },
  });
  assert.ok(
    ambiguous?.status === 'located' &&
      ambiguous.citationBinding.status === 'ambiguous',
  );
  assert.ok(
    explicit?.status === 'located' && explicit.location.start === secondOffset,
  );
  assert.equal(repeated?.status, 'unlocated');
  assert.ok(
    unicode?.status === 'located' &&
      unicode.location.end === otherClaim.length &&
      unicode.gapKind === 'uncited-claim' &&
      unicode.check.support === 'not-enough-evidence',
  );
  assert.ok(
    unknown?.status === 'unlocated' && unknown.reason === 'UNKNOWN_FILE',
  );
  assert.equal(invalid?.status, 'invalid-check');
  assert.ok(absent?.status === 'located' && !absent.evidence[0]?.grounded);
});

for (const arm of ['B', 'C'] as const) {
  test(
    arm +
      ' flags a rejected first final and a later accepted final without choosing either',
    async (t) => {
      const { open, plan, outputId } = await setup();
      const { relay, slot } = await open(t, 'retry-' + arm, arm);
      const first = 'Unexpected prose.\r\n' + valid.replace(/^\ufeff/u, '');
      assert.equal(
        (await relay.submit({ response: first })).code,
        'INVALID_RESPONSE_JSON',
      );
      assert.equal(
        (await relay.submit({ response: valid })).kind,
        'final-retained',
      );
      const { directory, report } = await convert(
        await plan([slot]),
        outputId('fairness-' + arm),
      );
      const [row] = report.attempts;
      assert.ok(row);
      assert.equal(row.firstFinal?.capture.turn, 1);
      assert.equal(
        row.firstFinal?.capture.intentBasis,
        'malformed-final-marker',
      );
      assert.equal(row.firstFinal?.observations.status, 'invalid');
      assert.equal(row.relayAcceptedFinal?.capture.turn, 2);
      assert.equal(row.relayAcceptedFinal?.observations.status, 'valid');
      assert.equal(row.finalComparison.status, 'different-attempts');
      assert.equal(row.finalComparison.differs, true);
      assert.equal(row.finalComparison.scoringRule, 'first-identifiable-final');
      assert.equal(row.server?.relayErrors[0]?.code, 'INVALID_RESPONSE_JSON');
      assert.deepEqual(
        await readFile(join(directory, row.raw[0]!.path)),
        Buffer.from(first),
      );
      assert.deepEqual(
        await readFile(join(directory, row.raw[1]!.path)),
        Buffer.from(valid),
      );
    },
  );
}

test('an opaque earlier reply is flagged and the operator can record observed final intent', async (t) => {
  const { open, plan, outputId } = await setup();
  const { relay, slot } = await open(t, 'opaque', 'B');
  await relay.submit({ response: 'The first output was truncated.' });
  await relay.submit({ response: valid });
  const unknown = await convert(await plan([slot]), outputId('opaque'));
  assert.equal(
    unknown.report.attempts[0]!.finalComparison.status,
    'earlier-intent-unclassified',
  );
  assert.equal(
    unknown.report.attempts[0]!.finalComparison.earlierUnclassified[0]?.turn,
    1,
  );
  assert.equal(
    unknown.report.attempts[0]!.finalComparison.scoringRule,
    'first-identifiable-final',
  );
  const labeled = await convert(
    await plan([{ ...slot, observedFinalTurns: [1] }], 'labeled.json'),
    outputId('operator-labeled'),
  );
  assert.equal(
    labeled.report.attempts[0]!.firstFinal?.capture.intentBasis,
    'operator-observation',
  );
  assert.equal(labeled.report.attempts[0]!.finalComparison.differs, true);
});

test('invalid, missing, stopped and locked captures keep their planned slots and reasons', async (t) => {
  const { folder, open, plan, outputId } = await setup();
  const broken = join(folder, 'malformed.reply');
  await writeFile(broken, '```json\n{}\n```\n```json\n{}\n```', { flag: 'wx' });
  const empty = join(folder, 'wrong-shape.reply');
  await writeFile(empty, '{"kind":"final-review","checks":[]}', { flag: 'wx' });
  const stopped = await open(t, 'stopped', 'B');
  await stopped.relay.submit({ response: '{"kind":"final-review",' });
  await stopped.relay.close('input-ended');
  const locked = await open(t, 'locked', 'C');
  await locked.relay.close('input-ended');
  const raw = Buffer.from([0xff, 0x61]);
  await writeFile(join(locked.operatorSession, 'capture-01.reply'), raw, {
    flag: 'wx',
  });
  await writeJson(join(locked.operatorSession, 'capture-01.json'), {
    rawFile: 'capture-01.reply',
    ...receipt(raw),
  });
  await writeJson(join(locked.operatorSession, 'attempt-lock.json'), {
    reason: 'capture-failure',
    code: 'INVALID_UTF8',
    capture: 1,
    turn: 1,
    nothingSent: true,
  });
  await writeJson(join(locked.operatorSession, 'operator-summary.json'), {
    reason: 'capture-failure',
    failure: { code: 'INVALID_UTF8' },
    relayReason: 'input-ended',
    finalReceived: false,
  });
  const slots = [
    { id: 'malformed-A', draftId: 'sample', arm: 'A', reply: broken },
    { id: 'wrong-shape-A', draftId: 'sample', arm: 'A', reply: empty },
    {
      id: 'missing-A',
      draftId: 'sample',
      arm: 'A',
      reply: 'absent-a.reply',
      reason: 'export-lost',
    },
    {
      id: 'missing-B',
      draftId: 'sample',
      arm: 'B',
      relayRun: 'no-relay',
      operatorSession: 'no-session',
    },
    stopped.slot,
    { ...locked.slot, observedLockedCaptureFinal: true },
  ];
  const { directory, report } = await convert(
    await plan(slots),
    outputId('planned-failures'),
  );
  assert.equal(report.plannedAttempts, 6);
  assert.deepEqual(
    report.attempts.map((slot) => slot.status),
    ['invalid', 'invalid', 'missing', 'missing', 'stopped', 'locked'],
  );
  assert.deepEqual(
    report.attempts.map((slot) => slot.terminal.reason),
    [
      'INVALID_RESPONSE_JSON',
      'INVALID_REPLY_SHAPE',
      'export-lost',
      'missing-capture',
      'input-ended',
      'capture-failure',
    ],
  );
  assert.ok(
    report.attempts.every(
      (slot) => slot.planned.citedClaims === 2 && slot.planned.paragraphs > 0,
    ),
  );
  const ended = report.attempts[4]!;
  assert.equal(ended.finalComparison.status, 'first-final-not-accepted');
  const last = report.attempts[5]!;
  assert.equal(last.terminal.code, 'INVALID_UTF8');
  assert.equal(last.firstFinal?.observations.status, 'invalid');
  assert.equal(last.raw[0]?.channel, 'unsent-lock');
  assert.deepEqual(await readFile(join(directory, last.raw[0]!.path)), raw);
});

test('a verification lock retains operator bytes when they differ from the relay literal', async (t) => {
  const { open, plan, outputId } = await setup();
  const { relay, slot, operatorSession } = await open(t, 'mismatch', 'B');
  await relay.submit({ response: valid });
  const original = Buffer.from(
    'Unexpected wrapper.\n' + valid.replace(/^\ufeff/u, ''),
  );
  await writeFile(join(operatorSession, 'capture-01.reply'), original, {
    flag: 'wx',
  });
  await writeJson(join(operatorSession, 'attempt-lock.json'), {
    reason: 'capture-failure',
    code: 'RELAY_BYTE_MISMATCH',
    capture: 1,
    turn: 1,
    nothingSent: false,
  });
  const { directory, report } = await convert(
    await plan([slot]),
    outputId('verification-lock'),
  );
  const [row] = report.attempts;
  assert.ok(row);
  assert.equal(row.status, 'locked');
  assert.equal(row.terminal.code, 'RELAY_BYTE_MISMATCH');
  assert.equal(row.firstFinal?.capture.channel, 'locked-input');
  assert.equal(row.relayAcceptedFinal?.capture.channel, 'relay');
  assert.equal(row.finalComparison.differs, true);
  assert.equal(row.finalComparison.scoringRule, 'first-identifiable-final');
  assert.deepEqual(
    await readFile(join(directory, row.firstFinal!.capture.path)),
    original,
  );
  assert.deepEqual(
    await readFile(join(directory, row.relayAcceptedFinal!.capture.path)),
    Buffer.from(valid),
  );
});

test('regression 1 applies the same shared-schema validity to relay-accepted replies', async (t) => {
  const { folder, open, plan, outputId } = await setup();
  const invalid = '{"kind":"final-review","checks":[]}';
  await writeFile(join(folder, 'invalid.reply'), invalid, { flag: 'wx' });
  const b = await open(t, 'invalid-B', 'B');
  const c = await open(t, 'invalid-C', 'C');
  for (const item of [b, c])
    assert.equal(
      (await item.relay.submit({ response: invalid })).kind,
      'final-retained',
    );
  const { report } = await convert(
    await plan([
      { id: 'invalid-A', draftId: 'sample', arm: 'A', reply: 'invalid.reply' },
      b.slot,
      c.slot,
    ]),
    outputId('schema-regression'),
  );
  assert.deepEqual(
    report.attempts.map((row) => row.status),
    ['invalid', 'invalid', 'invalid'],
  );
  for (const row of report.attempts.slice(1)) {
    assert.equal(row.terminal.relayFinalReceived, true);
    assert.equal(row.relayAcceptedFinal?.observations.status, 'invalid');
  }
});

test('regression 2 locates the unique claim and records supplied offsets that disagree', async () => {
  const { folder, plan, outputId } = await setup();
  const input = fenced({
    ...review,
    checks: [
      {
        ...check,
        file: otherFile,
        claim: { text: otherClaim, start: 1, end: otherClaim.length + 1 },
      },
      {
        ...check,
        paragraphId: para.id,
        claim: {
          text: sample,
          start: secondOffset,
          end: secondOffset + sample.length,
        },
      },
    ],
  });
  await writeFile(join(folder, 'offsets.reply'), input, { flag: 'wx' });
  const { directory, report } = await convert(
    await plan([
      { id: 'offsets', draftId: 'sample', arm: 'A', reply: 'offsets.reply' },
    ]),
    outputId('offset-regression'),
  );
  const first = report.attempts[0]!.firstFinal!;
  const unique = first.observations.checks[0];
  assert.ok(unique?.status === 'located');
  assert.deepEqual(unique.suppliedOffsets, {
    start: 1,
    end: otherClaim.length + 1,
    status: 'disagreed',
  });
  assert.equal(unique.location.start, 0);
  assert.equal(first.observations.checks[1]?.status, 'unlocated');
  assert.deepEqual(
    await readFile(join(directory, first.capture.path)),
    Buffer.from(input),
  );
});

test('regression 3 rejects reuse of reply, relay or operator input paths across slots', async () => {
  const { folder, plan, outputId } = await setup();
  await writeFile(join(folder, 'same.reply'), valid, { flag: 'wx' });
  const a = { draftId: 'sample', arm: 'A', reply: 'same.reply' };
  const b = {
    id: 'b',
    draftId: 'sample',
    arm: 'B',
    relayRun: 'run',
    operatorSession: 'op',
  };
  const c = {
    id: 'c',
    draftId: 'sample',
    arm: 'C',
    relayRun: 'run-c',
    operatorSession: 'op-c',
  };
  const pairs = [
    [
      { ...a, id: 'a1' },
      { ...a, id: 'a2', reply: './same.reply' },
    ],
    [b, { ...c, relayRun: './run' }],
    [b, { ...c, operatorSession: './op' }],
  ];
  for (const [index, slots] of pairs.entries()) {
    await assert.rejects(
      convert(
        await plan(slots, 'reuse-' + index + '.json'),
        outputId('reuse-regression'),
      ),
      /DUPLICATE_CAPTURE_INPUT/,
    );
  }
});

test('regression 4 keeps corrupt receipts and missing manifests in an unscoreable inventory slot', async (t) => {
  const { open, plan, outputId } = await setup();
  const b = await open(t, 'receipt-fault', 'B');
  const c = await open(t, 'missing-manifest', 'C');
  const d = await open(t, 'damaged-earlier-turn', 'B');
  await d.relay.submit({ response: '{"kind":"tool-requests","requests":[]}' });
  for (const item of [b, c, d])
    assert.equal(
      (await item.relay.submit({ response: valid })).kind,
      'final-retained',
    );
  await rename(
    join(c.slot.relayRun, 'manifest.json'),
    join(c.slot.relayRun, 'manifest.retained.json'),
  );
  for (const item of [b, d]) {
    await rename(
      join(item.slot.relayRun, 'turn-01-response.txt'),
      join(item.slot.relayRun, 'retained-response.txt'),
    );
  }
  const changed = Buffer.from(valid + '\n');
  await writeFile(join(b.slot.relayRun, 'turn-01-response.txt'), changed, {
    flag: 'wx',
  });
  await writeFile(
    join(d.slot.relayRun, 'turn-01-response.txt'),
    '{"kind":"tool-requests","requests":[]}\n',
    { flag: 'wx' },
  );
  const { directory, report } = await convert(
    await plan([b.slot, c.slot, d.slot]),
    outputId('integrity-regression'),
  );
  assert.equal(report.plannedAttempts, 3);
  assert.deepEqual(
    report.attempts.map((row) => row.status),
    Array(3).fill('integrity-failure'),
  );
  for (const [index, row] of report.attempts.entries()) {
    assert.equal(row.integrity.status, 'failed');
    assert.equal(row.firstFinal?.observations.status, 'unscoreable');
    if (row.relayAcceptedFinal)
      assert.equal(row.relayAcceptedFinal.observations.status, 'unscoreable');
    assert.equal(row.terminal.relayFinalReceived, true);
    assert.deepEqual(
      await readFile(join(directory, row.firstFinal!.capture.path)),
      index === 0 ? changed : Buffer.from(valid),
    );
    assert.equal(row.planned.citedClaims, 2);
  }
});

test('revision regression 3 binds overlapping citation spans only through the cited key', async () => {
  const { folder, plan, outputId } = await setup();
  const near = sample.slice(0, -1);
  const rows = [
    {
      ...check,
      paragraphId: para.id,
      claim: { text: near },
      citedKeys: ['one'],
    },
    { ...check, paragraphId: para.id, claim: { text: near } },
    {
      ...check,
      paragraphId: para.id,
      claim: { text: near },
      citedKeys: ['wrong-key'],
    },
  ];
  await writeFile(
    join(folder, 'near.reply'),
    fenced({ ...review, checks: rows }),
    { flag: 'wx' },
  );
  const output = await convert(
    await plan([
      { id: 'near', draftId: 'sample', arm: 'A', reply: 'near.reply' },
    ]),
    outputId('near-pair'),
  );
  const obs = output.report.attempts[0]!.firstFinal!.observations;
  assert.ok(obs.status === 'valid');
  const [explicit, ambiguous, wrongKey] = obs.checks;
  assert.ok(
    explicit?.status === 'located' &&
      ambiguous?.status === 'located' &&
      wrongKey?.status === 'located',
  );
  assert.deepEqual(explicit.citationBinding.pairIds, ['pair-one']);
  assert.equal(ambiguous.citationBinding.status, 'ambiguous');
  assert.deepEqual(ambiguous.citationBinding.pairIds, []);
  assert.equal(wrongKey.citationBinding.status, 'unmatched-keys');
  assert.deepEqual(wrongKey.citationBinding.pairIds, []);
});

test('plan bytes and revision are verified before conversion', async () => {
  const { plan, pins, outputId } = await setup();
  const slot = {
    id: 'missing',
    arm: 'A',
    draftId: 'sample',
    reply: 'absent-a.reply',
  };
  await assert.rejects(
    convert(
      await plan([slot], 'bad-pin.json', [
        {
          ...pins,
          draft: { ...pins.draft, sha256: '1'.repeat(64) },
        },
      ]),
      outputId('bad-pin'),
    ),
    /PLAN_INPUT_HASH_MISMATCH/,
  );
  await assert.rejects(
    convert(
      await plan([slot], 'bad-revision.json', [
        {
          ...pins,
          revision: '1'.repeat(64),
        },
      ]),
      outputId('bad-revision'),
    ),
    /PLAN_DRAFT_REVISION_MISMATCH/,
  );
});

test('Arm A keeps on-time timing evidence and never scores a capture at cutoff', async (t) => {
  const { folder, pins, plan, outputId } = await setup();
  const approvalPath = join(folder, 'synthetic-arm-a-approval.json');
  await writeJson(approvalPath, {
    route: DUAL_COPY_ROUTE,
    approved: true,
    record: 'synthetic-arm-a',
  });
  t.onTestFinished(() => unlink(approvalPath));
  const codePath = join(folder, 'code.reply');
  const wholePath = join(folder, 'whole.reply');
  const code = JSON.stringify(review);
  await writeFile(codePath, code);
  await writeFile(wholePath, '\x60\x60\x60json\n' + code + '\n\x60\x60\x60');
  const startedAt = '2026-12-03T08:00:00.000Z';
  const deadlineAt = '2026-12-03T09:00:00.000Z';
  const attempts = [];
  for (const [id, capturedAt] of [
    ['on-time', '2026-12-03T08:59:59.999Z'],
    ['late', deadlineAt],
  ] as const) {
    const outDir = join(folder, id);
    await captureDualCopy({ approvalPath, codePath, wholePath, outDir });
    await writeJson(join(outDir, 'arm-a-timing.json'), {
      kind: 'citation-review-arm-a-timing@1',
      startedAt,
      deadlineAt,
      capturedAt,
      captureRecord: receipt(await readFile(join(outDir, 'capture.json'))),
    });
    attempts.push({
      id,
      arm: 'A',
      draftId: 'sample',
      captureDirectory: outDir,
    });
  }
  const planPath = await plan(attempts);
  const converted = await convert(planPath, outputId('arm-a-timing'));
  const [onTime, late] = converted.report.attempts;
  assert.equal(onTime!.firstFinal?.observations.status, 'valid');
  assert.equal(onTime!.armATiming?.startedAt, startedAt);
  assert.equal(late!.status, 'missing');
  assert.equal(late!.firstFinal, null);
  assert.equal(late!.lateCapture?.timing.capturedAt, deadlineAt);
  assert.equal(
    await readFile(
      join(converted.directory, 'late', 'late-response.reply'),
      'utf8',
    ),
    code,
  );
  const scored = score(converted.report, {
    kind: 'citation-review-proposed-target-plan@1',
    labelBasis: 'citation-review-cases@1',
    families: [
      {
        id: 'sample',
        draftId: 'sample',
        revision: pins.revision,
        draftSha256: pins.draft.sha256,
        sourceSnapshotSha256: pins.snapshot.sha256,
        split: 'development',
        slots: [
          { id: 'not-applicable', status: 'inapplicable', reason: 'synthetic' },
        ],
      },
    ],
  });
  assert.deepEqual(
    scored.families[0]?.attempts.map(({ selectedView }) => selectedView),
    ['first-final', null],
  );
  assert.equal(
    scored.families[0]?.attempts[1]?.lateCapture?.timing.capturedAt,
    deadlineAt,
  );
  const timingPath = join(folder, 'on-time', 'arm-a-timing.json');
  const timing = JSON.parse(await readFile(timingPath, 'utf8'));
  timing.captureRecord.sha256 = '0'.repeat(64);
  await writeFile(timingPath, JSON.stringify(timing));
  await assert.rejects(
    convert(planPath, outputId('arm-a-timing-tampered')),
    /ARM_A_TIMING_INVALID/,
  );
});

test('conversion enforces route dispositions in all three arms', async (t) => {
  const { folder, plan, open, outputId } = await setup();
  const approvalPath = join(folder, 'synthetic-capture-approval.json');
  const approval = 'synthetic-conversion';
  await writeJson(approvalPath, {
    route: DUAL_COPY_ROUTE,
    approved: true,
    record: approval,
  });
  t.onTestFinished(() => unlink(approvalPath));
  const bytes = JSON.stringify(review);
  const frame = (text: string) =>
    '\x60\x60\x60json\n' + text + '\n\x60\x60\x60';

  async function save(id: string, whole: string, code?: string) {
    const wholePath = join(folder, id + '-whole.reply');
    const codePath =
      code === undefined ? undefined : join(folder, id + '-code.reply');
    await writeFile(wholePath, whole);
    if (codePath && code !== undefined) await writeFile(codePath, code);
    const outDir = join(folder, id);
    await captureDualCopy({ approvalPath, wholePath, codePath, outDir });
    return outDir;
  }
  const invalid = await save('A-invalid', bytes);
  const failed = await save('A-failed', frame(bytes), '{}');
  const accepted = await save('A-accepted', frame(bytes), bytes);
  const b = await open(t, 'B1', 'B');
  const c = await open(t, 'C1', 'C');
  for (const item of [b, c]) {
    await writeJson(join(item.operatorSession, 'capture-route.json'), {
      route: DUAL_COPY_ROUTE,
      approval,
    });
    for (const turn of [1, 2]) {
      const directory = await save(
        item.slot.id + '-' + turn,
        turn === 1 ? bytes : frame(bytes),
        turn === 1 ? undefined : bytes,
      );
      const checked = await stageDualCopyCapture(
        directory,
        join(item.operatorSession, 'capture-0' + turn + '-dual'),
        { record: approval },
      );
      assert.ok(checked.selected);
      const prepared = await prepareCapture(
        checked.selected.path,
        item.operatorSession,
        turn,
        turn,
        checked,
      );
      assert.ok(prepared.ok);
      const reply = await item.relay.submitLine(prepared.line.toString('utf8'));
      assert.equal(reply.kind, turn === 1 ? 'relay-error' : 'final-retained');
    }
  }
  const planPath = await plan([
    { id: 'A1', arm: 'A', draftId: 'sample', captureDirectory: invalid },
    b.slot,
    c.slot,
    { id: 'A2', arm: 'A', draftId: 'sample', captureDirectory: failed },
    { id: 'A3', arm: 'A', draftId: 'sample', captureDirectory: accepted },
  ]);
  const { directory, report } = await convert(planPath, outputId('dual-copy'));
  assert.deepEqual(
    report.attempts.map((row) => row.status),
    [
      'invalid',
      'final-disagreement',
      'final-disagreement',
      'locked',
      'completed',
    ],
  );
  for (const attempt of report.attempts.slice(0, 3)) {
    assert.equal(attempt.firstFinal?.observations.status, 'invalid');
    assert.deepEqual(
      await readFile(join(directory, attempt.firstFinal!.capture.path)),
      Buffer.from(bytes),
    );
  }
  const wrongA = join(invalid, 'capture.json');
  const originalA = await readFile(wrongA);
  await writeFile(
    wrongA,
    JSON.stringify({ ...JSON.parse(originalA.toString()), status: 'accepted' }),
  );
  await assert.rejects(
    convert(planPath, outputId('bad-a')),
    /DUAL_COPY_RECORD_INVALID/,
  );
  await writeFile(wrongA, originalA);
  for (const item of [b, c]) {
    const wrongTurn = join(item.operatorSession, 'capture-01.json');
    const original = await readFile(wrongTurn);
    const changed = JSON.parse(original.toString());
    delete changed.invalidOuterBlock;
    await writeFile(wrongTurn, JSON.stringify(changed));
    await assert.rejects(
      convert(planPath, outputId('bad-' + item.slot.id)),
      /DUAL_COPY_DISPOSITION_MISMATCH/,
    );
    await writeFile(wrongTurn, original);
  }
});

test('conversion verifies a recorded B/C copy failure against the feeder lock without a relay turn', async (t) => {
  const { folder, plan, open, outputId } = await setup();
  const approvalPath = join(folder, 'synthetic-copy-failure-approval.json');
  const approval = 'synthetic-copy-failure';
  await writeJson(approvalPath, {
    route: DUAL_COPY_ROUTE,
    approved: true,
    record: approval,
  });
  t.onTestFinished(() => unlink(approvalPath));
  const wholePath = join(folder, 'whole.reply');
  await writeFile(
    wholePath,
    '\x60\x60\x60json\n{"kind":"final-review"}\n\x60\x60\x60',
  );
  const item = await open(t, 'B1', 'B');
  const directory = join(folder, 'failure');
  await captureDualCopy({ approvalPath, wholePath, outDir: directory });
  await writeJson(join(item.operatorSession, 'capture-route.json'), {
    route: DUAL_COPY_ROUTE,
    approval,
  });
  const checked = await stageDualCopyCapture(
    directory,
    join(item.operatorSession, 'capture-01-dual'),
    { record: approval },
  );
  assert.ok(checked.selected);
  assert.deepEqual(
    await prepareCapture(
      checked.selected.path,
      item.operatorSession,
      1,
      1,
      checked,
    ),
    { ok: false, captureNumber: 1, code: 'DUAL_COPY_FAILURE' },
  );
  const lock = join(item.operatorSession, 'attempt-lock.json');
  const record = {
    reason: 'capture-failure',
    capture: 1,
    turn: 1,
    code: 'DUAL_COPY_FAILURE',
    nothingSent: true,
  };
  await writeJson(lock, record);
  await item.relay.close('operator-stop');
  const planPath = await plan([
    { ...item.slot, observedLockedCaptureFinal: true },
  ]);
  const { report } = await convert(planPath, outputId('dual-copy-failure'));
  assert.equal(report.attempts[0]!.status, 'locked');
  assert.equal(report.attempts[0]!.raw[0]!.turn, null);
  assert.equal(report.attempts[0]!.firstFinal?.observations.status, 'invalid');
  await writeFile(lock, JSON.stringify({ ...record, nothingSent: false }));
  await assert.rejects(
    convert(planPath, outputId('dual-copy-failure-tampered')),
    /DUAL_COPY_DISPOSITION_MISMATCH/,
  );
});

test('Arm A uses the bundled virtual path and UTF-16 file offsets for conversion and target matching', async () => {
  const { folder, pins, plan, outputId } = await setup();
  const expected =
    "Report the path from the FILE header as file, never combined-draft.txt, and count offsets from the start of that file's content in UTF-16 code units.";
  const bundle = join(folder, 'bundle');
  await writeJson(join(folder, 'paragraph-inventory.json'), prepared);
  await writeFile(
    join(folder, 'source-snapshot.json'),
    await readFile(join(folder, 'snapshot.json')),
  );
  await writeArmAAttachments(folder, bundle);

  const combined = await readFile(join(bundle, 'combined-draft.txt'));
  let next = 0;
  function line() {
    const end = combined.indexOf(10, next);
    assert.ok(end >= next);
    const value = combined.subarray(next, end).toString('utf8');
    next = end + 1;
    return value;
  }
  assert.equal(line(), expected);
  assert.equal(line(), '');
  assert.equal(line(), 'CITATION-REVIEW-DRAFT 2');
  assert.equal(line(), 'ROOT "main.tex"');
  const prompt = await readFile(
    new URL(
      '../../evals/prompts/citation-review-retrieval-v1/raw-generic.md',
      import.meta.url,
    ),
    'utf8',
  );
  assert.ok(prompt.replace(/\s+/gu, ' ').includes(expected));

  const files = new Map<string, string>();
  while (next < combined.length) {
    const header = line();
    assert.match(header, /^FILE /u);
    const { path, bytes } = JSON.parse(header.slice(5)) as {
      path: string;
      bytes: number;
    };
    files.set(path, combined.subarray(next, next + bytes).toString('utf8'));
    next += bytes;
    assert.equal(combined[next++], 10);
  }
  const content = files.get(otherFile)!;
  const text = 'The synthetic run ends here.';
  const start = content.indexOf(text);
  assert.ok(start > 0 && Buffer.byteLength(content.slice(0, start)) > start);
  const end = start + text.length;
  const checks = [otherFile, 'combined-draft.txt'].map((file) => ({
    ...check,
    file,
    claim: { text, start, end },
    issueType: 'uncited-claim',
    disposition: 'problem',
    support: 'not-assessed',
  }));

  for (const [index, item] of checks.entries()) {
    await writeFile(
      join(folder, 'response-' + index + '.reply'),
      fenced({ ...review, checks: [item] }),
    );
  }
  const { report } = await convert(
    await plan(
      checks.map((_, index) => ({
        id: 'arm-a-' + index,
        draftId: 'sample',
        arm: 'A',
        reply: 'response-' + index + '.reply',
      })),
    ),
    outputId('bundle-offsets'),
  );
  const row = report.attempts[0]!.firstFinal!.observations.checks[0];
  assert.ok(row?.status === 'located');
  assert.deepEqual(row.suppliedOffsets, { start, end, status: 'agreed' });
  assert.deepEqual(
    [row.location.file, row.location.start, row.location.end],
    [otherFile, start, end],
  );
  const invalid = report.attempts[1]!.firstFinal!.observations.checks[0];
  assert.ok(invalid?.status === 'unlocated');
  assert.equal(invalid.reason, 'UNKNOWN_FILE');
  const scores = score(report, {
    kind: 'citation-review-proposed-target-plan@1',
    labelBasis: 'citation-review-cases@1',
    families: [
      {
        id: 'sample',
        draftId: 'sample',
        revision: pins.revision,
        draftSha256: pins.draft.sha256,
        sourceSnapshotSha256: pins.snapshot.sha256,
        split: 'development',
        slots: [
          {
            id: 'synthetic-gap',
            status: 'applicable',
            label: {
              kind: 'unmarked-removal',
              file: otherFile,
              start,
              end,
              claimText: text,
              expectedSource: { kind: 'doi', doi: '10.1234/synthetic' },
              removedCitation: { key: 'one', text: '\\cite{one}' },
              acceptableAlternatives: [],
              annotator: 'synthetic',
              adjudication: 'single',
              disagreementNotes: [],
            },
          },
        ],
      },
    ],
  });
  assert.deepEqual(
    scores.families[0]!.attempts.map(
      (attempt) => attempt.views[0]!.metrics.gapDetections,
    ),
    [1, 0],
  );
});
