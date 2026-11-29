import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import {
  score,
  type ObservationReport,
} from '../../evals/retrieval-study/score.js';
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
    groundedSupportDetections: 0,
    gapOnlySupportFlags: 0,
    falseAlarms: 1,
    findingFalseAlarms: 1,
    verificationFalseAlarms: 0,
    supportedSuggestions: 1,
    groundedQuotes: 1,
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

test('disagreeing first and accepted views are both reported and neither is selected', () => {
  const attempt = report.families[0]!.attempts.find(
    (row) => row.id === 'development-B',
  )!;
  assert.equal(attempt.selectedView, null);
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
    assert.equal(row.selectedView, null);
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
  assert.match(markdown, /relay-accepted \(unselected\)/);
  assert.match(markdown, /\| validation-A \|/);
});

test('alternative source version and exact grounded quote are required for supported suggestion', () => {
  const other = structuredClone(plan);
  other.families[0].slots[0].label.acceptableAlternatives[0].version = 3;
  const view = score(observations, other).families[0]!.attempts[0]!.views[0]!;
  assert.equal(view.metrics.gapDetections, 1);
  assert.equal(view.metrics.groundedQuotes, 1);
  assert.equal(view.metrics.supportedSuggestions, 0);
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

test('all tracked verification outcomes are observable, regardless of reported disposition', () => {
  const alternate = structuredClone(observations);
  const obs = alternate.attempts[0]!.firstFinal!.observations;
  assert.ok(obs.status === 'valid');
  const row = obs.checks[2]!;
  assert.ok(row.status === 'located');
  row.check.disposition = 'no-issue';
  row.citationBinding.pairIds = ['scope-x'];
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
