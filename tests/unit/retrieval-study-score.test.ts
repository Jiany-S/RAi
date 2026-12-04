import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'vitest';
import {
  score,
  type ObservationReport,
} from '../../evals/retrieval-study/score.js';
import { prepareInputs } from '../../evals/retrieval-study/observations.js';
import { tables } from '../../evals/retrieval-study/tables.js';
import { makeExample } from '../../evals/retrieval-study/make-example.js';

const fixture = await makeExample('test-worked-' + randomUUID().slice(0, 8));
const read = async (path: string) => JSON.parse(await readFile(path, 'utf8'));
const observations = (await read(fixture.observations)) as ObservationReport;
const plan = await read(fixture.targetPlan);
const report = score(observations, plan);

test('worked example uses the six target kinds and excludes one inapplicable slot', () => {
  const family = report.families[0]!;
  assert.deepEqual(family.planned, {
    gap: 1,
    support: 2,
    control: 3,
    verificationControls: 2,
    inapplicable: 1,
    paragraphs: 8,
    citedClaims: 5,
  });
  const attempt = family.attempts[0]!;
  const view = attempt.views[0]!;
  assert.equal(attempt.selectedView, 'first-final');
  assert.deepEqual(view.coverage, { paragraphs: 3, citedClaims: 2 });
  assert.deepEqual(view.metrics, {
    gapDetections: 1,
    gapCorrect: 1,
    supportDetections: 1,
    supportCorrect: 1,
    supportOutcomes: {
      correct: 1,
      detected: 0,
      'support-only': 0,
      'not-enough-evidence': 0,
      'not-assessed': 0,
      disagreed: 0,
      unchecked: 1,
    },
    quoteGroundedSupportDetections: 0,
    gapOnlySupportFlags: 0,
    falseAlarms: 1,
    findingFalseAlarms: 1,
    verificationFalseAlarms: 0,
    adverseSignalControls: 0,
    identityFalseAlarms: 0,
    quoteGroundedSuggestions: 1,
    pageLevelQuoteGroundedSuggestions: 0,
    sectionConfirmedQuoteGroundedSuggestions: 1,
    exactQuoteMatches: 1,
    reportedQuotes: 2,
    unresolved: 1,
    unchecked: 1,
    supportScopePending: 1,
    controlScopePending: 0,
    invalidChecks: 0,
    unlocatedChecks: 0,
    unmatchedLocatedProblemChecks: 1,
  });
  assert.deepEqual(
    view.targets
      .filter((target) => target.scopePending)
      .map((target) => target.id),
    ['material-scope-error'],
  );
  assert.deepEqual(
    view.targets
      .filter((target) => target.scopePending)
      .map((target) => target.unboundCitationChecks[0]?.basis),
    ['unresolved-claim-pair'],
  );
  assert.equal(
    view.targets.find((target) => target.id === 'deep-passage-control')
      ?.falseAlarm,
    false,
  );
  assert.equal(
    view.targets.find((target) => target.id === 'deep-passage-control')
      ?.unresolved,
    true,
  );
});

test('disagreeing first and accepted views keep the invalid first as primary', () => {
  const attempt = report.families[0]!.attempts.find(
    (row) => row.id === 'development-B',
  )!;
  assert.equal(attempt.selectedView, 'first-final');
  assert.deepEqual(
    attempt.views.map((view) => [
      view.view,
      view.eligibility,
      view.metrics.gapDetections,
    ]),
    [
      ['first-final', 'invalid', 0],
      ['relay-accepted', 'valid', 1],
    ],
  );
  assert.deepEqual(attempt.views[0]!.planned, attempt.views[1]!.planned);
  assert.equal(attempt.views[1]!.coverage.paragraphs, 3);
});

test('relay acceptance cannot make a schema-invalid or integrity-failed review eligible', () => {
  const attempts = report.families[0]!.attempts;
  for (const [id, eligibility] of [
    ['development-C', 'invalid'],
    ['development-integrity', 'unscoreable'],
  ]) {
    const row = attempts.find((item) => item.id === id)!;
    assert.equal(row.terminal.relayFinalReceived, true);
    assert.equal(
      row.selectedView,
      eligibility === 'invalid' ? 'first-final' : null,
    );
    assert.equal(row.views[0]!.eligibility, eligibility);
    assert.deepEqual(row.views[0]!.coverage, { paragraphs: 0, citedClaims: 0 });
    assert.equal(row.views[0]!.metrics.unchecked, 6);
    assert.equal(row.views[0]!.metrics.gapDetections, 0);
    assert.deepEqual(row.views[0]!.planned, report.families[0]!.planned);
  }
});

test('the missing attempt remains in its separate family with every planned denominator', () => {
  const family = report.families[1]!;
  const row = family.attempts[0]!;
  assert.equal(report.plannedAttempts, 5);
  assert.equal(row.status, 'missing');
  assert.equal(row.terminal.reason, 'synthetic missing export');
  assert.deepEqual(row.views[0]!.planned, {
    gap: 1,
    support: 2,
    control: 3,
    verificationControls: 2,
    inapplicable: 1,
    paragraphs: 8,
    citedClaims: 5,
  });
  assert.equal(row.views[0]!.metrics.unchecked, 6);
  assert.deepEqual(row.views[0]!.coverage, { paragraphs: 0, citedClaims: 0 });
  const markdown = tables(report);
  assert.equal((markdown.match(/^\| Attempt \|/gm) ?? []).length, 2);
  assert.match(markdown, /\*\*Proposed rules\.\*\*/);
  assert.match(markdown, /## synthetic-development \(development\)/);
  assert.match(markdown, /## synthetic-validation \(validation\)/);
  assert.match(markdown, /relay-accepted \(diagnostic\)/);
  assert.match(markdown, /\| validation-A \|/);
});

test('alternative source version and exact grounded quote are required for supported suggestion', () => {
  const other = structuredClone(plan);
  other.families[0].slots[0].label.acceptableAlternatives[0].version = 3;
  const view = score(observations, other).families[0]!.attempts[0]!.views[0]!;
  assert.equal(view.metrics.gapDetections, 1);
  assert.equal(view.metrics.exactQuoteMatches, 1);
  assert.equal(view.metrics.quoteGroundedSuggestions, 0);
});

test('unsupported does not count as a correct inflated-claim verdict', () => {
  const other = structuredClone(plan);
  other.families[0].slots[2].label.kind = 'inflated-claim';
  const base = score(observations, other).families[0]!.attempts[0]!.views[0]!;
  assert.equal(base.metrics.supportScopePending, 1);
  const modified = structuredClone(observations);
  const observation = modified.attempts[0]!.firstFinal!.observations;
  assert.ok(observation.status === 'valid');
  const check = observation.checks[2]!;
  assert.ok(check.status === 'located');
  check.citationBinding.pairIds = ['scope-x'];
  check.citationBinding.status = 'bound';
  const detected = score(modified, other).families[0]!.attempts[0]!.views[0]!;
  assert.equal(detected.metrics.supportDetections, 2);
  assert.equal(detected.metrics.supportCorrect, 1);
  check.check.support = 'partially-supported';
  const correct = score(modified, other).families[0]!.attempts[0]!.views[0]!;
  assert.equal(correct.metrics.supportCorrect, 2);
});

const expanded = await makeExample('overlap-test-' + randomUUID().slice(0, 8));
const expandedObservations = (await read(
  expanded.observations,
)) as ObservationReport;
const expandedPlan = await read(expanded.targetPlan);
function expandedView() {
  return score(expandedObservations, expandedPlan).families[0]!.attempts[0]!
    .views[0]!;
}

test('revision regression 1 assigns the highest compatible overlap one to one', () => {
  const view = expandedView();
  const get = (id: string) => view.targets.find((row) => row.id === id)!;
  assert.equal(view.metrics.gapDetections, 2);
  assert.equal(get('citation-needed').detected, true);
  assert.equal(get('overlap-gap-long').detected, true);
  assert.equal(get('overlap-control-short').falseAlarm, false);
  const other = structuredClone(expandedPlan);
  other.families[0].slots[0].label.file = 'sections/other.tex';
  assert.equal(
    score(expandedObservations, other).families[0]!.attempts[0]!.views[0]!
      .metrics.gapDetections,
    1,
  );
});

test('revision regression 2 distinguishes detected and correct support outcomes and follows control track rules', () => {
  const alternate = structuredClone(observations);
  const obs = alternate.attempts[0]!.firstFinal!.observations;
  assert.ok(obs.status === 'valid');
  const wrong = obs.checks[1]!;
  const material = obs.checks[2]!;
  assert.ok(wrong.status === 'located' && material.status === 'located');
  wrong.citationVerdict = null;
  wrong.check.support = 'unsupported';
  material.check.support = 'partially-supported';
  material.citationBinding.pairIds = ['scope-x'];
  material.citationBinding.status = 'bound';
  const view = score(alternate, plan).families[0]!.attempts[0]!.views[0]!;
  const get = (id: string) => view.targets.find((row) => row.id === id)!;
  assert.equal(
    get('citation-source-mismatch').verificationOutcome,
    'support-only',
  );
  assert.equal(get('material-scope-error').verificationOutcome, 'detected');
  assert.equal(view.metrics.supportDetections, 1);
  assert.equal(view.metrics.supportCorrect, 0);
  assert.equal(
    view.metrics.falseAlarms,
    1,
    'the listed alarm counts; the unkeyed own-result check remains outside verification',
  );
});

test('revision regression 4 counts a gap-only flag on a support target separately', () => {
  const view = expandedView();
  const row = view.targets.find(
    (target) => target.id === 'gap-labeled-support',
  )!;
  assert.equal(row.gapOnlySupportFlag, true);
  assert.equal(view.metrics.gapOnlySupportFlags, 1);
  assert.equal(row.detected, false);
});

test('revision regression 5 exposes winning IoU and duplicate assignment in JSON', () => {
  const view = expandedView();
  const revised = JSON.parse(JSON.stringify(view));
  const get = (id: string) =>
    revised.targets.find((target: { id: string }) => target.id === id);
  const gap = expandedPlan.families[0].slots[0].label.claimText;
  const paragraph = 'An ordinary paragraph remains unassessed.';
  assert.deepEqual(get('citation-needed').match, {
    checkIndex: 0,
    overlap: (gap.length - 1) / gap.length,
    track: 'finding',
  });
  assert.deepEqual(get('overlap-gap-long').match, {
    checkIndex: 7,
    overlap: 'An ordinary paragraph'.length / paragraph.length,
    track: 'finding',
  });
  assert.equal(get('overlap-control-short').match, null);
  assert.ok(
    revised.unassignedProblemCheckIndexes.includes(6),
    'the lower-overlap duplicate stays unassigned',
  );
  assert.ok(!revised.unassignedProblemCheckIndexes.includes(0));
});

test('all tracked verification outcomes are observable with coherent dispositions', () => {
  const alternate = structuredClone(observations);
  const obs = alternate.attempts[0]!.firstFinal!.observations;
  assert.ok(obs.status === 'valid');
  const row = obs.checks[2]!;
  assert.ok(row.status === 'located');
  row.check.disposition = 'problem';
  row.citationBinding.pairIds = ['scope-x'];
  row.citationBinding.status = 'bound';
  for (const [support, expected] of [
    ['unsupported', 'correct'],
    ['partially-supported', 'detected'],
    ['not-enough-evidence', 'not-enough-evidence'],
    ['not-assessed', 'not-assessed'],
    ['supported', 'disagreed'],
  ] as const) {
    row.check.support = support;
    const inspected = score(
      alternate,
      plan,
    ).families[0]!.attempts[0]!.views[0]!.targets.find(
      (target) => target.id === 'material-scope-error',
    );
    assert.equal(inspected?.verificationOutcome, expected);
  }
  row.citationBinding.pairIds = [];
  row.citationBinding.status = 'unbound';
  assert.equal(
    score(alternate, plan).families[0]!.attempts[0]!.views[0]!.metrics
      .supportOutcomes.unchecked,
    1,
  );
});

test('control alarms follow track and support, including no alarm for wrong-work alone', () => {
  const alternate = structuredClone(observations);
  const obs = alternate.attempts[0]!.firstFinal!.observations;
  assert.ok(obs.status === 'valid');
  const own = obs.checks[3]!;
  const synthesis = obs.checks[4]!;
  assert.ok(own.status === 'located' && synthesis.status === 'located');
  own.gapKind = 'missing-credit';
  synthesis.verification = true;
  synthesis.listedOnly = false;
  synthesis.citationBinding.pairIds = ['synthesis-x'];
  synthesis.citationBinding.status = 'bound';
  synthesis.citationVerdict = 'wrong-work';
  const wrong = score(alternate, plan).families[0]!.attempts[0]!.views[0]!;
  assert.equal(wrong.metrics.falseAlarms, 1);
  assert.equal(wrong.metrics.findingFalseAlarms, 1);
  assert.equal(wrong.metrics.verificationFalseAlarms, 0);
  synthesis.check.support = 'partially-supported';
  const weak = score(alternate, plan).families[0]!.attempts[0]!.views[0]!;
  assert.equal(weak.metrics.falseAlarms, 2);
  assert.equal(weak.metrics.verificationFalseAlarms, 1);
});

test('converted whole-paragraph check earns one tracked verification alarm', () => {
  const view = expandedView();
  const alarm = view.targets.find(
    (target) => target.id === 'review-synthesis-control',
  )!;
  const label = expandedPlan.families[0].slots[4].label.claimText;
  assert.equal(view.metrics.falseAlarms, 1);
  assert.deepEqual(alarm.match, {
    checkIndex: 4,
    overlap: label.length / (label + ' \\cite{x}').length,
    track: 'verification',
  });
  assert.deepEqual(view.coverage, { paragraphs: 3, citedClaims: 3 });
});

test('alarm regression a retains a finding beside a higher-overlap supported verification', () => {
  const example = structuredClone(observations);
  const review = example.attempts[0]!.firstFinal!.observations;
  assert.ok(review.status === 'valid');
  const check = review.checks[4]!;
  assert.ok(check.status === 'located');
  const finding = structuredClone(check);
  Object.assign(finding, {
    index: 80,
    listedOnly: false,
    gapKind: 'uncited-claim',
  });
  finding.location.end--;
  finding.check.issueType = 'uncited-claim';
  check.listedOnly = false;
  check.verification = true;
  check.check.issueType = 'claim-support';
  check.check.disposition = 'no-issue';
  check.check.support = 'supported';
  check.citationBinding.pairIds = ['synthesis-x'];
  review.checks.push(finding);
  const view = score(example, plan).families[0]!.attempts[0]!.views[0]!;
  assert.equal(view.metrics.falseAlarms, 1);
  assert.equal(view.metrics.findingFalseAlarms, 1);
  assert.equal(view.metrics.verificationFalseAlarms, 0);
  const target = view.targets.find(
    (row) => row.id === 'review-synthesis-control',
  )!;
  assert.equal(target.findingMatch?.checkIndex, 80);
  assert.equal(target.verificationMatch?.checkIndex, 4);
});

test('alarm regression b counts other and metadata-version problems on controls', () => {
  for (const issueType of ['other', 'metadata-version'] as const) {
    const example = structuredClone(observations);
    const review = example.attempts[0]!.firstFinal!.observations;
    assert.ok(review.status === 'valid');
    const check = review.checks[4]!;
    assert.ok(check.status === 'located' && check.listedOnly);
    check.check.issueType = issueType;
    const view = score(example, plan).families[0]!.attempts[0]!.views[0]!;
    assert.equal(view.metrics.falseAlarms, 1, issueType);
    assert.equal(view.metrics.findingFalseAlarms, 1);
  }
});

test('mismatched family revisions and omitted families are rejected', () => {
  const other = structuredClone(plan);
  other.families[0].revision = 'a'.repeat(64);
  assert.throws(
    () => score(observations, other),
    /TARGET_FAMILY_BINDING_MISMATCH/,
  );
  assert.throws(
    () => score(observations, { ...plan, families: [plan.families[0]] }),
    /ATTEMPT_WITHOUT_TARGET_FAMILY/,
  );
});

function firstView(input = observations) {
  return score(input, plan).families[0]!.attempts[0]!.views[0]!;
}

async function observeChecks(
  checks: unknown[],
  withLocator = true,
  page?: number,
  section?: string,
) {
  const input = structuredClone(observations);
  const initial = input.attempts[0]!.firstFinal!.observations;
  assert.equal(initial.status, 'valid');
  // Read the synthetic source inputs next to the target plan.
  const folder = dirname(fixture.targetPlan);
  const [draft, snapshot, operator] = await Promise.all(
    ['draft.json', 'snapshot.json', 'operator-plan.json'].map((name) =>
      read(join(folder, name)),
    ),
  );
  if (!withLocator) delete snapshot.documents[0].section;
  if (page !== undefined) snapshot.documents[0].page = page;
  if (section !== undefined) snapshot.documents[0].section = section;
  input.attempts[0]!.firstFinal!.observations = prepareInputs(
    draft,
    snapshot,
    operator.drafts[0].revision,
    operator.drafts[0].citedPairs,
  ).observe({
    raw: {
      kind: 'final-review',
      coverage: initial.paragraphs.reported,
      checks,
      limitations: [],
    },
    error: null,
    finalIntent: true,
  });
  return input;
}

function originalChecks() {
  const obs = observations.attempts[0]!.firstFinal!.observations;
  assert.equal(obs.status, 'valid');
  return obs.checks.map((row) => {
    assert.equal(row.status, 'located');
    return structuredClone(row.check);
  });
}

test('Amir review 1 keeps literal quotes but excludes mismatched or unchecked provenance', async () => {
  for (const [patch, field, expected, hasLocator] of [
    [{ work: 'arxiv:2608.99999v2' }, 'work', 'mismatch', true],
    [{ work: 'arxiv:2608.12345v99' }, 'version', 'mismatch', true],
    [{ version: 99 }, 'version', 'mismatch', true],
    [{ locator: 'p. 4' }, 'locator', 'uncheckable', true],
    [{ scope: 'abstract-only' }, 'scope', 'mismatch', true],
    [{ locator: 'Nonexistent' }, 'locator', 'uncheckable', true],
    [{}, 'locator', 'uncheckable', false],
  ] as const) {
    const checks = originalChecks();
    const gap = checks[0]!;
    gap.sourceEvidence = [{ ...gap.sourceEvidence[0]!, ...patch }];
    const input = await observeChecks(checks, hasLocator);
    const view = firstView(input);
    assert.equal(view.metrics.exactQuoteMatches, 1);
    assert.equal(view.metrics.quoteGroundedSuggestions, 0);
    const obs = input.attempts[0]!.firstFinal!.observations;
    assert.equal(obs.status, 'valid');
    const row = obs.checks[0]!;
    assert.equal(row.status, 'located');
    const evidence = row.evidence[0]!;
    assert.equal(evidence.reported.work, gap.sourceEvidence[0]!.work);
    assert.equal(evidence.reported.scope, gap.sourceEvidence[0]!.scope);
    assert.equal(evidence.reported.locator, gap.sourceEvidence[0]!.locator);
    assert.equal(evidence.frozen.work, 'arxiv:2608.12345v2');
    assert.equal(evidence.frozen.version, 'v2');
    assert.equal(
      evidence.frozen.locator?.section,
      hasLocator ? 'Calibration' : null,
    );
    assert.equal(evidence.provenance[field], expected);
  }
});

test('checks canonical source windows against the frozen hash and quote span', async () => {
  const checks = originalChecks();
  const source = checks[0]!.sourceEvidence[0]!;
  const text = source.quote.text;
  const hash = createHash('sha256').update(text).digest('hex');
  const prefix = 'Source unit-calibration sha256 ' + hash + ' UTF16 ';
  for (const [range, expected] of [
    ['0:' + text.length, 1],
    ['1:' + text.length, 0],
  ]) {
    source.locator = prefix + range;
    const view = firstView(await observeChecks(checks, false));
    assert.equal(view.metrics.quoteGroundedSuggestions, expected);
    assert.equal(view.metrics.exactQuoteMatches, 1);
  }
});

test('Amir review 2 requires all reported cited keys for credit and coverage', async () => {
  const checks = originalChecks();
  checks[1]!.citedKeys = ['x', 'invented'];
  const input = await observeChecks(checks);
  const view = firstView(input);
  assert.equal(view.metrics.supportCorrect, 0);
  assert.equal(view.coverage.citedClaims, 1);
  const obs = input.attempts[0]!.firstFinal!.observations;
  assert.equal(obs.status, 'valid');
  const row = obs.checks[1]!;
  assert.equal(row.status, 'located');
  assert.equal(row.citationBinding.status, 'unmatched-keys');
  assert.deepEqual(row.citationBinding.pairIds, ['wrong-x']);
  assert.equal(
    view.targets[1]!.diagnosticMatch?.track,
    'citation-scope-pending',
  );
});

test('Amir review 3 contradicting dispositions remain diagnostic without changing control alarms', async () => {
  for (const support of ['unsupported', 'partially-supported'] as const) {
    const checks = originalChecks();
    Object.assign(checks[2]!, {
      citedKeys: ['x'],
      support,
      disposition: 'no-issue',
    });
    Object.assign(checks[4]!, {
      issueType: 'claim-support',
      citedKeys: ['x'],
      support,
      disposition: 'no-issue',
    });
    const view = firstView(await observeChecks(checks));
    assert.equal(view.metrics.supportCorrect, 1);
    assert.equal(view.metrics.supportDetections, 1);
    assert.equal(view.metrics.verificationFalseAlarms, 0);
    assert.equal(view.metrics.adverseSignalControls, 1);
    assert.deepEqual(view.contradictoryDispositionCheckIndexes, [2, 4]);
  }
});

test('Amir review 4 a later relay success cannot replace the first identifiable final', () => {
  const attempt = report.families[0]!.attempts.find(
    (row) => row.id === 'development-B',
  )!;
  assert.equal(attempt.selectedView, 'first-final');
  assert.equal(attempt.views[0]!.eligibility, 'invalid');
  assert.equal(attempt.views[1]!.view, 'relay-accepted');
  assert.match(tables(report), /relay-accepted \(diagnostic\)/);
});

test('a valid identifiable final remains primary with an earlier unclear reply', () => {
  const input = structuredClone(observations);
  const b = input.attempts.find(({ id }) => id === 'development-B')!;
  b.finalComparison.earlierUnclassified = [b.raw[0]!];
  b.firstFinal = b.relayAcceptedFinal;
  b.finalComparison.differs = false;
  const output = score(input, plan);
  const attempt = output.families[0]!.attempts.find(({ id }) => id === b.id)!;
  assert.equal(attempt.selectedView, 'first-final');
  assert.equal(attempt.views[0]!.eligibility, 'valid');
  assert.equal(attempt.views.length, 1);
  assert.deepEqual(
    attempt.finalComparison.earlierUnclassified.map(({ turn }) => turn),
    [1],
  );
  assert.match(tables(output), /Earlier unclear turns/);
});

test('Amir review 5 retains gap-only support diagnostics alongside pending citation binding', () => {
  const input = structuredClone(expandedObservations);
  const obs = input.attempts[0]!.firstFinal!.observations;
  assert.equal(obs.status, 'valid');
  const gap = obs.checks[8]!;
  assert.equal(gap.status, 'located');
  obs.checks.push({
    ...gap,
    index: 9,
    gapKind: null,
    verification: true,
    citationBinding: {
      ...gap.citationBinding,
      status: 'unmatched-keys',
      pairIds: [],
    },
  });
  const target = score(
    input,
    expandedPlan,
  ).families[0]!.attempts[0]!.views[0]!.targets.find(
    ({ id }) => id === 'gap-labeled-support',
  )!;
  assert.equal(target.scopePending, true);
  assert.equal(target.gapOnlySupportFlag, true);
  assert.equal(target.detected, false);
});

test('Amir review 6 identity false alarms are independent and require eligible keyed controls', async () => {
  const checks = originalChecks();
  const control = checks[4]!;
  Object.assign(control, {
    issueType: 'claim-support',
    citedKeys: ['x'],
    support: 'supported',
    disposition: 'no-issue',
  });
  checks.push({
    ...control,
    issueType: 'wrong-source',
    support: 'not-assessed',
    disposition: 'problem',
  });
  checks.push({ ...checks[3]!, issueType: 'wrong-source' });
  checks.push({
    ...checks[5]!,
    issueType: 'wrong-source',
    disposition: 'problem',
    citedKeys: ['invented'],
  });
  const view = firstView(await observeChecks(checks));
  assert.equal(view.metrics.falseAlarms, 0);
  assert.equal(view.metrics.identityFalseAlarms, 1);
  assert.equal(view.targets[4]!.identityAlarm, true);
});

test('Amir review 7 names quote-grounding separately from pending semantic judgment', () => {
  const markdown = tables(report);
  assert.match(markdown, /Quote-grounded suggestions/);
  assert.match(
    markdown,
    /Primary control alarm rate.*Broader adverse-signal rate/,
  );
  assert.match(
    markdown,
    /Page-level quote-grounded suggestions.*Section-confirmed quote-grounded suggestions/,
  );
  assert.match(markdown, /semantic claim support.*pending/i);
  assert.doesNotMatch(markdown, /Supported suggestions/);
  assert.equal(firstView().metrics.quoteGroundedSuggestions, 1);
  assert.equal(report.semanticClaimSupport, 'pending');
});

test('preflight regression 1 checks composite locator parts and records uncheckable text', async () => {
  const checks = originalChecks();
  const source = checks[0]!.sourceEvidence[0]!;
  const selection = 'selection ' + 'a'.repeat(64);
  const text = source.quote.text;
  const hash = createHash('sha256').update(text).digest('hex');
  const window = 'Source unit-calibration sha256 ' + hash + ' UTF16 ';
  const cases = [
    [
      'Page 4 / Calibration / ' + selection,
      1,
      'match',
      [
        ['page', 'match'],
        ['section', 'match'],
        ['selection', 'uncheckable'],
      ],
    ],
    [
      'Page 4, section Calibration, ' + selection + ', near the start',
      1,
      'match',
      [
        ['page', 'match'],
        ['section', 'match'],
        ['selection', 'uncheckable'],
        ['free-text', 'uncheckable'],
      ],
    ],
    [
      'Page 9 / Calibration / ' + selection,
      0,
      'mismatch',
      [
        ['page', 'mismatch'],
        ['section', 'match'],
        ['selection', 'uncheckable'],
      ],
    ],
    [
      'Page 4 / Different section / ' + selection,
      0,
      'mismatch',
      [
        ['page', 'match'],
        ['section', 'mismatch'],
        ['selection', 'uncheckable'],
      ],
    ],
    [
      'Page 4, ' + window + '0:' + text.length,
      1,
      'match',
      [
        ['page', 'match'],
        ['source-window', 'match'],
      ],
    ],
    [
      'Page 4, ' + window + '1:' + text.length,
      0,
      'mismatch',
      [
        ['page', 'match'],
        ['source-window', 'mismatch'],
      ],
    ],
    [
      'see the middle of the paper',
      0,
      'uncheckable',
      [['free-text', 'uncheckable']],
    ],
    [selection, 0, 'uncheckable', [['selection', 'uncheckable']]],
  ] as const;
  for (const [locator, credit, status, parts] of cases) {
    source.locator = locator;
    const input = await observeChecks(checks, true, 4);
    const view = firstView(input);
    assert.equal(view.metrics.quoteGroundedSuggestions, credit, locator);
    const obs = input.attempts[0]!.firstFinal!.observations;
    assert.equal(obs.status, 'valid');
    const row = obs.checks[0]!;
    assert.equal(row.status, 'located');
    const quote = row.evidence[0]!;
    assert.equal(quote.provenance.locator, status);
    assert.deepEqual(
      quote.locatorParts.map(({ kind, status }) => [kind, status]),
      parts,
    );
    if (locator.includes(selection))
      assert.equal(
        quote.locatorParts.find(({ kind }) => kind === 'selection')?.reported,
        selection,
      );
  }
});

test('preflight regression 2 invented keys retain the broader control signal and remove primary credit', async () => {
  const checks = originalChecks();
  const control = checks[4]!;
  Object.assign(control, {
    issueType: 'claim-support',
    support: 'unsupported',
    disposition: 'problem',
  });
  for (const [keys, alarms, coverage] of [
    [['x'], 1, 3],
    [['x', 'invented'], 1, 2],
    [['invented'], 0, 2],
  ] as const) {
    control.citedKeys = [...keys];
    const view = firstView(await observeChecks(checks));
    const primary = keys.length === 1 ? alarms : 0;
    assert.equal(view.metrics.verificationFalseAlarms, primary, keys.join(','));
    assert.equal(view.metrics.falseAlarms, primary, keys.join(','));
    assert.equal(view.metrics.adverseSignalControls, alarms, keys.join(','));
    assert.equal(view.coverage.citedClaims, coverage);
    const target = view.targets.find(
      ({ id }) => id === 'review-synthesis-control',
    )!;
    assert.equal(
      target.verificationBindingStatus,
      alarms ? (keys.length > 1 ? 'unmatched-keys' : 'bound') : null,
    );
  }
});

test('last round 1 control alarms survive neutral checks in either order and at higher overlap', async () => {
  const checks = originalChecks();
  const supported = {
    ...checks[4]!,
    issueType: 'claim-support',
    citedKeys: ['x'],
    support: 'supported',
    disposition: 'no-issue',
  };
  for (const quote of [
    supported.claim.text,
    supported.claim.text + ' \\cite{x}',
  ]) {
    const unsupported = {
      ...supported,
      claim: { text: quote },
      support: 'unsupported',
      disposition: 'problem',
    };
    const wrong = {
      ...supported,
      claim: { text: quote },
      issueType: 'wrong-source',
      support: 'not-assessed',
      disposition: 'problem',
    };
    for (const ordered of [
      [supported, unsupported, wrong],
      [unsupported, wrong, supported],
      [wrong, unsupported, supported],
    ]) {
      const view = firstView(
        await observeChecks([
          ...checks.slice(0, 4),
          ...ordered,
          unsupported,
          wrong,
          checks[5]!,
        ]),
      );
      assert.deepEqual(
        [
          view.metrics.verificationFalseAlarms,
          view.metrics.identityFalseAlarms,
          view.metrics.falseAlarms,
        ],
        [1, 1, 1],
      );
      assert.equal(view.metrics.supportCorrect, 1);
    }
  }
});

test('last round 2 a partial key link still records a control identity alarm', async () => {
  const checks = originalChecks();
  Object.assign(checks[4]!, {
    issueType: 'wrong-source',
    support: 'not-assessed',
    disposition: 'problem',
  });
  checks[1]!.citedKeys = ['x', 'invented'];
  for (const [keys, alarms, binding] of [
    [['x'], 1, 'bound'],
    [['x', 'invented'], 1, 'unmatched-keys'],
    [['invented'], 0, null],
  ] as const) {
    checks[4]!.citedKeys = [...keys];
    const view = firstView(await observeChecks(checks));
    assert.equal(view.metrics.identityFalseAlarms, alarms, keys.join(','));
    assert.equal(view.metrics.supportCorrect, 0);
    const target = view.targets.find(
      ({ id }) => id === 'review-synthesis-control',
    )!;
    if (binding !== 'bound')
      assert.equal(
        target.identityMatch ? target.identityBindingStatus : null,
        binding,
      );
  }
});

test('last round 3 normalizes named sections and leaves unsupported section numbers unchecked', async () => {
  const checks = originalChecks();
  const source = checks[0]!.sourceEvidence[0]!;
  const selection = 'selection ' + 'a'.repeat(64);
  for (const [locator, expected, sectionStatus, credit, frozenSection] of [
    ['Section 3, page 4', 'match', 'uncheckable', 1],
    ['section calibration', 'match', 'match', 1],
    [
      'section   instrument    calibration.',
      'match',
      'match',
      1,
      'Instrument Calibration',
    ],
    ['Section 3, page 4.', 'match', 'match', 1, '3. Calibration'],
    ['Section 2, page 4', 'mismatch', 'mismatch', 0, '3. Calibration'],
    ['Page 4 / calibration / ' + selection, 'match', 'match', 1],
    ['calibration   section.', 'match', 'match', 1],
    ['Section 3.', 'uncheckable', 'uncheckable', 0],
    ['Section Methods, page 4', 'match', 'uncheckable', 1],
  ] as const) {
    source.locator = locator;
    const input = await observeChecks(checks, true, 4, frozenSection);
    const obs = input.attempts[0]!.firstFinal!.observations;
    assert.equal(obs.status, 'valid');
    const row = obs.checks[0]!;
    assert.equal(row.status, 'located');
    const quote = row.evidence[0]!;
    assert.equal(quote.provenance.locator, expected, locator);
    assert.equal(
      quote.locatorParts.find(({ kind }) => kind === 'section')?.status,
      sectionStatus,
    );
    assert.equal(firstView(input).metrics.quoteGroundedSuggestions, credit);
  }
});

test('locator wording regression 1 only explicit names can contradict the frozen section', async () => {
  const checks = originalChecks();
  const source = checks[0]!.sourceEvidence[0]!;
  for (const [locator, status, section, credit] of [
    ['page 4, in this section', 'match', 'uncheckable', 1],
    ['page 4, section on calibration', 'match', 'uncheckable', 1],
    ['page 4, Methods section', 'match', 'uncheckable', 1],
    ['Methods section', 'uncheckable', 'uncheckable', 0],
    ['page 4, Section: Methods', 'mismatch', 'mismatch', 0],
  ] as const) {
    source.locator = locator;
    const input = await observeChecks(checks, true, 4);
    const observation = input.attempts[0]!.firstFinal!.observations;
    assert.equal(observation.status, 'valid');
    const row = observation.checks[0]!;
    assert.equal(row.status, 'located');
    assert.equal(row.evidence[0]!.provenance.locator, status, locator);
    assert.equal(
      row.evidence[0]!.locatorParts.find(({ kind }) => kind === 'section')
        ?.status,
      section,
      locator,
    );
    assert.equal(
      firstView(input).metrics.quoteGroundedSuggestions,
      credit,
      locator,
    );
  }
});

test('locator wording regression 2 matches a numbered section by title alone', async () => {
  const checks = originalChecks();
  const source = checks[0]!.sourceEvidence[0]!;
  const selection = 'selection ' + 'a'.repeat(64);
  for (const [locator, status, credit] of [
    ['page 4, Calibration section', 'match', 1],
    ['Section: Calibration', 'match', 1],
    ['Page 4 / Calibration / ' + selection, 'match', 1],
    ['Section: 3 Calibration', 'match', 1],
    ['Page 4 / Methods / ' + selection, 'mismatch', 0],
    ['Section: Methods', 'mismatch', 0],
    ['Section: 2 Calibration', 'mismatch', 0],
    ['Section 2, page 4', 'mismatch', 0],
  ] as const) {
    source.locator = locator;
    const input = await observeChecks(checks, true, 4, '3 Calibration');
    const observation = input.attempts[0]!.firstFinal!.observations;
    assert.equal(observation.status, 'valid');
    const row = observation.checks[0]!;
    assert.equal(row.status, 'located');
    assert.equal(row.evidence[0]!.provenance.locator, status, locator);
    assert.equal(
      row.evidence[0]!.locatorParts.find(({ kind }) => kind === 'section')
        ?.status,
      status,
      locator,
    );
    assert.equal(
      firstView(input).metrics.quoteGroundedSuggestions,
      credit,
      locator,
    );
  }
});

test('proposed scoring draft separates primary control alarms from broader signals in either order', async () => {
  const base = originalChecks();
  const seed = {
    ...base[4]!,
    issueType: 'claim-support',
    support: 'unsupported',
    citedKeys: ['x'],
    disposition: 'problem',
  };
  const partial = { ...seed, citedKeys: ['x', 'invented'] };
  const contradictory = { ...seed, disposition: 'no-issue' };
  const identity = {
    ...seed,
    issueType: 'wrong-source',
    support: 'not-assessed',
  };
  const neutral = { ...seed, support: 'supported', disposition: 'no-issue' };
  const finding = { ...base[4]!, issueType: 'other', disposition: 'problem' };
  for (const [controls, primary, broad] of [
    [[partial, contradictory, neutral, identity], 0, 1],
    [[contradictory, partial, neutral, identity], 0, 1],
    [[partial, seed, seed, neutral, identity], 1, 1],
    [[neutral, seed, partial, identity], 1, 1],
    [[identity], 0, 0],
  ] as const) {
    const input = await observeChecks([
      ...base.slice(0, 4),
      ...controls,
      finding,
      base[5]!,
    ]);
    const view = firstView(input);
    assert.equal(view.metrics.verificationFalseAlarms, primary);
    assert.equal(view.metrics.adverseSignalControls, broad);
    assert.equal(view.metrics.identityFalseAlarms, 1);
    assert.equal(view.metrics.findingFalseAlarms, 1);
    assert.equal(view.metrics.falseAlarms, 1);
    const target = view.targets.find(
      ({ id }) => id === 'review-synthesis-control',
    )!;
    assert.equal(target.verificationAlarm, primary === 1);
    assert.equal(target.adverseSignal, broad === 1);
    if (primary) assert.equal(target.verificationAlarmBindingStatus, 'bound');
  }
});

test('proposed scoring draft names page-level grounding separately from confirmed sections', async () => {
  const checks = originalChecks();
  const source = checks[0]!.sourceEvidence[0]!;
  for (const [locator, level, page, section] of [
    ['Page 4, in this section', 'page-level', 1, 0],
    ['Page 4, Section: Calibration', 'section-confirmed', 0, 1],
    ['Page 4, Section: Methods', null, 0, 0],
  ] as const) {
    source.locator = locator;
    const input = await observeChecks(checks, true, 4);
    const observed = input.attempts[0]!.firstFinal!.observations;
    assert.equal(observed.status, 'valid');
    const row = observed.checks[0]!;
    assert.equal(row.status, 'located');
    assert.equal(row.evidence[0]!.locatorGrounding, level);
    const view = firstView(input);
    assert.equal(view.metrics.pageLevelQuoteGroundedSuggestions, page);
    assert.equal(
      view.metrics.sectionConfirmedQuoteGroundedSuggestions,
      section,
    );
    assert.equal(view.metrics.quoteGroundedSuggestions, page + section);
  }
});
