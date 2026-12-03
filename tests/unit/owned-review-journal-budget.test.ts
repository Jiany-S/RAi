import { getTableName } from 'drizzle-orm';
import type { SQL, Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import type { CurrentReviewSnapshot } from '../../src/citation-projects/repository.js';
import { createPostgresReviewJournal } from '../../src/citation-projects/review-journal-postgres.js';
import type { ReviewCheckpoint } from '../../src/citation-projects/review-journal.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { reviewOwner, sourceReviewAccess } from '../helpers/owned-review.js';

type Phase =
  | 'owner'
  | 'project'
  | 'source'
  | 'prior-checkpoint'
  | 'reclaim'
  | 'quota'
  | 'size'
  | 'upsert';
type Statement<T> = PromiseLike<T> & {
  for(): Statement<T>;
  innerJoin(): Statement<T>;
  onConflictDoUpdate(): Statement<T>;
  where(): Statement<T>;
};
const dialect = new PgDialect();
const signal = () => new AbortController().signal;

function statement<T>(effect: () => T): Statement<T> {
  const lazy: Statement<T> = {
    for: () => lazy,
    innerJoin: () => lazy,
    onConflictDoUpdate: () => lazy,
    where: () => lazy,
    then: (resolve, reject) =>
      Promise.resolve().then(effect).then(resolve, reject),
  };
  return lazy;
}

/** Deterministic journal seam. It models a statement outcome and releases locks
 * only when its transaction callback settles. There is no real database lock. */
function modelDatabase(access: CurrentReviewSnapshot) {
  let ms = 0;
  let held = false;
  let saved: ReviewCheckpoint | undefined;
  let selectedCount = 0;
  let lockAt: Phase | undefined;
  let afterPhase: ((name: Phase) => void) | undefined;
  let durations: Partial<Record<Phase, number>> = {};
  const runs: {
    started: number;
    finished?: number;
    phases: {
      name: Phase;
      elapsed: number;
      statementMs: number;
      lockMs: number;
      held: boolean;
    }[];
    settings: { elapsed: number; statementMs: number; lockMs: number }[];
  }[] = [];
  const db = {
    async transaction<T>(action: (tx: unknown) => Promise<T>) {
      let statementMs = 30_000;
      let lockMs = 0;
      let staged: ReviewCheckpoint | undefined;
      const run: (typeof runs)[number] = {
        started: ms,
        phases: [],
        settings: [],
      };
      runs.push(run);
      const execute = <T>(name: Phase, value: T) => {
        run.phases.push({
          name,
          elapsed: ms - run.started,
          statementMs,
          lockMs,
          held,
        });
        if (name === lockAt) {
          ms += lockMs || statementMs;
          throw Object.assign(new Error('SIMULATED_DATABASE_LOCK_TIMEOUT'), {
            code: '55P03',
          });
        }
        const duration = durations[name] ?? 20;
        ms += Math.min(duration, statementMs);
        if (duration >= statementMs)
          throw Object.assign(
            new Error('SIMULATED_DATABASE_STATEMENT_TIMEOUT'),
            { code: '57014' },
          );
        if (name === 'project') held = true;
        afterPhase?.(name);
        return value;
      };
      let selected = 0;
      const tx = {
        select() {
          return {
            from(table: Table) {
              selected++;
              selectedCount++;
              if (getTableName(table) === 'users')
                return statement(() =>
                  execute('owner', [{ status: 'active' }]),
                );
              if (getTableName(table) === 'citation_projects')
                return statement(() => execute('project', [access.project]));
              if (getTableName(table) === 'citation_document_snapshots')
                return statement(() => execute('source', [access.snapshot]));
              if (getTableName(table) !== 'citation_review_checkpoints')
                throw new Error('UNEXPECTED_FAKE_TABLE');
              if (selected === 4)
                return statement(() =>
                  execute(
                    'prior-checkpoint',
                    saved ? [{ ...saved, artifact: saved }] : [],
                  ),
                );
              return statement(() =>
                execute('quota', [{ count: saved ? 1 : 0, bytes: 100 }]),
              );
            },
          };
        },
        delete() {
          return statement(() => execute('reclaim', undefined));
        },
        insert() {
          return {
            values(value: { artifact: ReviewCheckpoint }) {
              return statement(() => {
                execute('upsert', undefined);
                staged = structuredClone(value.artifact);
              });
            },
          };
        },
        async execute(sql: SQL) {
          const { sql: query, params } = dialect.sqlToQuery(sql);
          if (!query.includes("set_config('statement_timeout'"))
            return execute('size', {
              rows: [{ incoming: 120, previous: saved ? 100 : 0 }],
            });
          expect(query).toBe(
            "select set_config('statement_timeout',$1,true),set_config('lock_timeout',$2,true)",
          );
          statementMs = Number(params[0]);
          lockMs = Number(params[1]);
          ms += 5;
          run.settings.push({ elapsed: ms - run.started, statementMs, lockMs });
          return { rows: [] };
        },
      };
      try {
        const result = await action(tx);
        if (staged) saved = staged;
        return result;
      } finally {
        held = false;
        run.finished = ms - run.started;
      }
    },
  };
  return {
    journal: createPostgresReviewJournal(
      db as unknown as Parameters<typeof createPostgresReviewJournal>[0],
      () => ms,
    ),
    held: () => held,
    saved: () => saved,
    runs,
    selectCount: () => selectedCount,
    setLockAt: (phase: Phase) => {
      lockAt = phase;
    },
    setDurations: (value: typeof durations) => {
      durations = value;
    },
    onPhase: (next: (phase: Phase) => void) => {
      afterPhase = next;
    },
  };
}

async function fixture() {
  const access = await sourceReviewAccess();
  const model = modelDatabase(access);
  const authorityObservedHeld: boolean[] = [];
  const reviews = new OwnedReviewSessions({
    snapshots: {
      async read() {
        const held = model.held();
        authorityObservedHeld.push(held);
        if (held) throw new Error('SIMULATED_SOURCE_AUTHORITY_TIMEOUT');
        return access;
      },
    },
    readSource: readOwnedSourceDraft,
    createEngine: () => new ReviewSessions(),
    journal: model.journal,
  });
  const open = await reviews.open(
    reviewOwner,
    { projectId: access.project.id, snapshotId: access.snapshot.id },
    signal(),
  );
  const ref = { reviewId: open.reviewId, revision: open.revision };
  const next = async () =>
    (
      await reviews.nextBatch(
        reviewOwner,
        { ...ref, maxParagraphs: 1 },
        signal(),
      )
    ).batch!;
  const record = async () => {
    const batch = await next();
    return reviews.recordAssessment(
      reviewOwner,
      {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: ref.revision,
          attribution: {
            host: 'deterministic journal test',
            model: 'authored-no-model',
          },
          paragraphs: batch.paragraphs.map(({ id }) => ({
            paragraphId: id,
            findings: [],
          })),
        },
      },
      signal(),
    );
  };
  return { reviews, model, ref, next, record, authorityObservedHeld };
}

it('retains accepted unsaved coverage once a modeled SQL lock timeout releases the journal fences', async () => {
  const h = await fixture();
  try {
    expect(await h.record()).toMatchObject({
      coverage: { assessed: 1 },
      reportPersistence: { state: 'saved' },
    });
    const initial = h.model.saved();
    expect(initial?.saveSequence).toBe(1);
    h.model.setLockAt('prior-checkpoint');
    const second = await h.record();
    expect(second).toMatchObject({
      coverage: { assessed: 2 },
      checkpointError: 'REVIEW_STORAGE_UNAVAILABLE',
      reportPersistence: { state: 'unsaved' },
    });
    const blocked = h.model.runs.at(-1)!;
    expect(blocked.phases.at(-1)).toMatchObject({
      name: 'prior-checkpoint',
      held: true,
      statementMs: 1000,
      lockMs: 750,
    });
    expect(blocked.finished).toBeLessThan(1000);
    expect(h.authorityObservedHeld).not.toContain(true);
    const stillActive = await h.reviews.report(reviewOwner, h.ref, signal());
    expect(stillActive.coverage.assessed).toBe(2);
    expect(h.model.saved()).toEqual(initial);
  } finally {
    h.reviews.close();
  }
});

it('lowers the bounds for a late journal statement instead of restarting the total budget', async () => {
  const h = await fixture();
  try {
    expect(await h.record()).toMatchObject({
      reportPersistence: { state: 'saved' },
    });
    h.model.setDurations({
      owner: 700,
      project: 700,
      source: 700,
      'prior-checkpoint': 700,
      reclaim: 900,
      quota: 600,
    });
    expect(await h.record()).toMatchObject({
      coverage: { assessed: 2 },
      checkpointError: 'REVIEW_STORAGE_UNAVAILABLE',
      reportPersistence: { state: 'unsaved' },
    });
    const late = h.model.runs.at(-1)!;
    expect(late.settings).toHaveLength(2);
    expect(late.settings[0]).toMatchObject({ statementMs: 1000, lockMs: 750 });
    expect(late.phases.at(-1)).toMatchObject({
      elapsed: 3710,
      name: 'quota',
      statementMs: 147,
      lockMs: 147,
    });
    expect(late.finished).toBeLessThan(4000);
    expect(h.model.saved()?.report.coverage.assessed).toBe(1);
    expect(h.authorityObservedHeld).not.toContain(true);
  } finally {
    h.reviews.close();
  }
});

it('stops before the next journal query when the caller aborts while awaiting an owner lock', async () => {
  const h = await fixture();
  try {
    await h.record();
    const saved = h.model.saved()!;
    const controller = new AbortController();
    const previousQueries = h.model.selectCount();
    h.model.onPhase((phase) => {
      if (phase === 'owner') controller.abort();
    });
    await expect(
      h.model.journal.save(
        reviewOwner,
        { ...saved, saveSequence: 2 },
        controller.signal,
      ),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(h.model.selectCount()).toBe(previousQueries + 1);
    expect(h.model.runs.at(-1)?.phases.map(({ name }) => name)).toEqual([
      'owner',
    ]);
    expect(h.model.saved()).toEqual(saved);
  } finally {
    h.reviews.close();
  }
});
