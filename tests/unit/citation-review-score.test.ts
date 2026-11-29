import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  caseLabelsSchema,
  caseSchema,
  labelSchema,
} from '../../evals/benchmarks/citation-review/schema.js';
import {
  aggregateCitationReview,
  KIND_MAPPING,
  SCORE_VERSION,
  scoreCitationReview,
  SPAN_CONTAINMENT_MIN_OVERLAP,
  SPAN_OVERLAP_THRESHOLD,
  spanOverlap,
} from '../../evals/benchmarks/citation-review/score.js';
import type {
  CaseRun,
  RunRecord,
  VerificationRecord,
} from '../../evals/benchmarks/citation-review/score.js';
import type { SourceEvidence } from '../../src/references/audit/evidence.js';
import type { ParagraphFinding } from '../../src/references/audit/scan.js';
import { ReviewSessions } from '../../src/review-ui/service.js';

const base = 'evals/benchmarks/citation-review/synthetic/';
const text = (path: string) =>
  readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const reviewCase = caseSchema.parse(
  JSON.parse(text(base + 'inputs/case.json')),
);
const gold = caseLabelsSchema.parse(
  JSON.parse(text(base + 'gold/labels.json')),
);
const removal = gold.labels.find((label) => label.kind === 'unmarked-removal')!;
const control = gold.labels.find((label) => label.kind === 'own-result')!;
const { file } = removal;
const alternative = { kind: 'doi', doi: '10.0000/alternative.1999' } as const;

const finding = (
  claim: string,
  kind: ParagraphFinding['kind'] = 'uncited-claim',
): ParagraphFinding => ({
  claim,
  kind,
  reason: 'Scripted fixture assessment',
  ambiguous: false,
});

async function report(
  findings: readonly ParagraphFinding[],
  options: { partial?: boolean; sources?: boolean; draftText?: string } = {},
) {
  const sessions = new ReviewSessions({
    template: {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: ['authors', 'year', 'venue'],
    },
    evidence: {
      async prepare(_draft, gap) {
        const exact = removal.expectedSource;
        if (exact.kind !== 'doi') throw new Error('Expected a DOI fixture');
        const candidateSources = [
          { identity: 'unverified', doi: null },
          { identity: 'ambiguous', doi: null },
          { identity: 'verified', doi: exact.doi.toUpperCase() },
          { identity: 'verified', doi: alternative.doi },
          { identity: 'verified', doi: '10.0000/unrelated.1999' },
        ] as const;
        const candidates = candidateSources.map(
          ({ identity, doi }, index): SourceEvidence => ({
            id: String(index + 1).padEnd(64, '0'),
            claimId: gap.id,
            revision: gap.revision,
            identity,
            scope: doi ? 'abstract-only' : 'none',
            support: doi ? 'supported' : 'not-assessed',
            relevance: 'candidate',
            original: { reference: { title: 'Synthetic source' } },
            ...(doi
              ? {
                  record: {
                    title: 'Synthetic source ' + index,
                    authors: ['Example, Ana'],
                    year: 1999,
                    venue: 'Fixture Journal',
                    type: 'journal-article',
                    arxivId: null,
                    doi,
                    source: 'fixture',
                    sourceUrl: 'https://example.invalid/source',
                    retrievedAt: '2026-11-28T00:00:00Z',
                  },
                  passage: {
                    text: gap.claim,
                    start: 0,
                    end: gap.claim.length,
                    locator: 'abstract',
                  },
                }
              : {}),
            chain: [],
            limitations: [],
          }),
        );
        return { status: 'complete', candidates, limitations: [] };
      },
      assess() {
        throw new Error('Fixture evidence already assessed');
      },
    },
  });
  try {
    const opened = sessions.open({
      root: reviewCase.draft.path,
      sources: Object.fromEntries(
        [reviewCase.draft, ...reviewCase.companionFiles].map(({ path }) => [
          path,
          path === reviewCase.draft.path
            ? (options.draftText ?? text(path))
            : text(path),
        ]),
      ),
    });
    const ref = { sessionId: opened.sessionId, revision: opened.revision };
    const batch = sessions.nextBatch({
      ...ref,
      ...(options.partial ? { maxParagraphs: 1 } : {}),
    });
    if (!batch) throw new Error('Synthetic paragraph batch unavailable');
    const assessed = sessions.recordAssessment({
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'scripted-fixture', model: 'scripted-fixture' },
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: findings.filter(({ claim }) =>
            paragraph.text.includes(claim),
          ),
        })),
      },
    });
    if (options.sources) {
      const claimId = assessed.findings[0]!.gap.id;
      const prepared = await sessions.inspectEvidence(
        { ...ref, claimId, input: {} },
        new AbortController().signal,
      );
      for (const evidence of prepared.candidates.filter(
        ({ identity }) => identity === 'verified',
      )) {
        const preview = sessions.previewCitation({
          ...ref,
          claimId,
          evidenceId: evidence.id,
          templateId: 'fixture',
        });
        expect(preview.status).toBe('proposed');
      }
    }
    return sessions.report(ref);
  } finally {
    sessions.close();
  }
}

function entry(
  finalReport: RunRecord['report'],
  run: Partial<RunRecord> = {},
): CaseRun {
  return {
    reviewCase,
    labels: gold,
    run: {
      condition: 'rai',
      reason: 'finished',
      report: finalReport,
      usage: { inputTokens: 20, outputTokens: 5 },
      usd: null,
      elapsedMs: 100,
      toolCalls: 3,
      toolErrors: 0,
      ...run,
    },
  };
}

const counts = (numerator: number, denominator: number) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
});

const keyedKinds = [
  'wrong-citation',
  'unsupported-claim',
  'inflated-claim',
  'valid-synthesis',
  'correctly-supported',
] as const;
function keyed(kind: (typeof keyedKinds)[number], key: string) {
  return labelSchema.parse({ ...control, kind, citedKeys: [key] });
}

function verify(
  citedKey: string,
  support: VerificationRecord['support'],
  citationVerdict?: VerificationRecord['citationVerdict'],
): VerificationRecord {
  return {
    file: control.file,
    start: control.start,
    end: control.end,
    claim: control.claimText,
    citedKey,
    support,
    identity: 'verified',
    scope: 'abstract-only',
    ...(citationVerdict ? { citationVerdict } : {}),
  };
}

describe('citation-review scorer', () => {
  it('uses half-open character overlap, including threshold and containment edges', () => {
    expect(SPAN_OVERLAP_THRESHOLD).toBe(0.5);
    expect(SPAN_CONTAINMENT_MIN_OVERLAP).toBe(0.25);
    const first = { file, start: 0, end: 6 };
    expect(spanOverlap(first, { file, start: 2, end: 8 })).toBe(0.5);
    expect(spanOverlap(first, { file, start: 2, end: 9 })).toBeNull();
    expect(spanOverlap(first, { file, start: 1, end: 2 })).toBeNull();
    const contained = { file, start: 2, end: 4 };
    const containing = { file, start: 0, end: 8 };
    expect(spanOverlap(contained, containing)).toBe(0.25);
    expect(spanOverlap(containing, contained, 0.7)).toBe(0.25);
    expect(spanOverlap(first, { file, start: 1, end: 2 }, 0.1)).toBeNull();
    expect(spanOverlap(first, { file, start: 6, end: 8 })).toBeNull();
    expect(spanOverlap(first, { file, start: 1, end: 1 })).toBeNull();
    expect(
      spanOverlap(first, { file: 'other.tex', start: 0, end: 6 }),
    ).toBeNull();
  });

  it('does not match a paragraph-wide finding to a sentence label below the containment floor', async () => {
    const paragraph =
      removal.claimText +
      ' The remaining paragraphs report separate measurements from the experiment.'.repeat(
        4,
      );
    const draftText = text(reviewCase.draft.path).replace(
      removal.claimText,
      paragraph,
    );
    const finalReport = await report([finding(paragraph)], { draftText });
    expect(finalReport.findings.map(({ gap }) => gap.claim)).toEqual([
      paragraph,
    ]);
    const input = {
      ...entry(finalReport),
      labels: { ...gold, labels: [removal] },
    };
    const scored = scoreCitationReview(input);
    expect(scored.gap.recall.endToEnd.detected).toEqual(counts(0, 1));
    expect(scored.gap.precision.detected).toEqual(counts(0, 1));
  });

  it('reports overlap sensitivity at 0.3, 0.5 and 0.7 on the same fixture', async () => {
    const tail = ' The measurements were repeated with a different strip.';
    const draftText = text(reviewCase.draft.path)
      .replace(removal.claimText, removal.claimText + tail)
      .replace(control.claimText, control.claimText + tail);
    const finalReport = await report(
      [
        finding(removal.claimText.slice(12) + tail.slice(0, 24)),
        finding(control.claimText.slice(20) + tail.slice(0, 40)),
      ],
      { draftText },
    );
    expect(finalReport.findings).toHaveLength(2);
    const start = draftText.indexOf(control.claimText);
    const secondGap = labelSchema.parse({
      ...control,
      kind: 'natural-gap',
      start,
      end: start + control.claimText.length,
    });
    const input = {
      ...entry(finalReport),
      labels: { ...gold, labels: [removal, secondGap] },
    };
    for (const [overlapThreshold, matches] of [
      [0.3, 2],
      [0.5, 1],
      [0.7, 0],
    ] as const) {
      const scored = scoreCitationReview(input, { overlapThreshold });
      const aggregate = aggregateCitationReview([input], {
        overlapThreshold,
        resamples: 8,
      });
      expect(scored.overlapThreshold).toBe(overlapThreshold);
      expect(aggregate.overlapThreshold).toBe(overlapThreshold);
      expect(scored.gap.recall.endToEnd.kindCorrect).toEqual(
        counts(matches, 2),
      );
      expect(aggregate.conditions.rai.gap.recall).toEqual(scored.gap.recall);
      expect(aggregate.conditions.rai.bootstrap.recall.estimate).toBe(
        matches / 2,
      );
    }
  });

  it('expresses gap, verification and control rules explicitly', () => {
    expect(KIND_MAPPING).toEqual({
      'natural-gap': {
        track: 'gap',
        findings: ['uncited-claim', 'possible-omission'],
      },
      'unmarked-removal': {
        track: 'gap',
        findings: ['uncited-claim', 'possible-omission'],
      },
      'attribution-error': {
        track: 'gap',
        findings: ['missing-credit', 'original-attribution'],
      },
      'secondary-credit': {
        track: 'gap',
        findings: ['missing-credit', 'original-attribution'],
      },
      'wrong-citation': { track: 'support', correct: 'wrong-work' },
      'unsupported-claim': { track: 'support', correct: 'unsupported' },
      'inflated-claim': { track: 'support', correct: 'partially-supported' },
      'own-result': { track: 'control', verify: false },
      'common-knowledge': { track: 'control', verify: false },
      'nearby-attribution': { track: 'control', verify: false },
      'valid-synthesis': { track: 'control', verify: true },
      'correctly-supported': { track: 'control', verify: true },
    });
    expect(labelSchema.safeParse({ ...control, citedKeys: [] }).success).toBe(
      true,
    );
    for (const kind of keyedKinds) {
      expect(labelSchema.safeParse({ ...control, kind }).success).toBe(false);
      expect(
        labelSchema.safeParse({ ...control, kind, citedKeys: [] }).success,
      ).toBe(false);
      expect(
        labelSchema.safeParse({ ...control, kind, citedKeys: ['the-key'] })
          .success,
      ).toBe(true);
      expect(
        caseSchema.safeParse({ ...reviewCase, citedKeys: ['the-key'] }).success,
      ).toBe(false);
    }
  });

  it('greedily assigns the higher-overlap finding and distinguishes detection from a correct kind', async () => {
    const close = finding(removal.claimText.slice(0, -1));
    const exact = finding(removal.claimText, 'partial-claim');
    const finalReport = await report([
      close,
      exact,
      finding(control.claimText, 'missing-credit'),
    ]);
    expect(finalReport.findings).toHaveLength(3);
    const scored = scoreCitationReview(entry(finalReport));
    expect(scored.schemaVersion).toBe(SCORE_VERSION);
    expect(scored.paragraphCoverage).toEqual(counts(2, 2));
    expect(scored.gap.recallByLabelType['unmarked-removal']?.endToEnd).toEqual({
      detected: counts(1, 1),
      kindCorrect: counts(0, 1),
    });
    expect(scored.gap.precision).toEqual({
      detected: counts(1, 3),
      kindCorrect: counts(0, 3),
    });
    expect(scored.gap.precisionByFindingKind).toEqual({
      uncitedClaimOrPossibleOmission: {
        detected: counts(0, 1),
        kindCorrect: counts(0, 1),
      },
      missingCreditOrOriginalAttribution: {
        detected: counts(0, 1),
        kindCorrect: counts(0, 1),
      },
      partialClaim: { detected: counts(1, 1), kindCorrect: counts(0, 1) },
    });
    expect(scored.gap.falseAlarms).toEqual(counts(1, 1));
    expect(scored.gap.verificationFalseAlarms).toEqual(counts(0, 0));

    const shorter = removal.claimText.slice(0, 18);
    const credit = labelSchema.parse({
      ...control,
      kind: 'attribution-error',
      file,
      start: removal.start,
      end: removal.start + shorter.length,
      claimText: shorter,
    });
    const oneFinding = entry(await report([finding(removal.claimText)]));
    oneFinding.labels = { ...gold, labels: [credit, ...gold.labels] };
    expect(
      scoreCitationReview(oneFinding).gap.recall.endToEnd.detected,
    ).toEqual(counts(1, 2));
  });

  it('scores verification by span and cited key, with separately counted abstentions and support-only wrong citations', async () => {
    const run = entry(await report([]), {
      verification: [
        verify('swapped', 'supported', 'wrong-work'),
        verify('wrong-support-only', 'unsupported'),
        verify('no-support', 'unsupported'),
        verify('inflated', 'partially-supported'),
        verify('cross-inflated', 'unsupported'),
        verify('cross-unsupported', 'partially-supported'),
        verify('unavailable', 'not-enough-evidence'),
        verify('unassessed', 'not-assessed'),
        verify('irrelevant-key', 'unsupported'),
        verify('unlabelled-partial', 'partially-supported'),
        verify('unlabelled-wrong-work', 'supported', 'wrong-work'),
        verify('unlabelled-benign', 'not-enough-evidence'),
        verify('good', 'partially-supported'),
        verify('synthesis', 'unsupported'),
        { ...verify('unchecked', 'unsupported'), file: 'different.tex' },
      ],
    });
    run.labels = {
      ...gold,
      labels: [
        keyed('wrong-citation', 'swapped'),
        keyed('wrong-citation', 'wrong-support-only'),
        keyed('unsupported-claim', 'no-support'),
        keyed('inflated-claim', 'inflated'),
        keyed('inflated-claim', 'cross-inflated'),
        keyed('unsupported-claim', 'cross-unsupported'),
        keyed('unsupported-claim', 'unavailable'),
        keyed('inflated-claim', 'unassessed'),
        keyed('unsupported-claim', 'unchecked'),
        keyed('correctly-supported', 'good'),
        keyed('valid-synthesis', 'synthesis'),
      ],
    };
    const scored = scoreCitationReview(run);
    expect(scored.claimCitationVerification).toEqual({
      detected: { endToEnd: counts(5, 9), observed: counts(5, 9) },
      kindCorrectAgreement: { endToEnd: counts(3, 9), observed: counts(3, 9) },
      unlabelledFlags: counts(4, 15),
      wrongCitationSupportOnly: counts(1, 2),
      notEnoughEvidence: counts(1, 9),
      notAssessed: counts(1, 9),
      unchecked: counts(1, 9),
    });
    expect(scored.gap.findingFalseAlarms).toEqual(counts(0, 2));
    expect(scored.gap.verificationFalseAlarms).toEqual(counts(2, 2));
    expect(scored.gap.falseAlarms).toEqual(counts(2, 2));
    expect(scored.gap.recall.endToEnd.detected).toEqual(counts(0, 0));
  });

  it('keeps unfinished, partial and tool-error runs in the denominators and cost totals', async () => {
    const full = await report([finding(removal.claimText)]);
    const partial = await report([finding(removal.claimText)], {
      partial: true,
    });
    const partialRun = entry(partial, {
      usd: 0,
      verification: [verify('no-support', 'unsupported')],
    });
    partialRun.labels = {
      ...gold,
      labels: [...gold.labels, keyed('unsupported-claim', 'no-support')],
    };
    const partialScore = scoreCitationReview(partialRun);
    expect(partialScore.claimCitationVerification.detected).toEqual({
      endToEnd: counts(0, 1),
      observed: counts(1, 1),
    });
    expect(partialScore.claimCitationVerification.kindCorrectAgreement).toEqual(
      { endToEnd: counts(0, 1), observed: counts(1, 1) },
    );
    const failed = [
      entry(full, { reason: 'model-limit' }),
      partialRun,
      entry(full, { toolErrors: 1, usd: 0.25 }),
    ];
    for (const item of failed) {
      const metrics = scoreCitationReview(item);
      expect(metrics.gap.recall).toEqual({
        endToEnd: { detected: counts(0, 1), kindCorrect: counts(0, 1) },
        observed: { detected: counts(1, 1), kindCorrect: counts(1, 1) },
      });
      expect(metrics.gap.precision.kindCorrect).toEqual(counts(1, 1));
    }
    expect(scoreCitationReview(failed[0]!).usage.usd).toEqual({
      knownTotal: null,
      knownRuns: 0,
      unknownRuns: 1,
    });
    const total = aggregateCitationReview([...failed, entry(full)], {
      resamples: 16,
    }).conditions.rai;
    expect(total.gap.recall.endToEnd.kindCorrect).toEqual(counts(1, 4));
    expect(total.gap.recall.observed.kindCorrect).toEqual(counts(4, 4));
    expect(total.bootstrap.recall.estimate).toBe(0.25);
    expect(total.bootstrap.observedRecall.estimate).toBe(1);
    expect(total.paragraphCoverage).toEqual(counts(7, 8));
    expect(total.failures.failedRuns).toEqual(counts(3, 4));
    expect(total.failures.nonFinished).toEqual(counts(1, 4));
    expect(total.failures.partialCoverage).toEqual(counts(1, 4));
    expect(total.failures.runsWithToolErrors).toEqual(counts(1, 4));
    expect(total.usage).toEqual({
      usd: { knownTotal: 0.25, knownRuns: 2, unknownRuns: 2 },
      toolCalls: 12,
      toolErrors: 1,
      inputTokens: 80,
      outputTokens: 20,
      elapsedMs: 400,
    });
  });

  it('counts evidence once per matched finding and also keeps each evidence record and preview', async () => {
    const noEvidence = scoreCitationReview(
      entry(await report([finding(removal.claimText)])),
    );
    expect(noEvidence.sourceIdentity.byMatchedFinding.noEvidence).toEqual(
      counts(1, 1),
    );
    expect(noEvidence.sourceIdentity.byEvidenceRecord.verified).toEqual(
      counts(0, 0),
    );

    const withEvidence = entry(
      await report([finding(removal.claimText)], { sources: true }),
    );
    withEvidence.labels = {
      ...gold,
      labels: [{ ...removal, acceptableAlternatives: [alternative] }, control],
    };
    const scored = scoreCitationReview(withEvidence);
    expect(scored.sourceIdentity.byMatchedFinding).toEqual({
      verified: counts(1, 1),
      ambiguous: counts(0, 1),
      unverified: counts(0, 1),
      noEvidence: counts(0, 1),
    });
    expect(scored.sourceIdentity.byEvidenceRecord).toEqual({
      verified: counts(3, 5),
      ambiguous: counts(1, 5),
      unverified: counts(1, 5),
    });
    expect(scored.supportedSuggestions).toEqual({
      precision: counts(2, 3),
      exactRecovery: counts(1, 3),
      acceptableAlternative: counts(1, 3),
    });
  });

  it('excludes disputed labels and their sole predictions by default, with opt-in', async () => {
    const item = entry(
      await report([finding(removal.claimText), finding(control.claimText)]),
    );
    item.labels = {
      ...gold,
      labels: [
        {
          ...removal,
          adjudication: 'disputed',
          disagreementNotes: ['Synthetic disagreement'],
        },
        control,
      ],
    };
    const primary = scoreCitationReview(item);
    expect(primary.disputedLabels).toBe(1);
    expect(primary.gap.recall.endToEnd.detected).toEqual(counts(0, 0));
    expect(primary.gap.precision.kindCorrect).toEqual(counts(0, 1));
    const sensitivity = scoreCitationReview(item, { includeDisputed: true });
    expect(sensitivity.disputedLabels).toBe(1);
    expect(sensitivity.gap.recall.endToEnd.kindCorrect).toEqual(counts(1, 1));
    expect(sensitivity.gap.precision.kindCorrect).toEqual(counts(1, 2));
  });

  it('resamples entire paper families deterministically and pairs only shared families', async () => {
    const success = await report([finding(removal.claimText)]);
    const miss = await report([finding(control.claimText)]);
    function row(
      caseId: string,
      family: string,
      condition: RunRecord['condition'],
      finalReport: RunRecord['report'],
    ) {
      const item = entry(finalReport, { condition });
      return {
        ...item,
        reviewCase: { ...item.reviewCase, caseId, paperFamilyId: family },
        labels: { ...item.labels, caseId },
      };
    }
    const rows = [
      ...['a1', 'a2', 'a3'].map((id) =>
        row(id, 'large-family', 'rai', success),
      ),
      row('b1', 'small-family', 'rai', miss),
      row('a1', 'large-family', 'generic', miss),
      row('b1', 'small-family', 'generic', miss),
      row('c1', 'unpaired', 'generic', success),
    ];
    const options = { seed: 2026, resamples: 256 };
    const scored = aggregateCitationReview(rows, options);
    expect(scored).toEqual(aggregateCitationReview(rows, options));
    expect(scored.conditions.rai.bootstrap).toMatchObject({
      paperFamilies: 2,
      sampleNote: 'small sample',
      recall: { estimate: 0.75, lower: 0, upper: 1, validResamples: 256 },
      precision: { estimate: 0.75, lower: 0, upper: 1 },
      falseAlarmRate: { estimate: 0.25, lower: 0, upper: 1 },
    });
    expect(scored.conditions.generic.bootstrap.paperFamilies).toBe(3);
    expect(scored.pairedRaiMinusGeneric).toMatchObject({
      paperFamilies: 2,
      sampleNote: 'small sample',
      recall: { estimate: 0.75, lower: 0, upper: 1 },
      observedRecall: { estimate: 0.75, lower: 0, upper: 1 },
      precision: { estimate: 0.75, lower: 0, upper: 1 },
      falseAlarmRate: { estimate: -0.75, lower: -1, upper: 0 },
    });
    const restricted = aggregateCitationReview(rows, {
      ...options,
      pairedPaperFamilies: new Set(['small-family']),
    });
    expect(restricted.conditions).toEqual(scored.conditions);
    expect(restricted.pairedRaiMinusGeneric.paperFamilies).toBe(1);
    expect(restricted.pairedRaiMinusGeneric.recall.estimate).toBe(0);
    const unpaired = aggregateCitationReview(rows, {
      ...options,
      pairedPaperFamilies: new Set(),
    });
    expect(unpaired.conditions).toEqual(scored.conditions);
    expect(unpaired.pairedRaiMinusGeneric.paperFamilies).toBe(0);
    expect(unpaired.pairedRaiMinusGeneric.recall.estimate).toBeNull();
  });
});
