import { expect, it } from 'vitest';
import { parseAction } from '../../src/workflows/collaborator-scout/actions.js';
import { createBudgetLedger } from '../../src/workflows/collaborator-scout/budget.js';
import { workWindow } from '../../src/workflows/collaborator-scout/dates.js';
import { ModelRefused } from '../../src/workflows/collaborator-scout/model.js';
import {
  buildObservationBase,
  hashObservation,
  SCOUT_PROMPT_VERSION,
  type ScoutObservation,
} from '../../src/workflows/collaborator-scout/observation.js';
import {
  createReplayModel,
  parseReplayJsonl,
  REPLAY_MODEL_ID,
  type ReplayRecord,
} from '../../src/workflows/collaborator-scout/replay.js';
import { scoutProject } from '../helpers/scout.js';

const development = new Set(['RL-01', 'RL-02']);
const expectations = {
  caseId: 'RL-01',
  strategyVersion: 'scout-adaptive@1',
  modelVersion: 'replay@1',
  developmentCaseIds: development,
};
const base = buildObservationBase({
  project: scoutProject(),
  window: workWindow('2026-10-21'),
});
const observation = (
  step: number,
  extra: Partial<ScoutObservation> = {},
): ScoutObservation => ({
  schemaVersion: 1,
  step,
  ...base,
  budget: { httpLeft: 10, modelLeft: 8, tokensLeft: 8000, inspectedLeft: 3 },
  authors: [],
  inspected: [],
  evidence: [],
  history: [],
  ...extra,
});
const search = {
  action: 'search_authors',
  keywordIndexes: [0],
  methodIndexes: [],
  limit: 5,
  rationale: 'start',
};
const abstain = {
  action: 'abstain',
  reason: 'NO_CANDIDATES',
  rationale: 'nothing',
};
const record = (
  step: number,
  obs: ScoutObservation,
  decision: unknown,
  over: Partial<ReplayRecord> = {},
): ReplayRecord => ({
  schemaVersion: 1,
  caseId: 'RL-01',
  step,
  observationSha256: hashObservation(obs),
  strategyVersion: 'scout-adaptive@1',
  modelVersion: 'replay@1',
  promptVersion: SCOUT_PROMPT_VERSION,
  decision: parseAction(decision),
  usage: {
    provider: 'offline_replay',
    provenance: 'synthetic',
    inputTokens: 600,
    outputTokens: 80,
  },
  ...over,
});
const jsonl = (records: unknown[]) =>
  records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const o0 = observation(0);
const o1 = observation(1, {
  authors: [{ id: 'https://openalex.org/A1', name: 'N', inspected: false }],
});
const r0 = record(0, o0, search);
const r1 = record(1, o1, abstain);
const ledger = (
  extra: Parameters<typeof createBudgetLedger>[0] extends infer T
    ? Partial<T>
    : never = {},
) => createBudgetLedger({ now: () => 0, deadlineAtMs: 1_000_000, ...extra });
const signal = () => new AbortController().signal;

it('parses a valid development replay keyed by case, step and observation hash', () => {
  const records = parseReplayJsonl(jsonl([r0, r1]), expectations);
  expect(records.map((r) => [r.caseId, r.step])).toEqual([
    ['RL-01', 0],
    ['RL-01', 1],
  ]);
  expect(
    parseReplayJsonl(jsonl([r1, r0]).replace(/\n/g, '\r\n'), expectations),
  ).toHaveLength(2);
});

it.each([
  ['an empty file', ''],
  ['a line that is not JSON', 'not json\n'],
  ['a duplicate key', jsonl([r0, r0])],
  [
    'an unknown field',
    jsonl([{ ...r0, expectedAnswer: 'https://openalex.org/A1' }]),
  ],
  [
    'a missing field',
    jsonl([{ ...r0, decision: undefined, usage: undefined }]),
  ],
  ['a schema version mismatch', jsonl([{ ...r0, schemaVersion: 2 }])],
  [
    'a strategy version mismatch',
    jsonl([{ ...r0, strategyVersion: 'scout-adaptive@2' }]),
  ],
  ['a model version mismatch', jsonl([{ ...r0, modelVersion: 'replay@2' }])],
  [
    'a prompt version mismatch',
    jsonl([{ ...r0, promptVersion: 'scout-prompt@0' }]),
  ],
  ['a record for another case', jsonl([r0, { ...r1, caseId: 'RL-02' }])],
  ['a missing step', jsonl([r0, record(2, observation(2), abstain)])],
  ['a bad hash', jsonl([{ ...r0, observationSha256: 'abc' }])],
  [
    'usage that claims a live provider',
    jsonl([{ ...r0, usage: { ...r0.usage, provider: 'pretrained' } }]),
  ],
  [
    'usage that claims a measurement',
    jsonl([{ ...r0, usage: { ...r0.usage, provenance: 'measured' } }]),
  ],
])('rejects %s with OUTPUT_INVALID', (_name, text) => {
  expect(() => parseReplayJsonl(text, expectations)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});

it('replays development cases only: a holdout or unknown case ID is rejected everywhere', () => {
  const holdout = { ...expectations, caseId: 'RL-10' };
  const text = jsonl([{ ...r0, caseId: 'RL-10' }]);
  expect(() => parseReplayJsonl(text, holdout)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
  expect(() =>
    createReplayModel({ ...holdout, records: [{ ...r0, caseId: 'RL-10' }] }),
  ).toThrowError(expect.objectContaining({ code: 'OUTPUT_INVALID' }));
});

it('returns the recorded decision only for an exact observation hash and labels it offline_replay', async () => {
  const model = createReplayModel({ ...expectations, records: [r0, r1] });
  const l = ledger();
  const decided = await model.decide({ signal: signal() }, o0, l);
  expect(decided.action).toMatchObject({ action: 'search_authors' });
  expect(decided.usage).toEqual({
    provider: 'offline_replay',
    model: REPLAY_MODEL_ID,
    retries: 0,
    inputTokens: 600,
    outputTokens: 80,
    provenance: 'synthetic',
  });
  const s = l.snapshot();
  expect(s.model.attempts).toBe(1);
  expect(s.http.attempts).toBe(0);
  expect(s.tokens.knownTotal).toBe(680);
  expect(s.spendMicroUsd).toEqual({
    measured: 0,
    estimated: 0,
    pendingReserved: 0,
    unknownReserved: 0,
  });
  expect(model.promptVersion).toBe(SCOUT_PROMPT_VERSION);
});

it('fails loudly when the observation changed: no closest match and nothing consumed', async () => {
  const model = createReplayModel({ ...expectations, records: [r0, r1] });
  const l = ledger();
  const changed = observation(0, {
    evidence: [{ id: 'EV-1', kind: 'retrieved_claim', claim: 'new' }],
  });
  await expect(
    model.decide({ signal: signal() }, changed, l),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
  // The right hash at the wrong step is also a miss.
  await expect(
    model.decide({ signal: signal() }, observation(1), l),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
  await expect(
    model.decide({ signal: signal() }, observation(7), l),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
  expect(l.snapshot().model.attempts).toBe(0);
  expect(model.consumed).toBe(0);
});

it('reports unused trailing decisions', async () => {
  const model = createReplayModel({ ...expectations, records: [r0, r1] });
  await model.decide({ signal: signal() }, o0, ledger());
  expect(() => model.assertFullyConsumed()).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
  await model.decide({ signal: signal() }, o1, ledger());
  expect(() => model.assertFullyConsumed()).not.toThrow();
  expect(model.consumed).toBe(2);
});

it('rejects malformed actions at replay construction, before a decision can run', () => {
  const bad = { ...r0, decision: { ...r0.decision, send: true } };
  expect(() =>
    createReplayModel({ ...expectations, records: [bad] }),
  ).toThrowError(expect.objectContaining({ code: 'OUTPUT_INVALID' }));
  expect(() => parseReplayJsonl(jsonl([bad]), expectations)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});

it('consumes the same logical model budget as a live call', async () => {
  const model = createReplayModel({ ...expectations, records: [r0, r1] });
  const l = ledger({ requested: { modelInvocations: 1 } });
  await model.decide({ signal: signal() }, o0, l);
  await expect(
    model.decide({ signal: signal() }, o1, l),
  ).rejects.toBeInstanceOf(ModelRefused);
  const tokens = ledger({ requested: { tokens: 500 } });
  await expect(
    createReplayModel({ ...expectations, records: [r0] }).decide(
      { signal: signal() },
      o0,
      tokens,
    ),
  ).rejects.toBeInstanceOf(ModelRefused);
});

it('honours an aborted signal and rejects duplicate or foreign records at construction', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    createReplayModel({ ...expectations, records: [r0] }).decide(
      { signal: controller.signal },
      o0,
      ledger(),
    ),
  ).rejects.toThrow();
  expect(() =>
    createReplayModel({ ...expectations, records: [r0, r0] }),
  ).toThrowError(expect.objectContaining({ code: 'OUTPUT_INVALID' }));
  expect(() =>
    createReplayModel({
      ...expectations,
      records: [{ ...r0, caseId: 'RL-02' }],
    }),
  ).toThrowError(expect.objectContaining({ code: 'OUTPUT_INVALID' }));
});

it('applies full schema, version and contiguous-step validation on direct construction', () => {
  for (const records of [
    [{ ...r0, schemaVersion: 2 }],
    [{ ...r0, modelVersion: 'wrong' }],
    [{ ...r0, promptVersion: 'wrong' }],
    [{ ...r0, extra: true }],
    [r0, { ...r1, step: 2 }],
    [r0, { ...r0, observationSha256: 'b'.repeat(64) }],
  ])
    expect(() =>
      createReplayModel({
        ...expectations,
        records: records as ReplayRecord[],
      }),
    ).toThrowError(expect.objectContaining({ code: 'OUTPUT_INVALID' }));
});
it('never consumes the same replay key twice', async () => {
  const model = createReplayModel({ ...expectations, records: [r0] });
  const l = ledger();
  await model.decide({ signal: signal() }, o0, l);
  await expect(model.decide({ signal: signal() }, o0, l)).rejects.toMatchObject(
    { code: 'OUTPUT_INVALID' },
  );
  expect(l.snapshot().model.attempts).toBe(1);
});
