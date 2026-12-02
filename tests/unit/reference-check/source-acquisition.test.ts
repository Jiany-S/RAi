import { describe, expect, it, vi } from 'vitest';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverResult,
} from '../../../src/connectors/resolver.js';
import { fingerprint } from '../../../src/references/audit/scan.js';
import { createSourceAcquisition } from '../../../src/references/retrieval/source-acquisition.js';
import type {
  AcquisitionResult,
  SourceAcquisitionOptions,
} from '../../../src/references/retrieval/source-acquisition.js';
import { createPublicSourceAcquisition } from '../../../src/review-ui/live-acquisition.js';
import { createSnapshotSourceAccess } from '../../../src/review-ui/source-snapshot.js';

const record: ResolvedRecord = {
  title: 'Fictional numerical orbit tools',
  authors: ['A. Tester'],
  year: 2024,
  venue: 'Authored fixture journal',
  type: 'journal-article',
  doi: '10.9999/acquisition-fixture',
  arxivId: null,
  source: 'crossref',
  sourceUrl: 'https://api.crossref.org/works/10.9999%2Facquisition-fixture',
  retrievedAt: '2026-12-01T00:00:00Z',
  abstract:
    'This authored fixture describes reusable numerical orbit operations 😀. It does not establish a field-wide majority.',
};
const binding = {
  id: 'test-acquisition',
  revision: 'a'.repeat(64),
  generation: 0,
  scopeId: 'selected-public-indices',
};
function take<T>(result: AcquisitionResult<T>) {
  if (!result.ok) throw new Error(result.code);
  return result.value;
}
function error(result: AcquisitionResult<unknown>, code: string) {
  expect(result).toMatchObject({ ok: false, code });
}
function found(records: ResolvedRecord[] = [record]): ResolverResult {
  return { status: 'found', records };
}
function fixture(
  options: {
    records?: ResolvedRecord[];
    lookupRecords?: ResolvedRecord[];
    limits?: SourceAcquisitionOptions['limits'];
    current?: SourceAcquisitionOptions['current'];
  } = {},
) {
  const search = vi.fn(async () =>
    found(structuredClone(options.records ?? [record])),
  );
  const byId = vi.fn(async () =>
    found(
      structuredClone(options.lookupRecords ?? options.records ?? [record]),
    ),
  );
  const byEntry = vi.fn(async () =>
    found(
      structuredClone(options.lookupRecords ?? options.records ?? [record]),
    ),
  );
  const otherSearch = vi.fn(async (): Promise<ResolverResult> => ({
    status: 'not-found',
  }));
  const otherId = vi.fn(async (): Promise<ResolverResult> => ({
    status: 'not-found',
  }));
  const otherEntry = vi.fn(async (): Promise<ResolverResult> => ({
    status: 'not-found',
  }));
  const resolver: ReferenceResolver = {
    lookupById: byId,
    lookupByEntry: byEntry,
  };
  const acquisition = createSourceAcquisition({
    ...binding,
    discovery: { crossref: { search }, arxiv: { search: otherSearch } },
    resolvers: {
      crossref: resolver,
      arxiv: { lookupById: otherId, lookupByEntry: otherEntry },
    },
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.current ? { current: options.current } : {}),
  });
  return {
    acquisition,
    search,
    byId,
    byEntry,
    otherSearch,
    otherId,
    otherEntry,
  };
}
const query = {
  index: 'crossref',
  terms: ['numerical orbit', 'reusable tools'],
  beforeYear: 2025,
  limit: 5,
};

describe('observed evidence before selected metadata verification', () => {
  it.each(['same-version', 'different-version', 'unversioned'] as const)(
    'exposes newly fetched arXiv text only with a confirmed matching manifestation: %s',
    async (mode) => {
      const f = fixture();
      const original: ResolvedRecord = {
        ...record,
        source: 'arxiv',
        doi: null,
        arxivId: mode === 'unversioned' ? '2601.00001' : '2601.00001v2',
        sourceUrl: 'https://arxiv.org/abs/2601.00001',
        abstract: null,
      };
      f.otherSearch.mockResolvedValue(found([original]));
      f.otherId.mockResolvedValue(
        found([
          {
            ...original,
            arxivId:
              mode === 'different-version' ? '2601.00001v3' : '2601.00001v2',
            abstract: 'Text from a specific arXiv manifestation.',
          },
        ]),
      );
      const observation = take(
        await f.acquisition.search({ ...query, index: 'arxiv' }),
      ).observations[0]!;
      const result = take(
        await f.acquisition.verify({ observationId: observation.id }),
      );
      if (mode === 'same-version') {
        expect(result.selectedPreview?.window?.text).toBe(
          'Text from a specific arXiv manifestation.',
        );
        expect(
          take(
            f.acquisition.exportSources({
              observationIds: [result.selectedObservationId!],
            }),
          ).lineage.observations[0]!.version,
        ).toBe(2);
      } else {
        expect(result.selectedObservationId).toBeUndefined();
        expect(f.acquisition.context().observations).toHaveLength(1);
      }
      expect(f.otherId).toHaveBeenCalledTimes(1);
    },
  );

  it('retains text from a selected exact lookup as a separate readable and exportable observation', async () => {
    const discovered = { ...record, abstract: null };
    const fetched = { ...record, retrievedAt: '2026-12-01T01:00:00Z' };
    const f = fixture({ records: [discovered], lookupRecords: [fetched] });
    const original = take(await f.acquisition.search(query)).observations[0]!;
    const verification = take(
      await f.acquisition.verify({ observationId: original.id }),
    );
    expect(verification.status).toBe('consistent-primary-metadata');
    expect(verification.selectedObservationId).toBeTruthy();
    expect(verification.selectedPreview?.window?.text).toBe(record.abstract);
    const id = verification.selectedObservationId!;
    expect(
      take(f.acquisition.read({ observationId: id, start: 0, maxBytes: 3000 }))
        .window?.text,
    ).toBe(record.abstract);
    error(
      f.acquisition.read({
        observationId: original.id,
        start: 0,
        maxBytes: 3000,
      }),
      'abstract-unavailable',
    );
    const exported = take(
      f.acquisition.exportSources({ observationIds: [id] }),
    );
    expect(exported.lineage.observations[0]).toMatchObject({
      query: { kind: 'id', identifier: record.doi },
      retrievedAt: fetched.retrievedAt,
    });
    expect(
      f.acquisition.context().observations.find((o) => o.id === original.id)
        ?.abstract,
    ).toBeNull();
    expect(
      take(await f.acquisition.verify({ observationId: original.id }))
        .selectedObservationId,
    ).toBe(id);
    expect(take(await f.acquisition.verify({ observationId: id })).status).toBe(
      'consistent-primary-metadata',
    );
    expect(f.byId).toHaveBeenCalledTimes(1);
  });

  it('never exposes selected text under a conflicting identity or beyond the observation budget', async () => {
    const noText = { ...record, abstract: null };
    const conflict = fixture({
      records: [noText],
      lookupRecords: [{ ...record, doi: '10.9999/wrong-work' }],
    });
    const bad = take(await conflict.acquisition.search(query)).observations[0]!;
    expect(
      take(await conflict.acquisition.verify({ observationId: bad.id }))
        .selectedObservationId,
    ).toBeUndefined();
    expect(conflict.acquisition.context().observations).toHaveLength(1);
    const capped = fixture({
      records: [noText],
      lookupRecords: [record],
      limits: { maxObservations: 1 },
    });
    const original = take(await capped.acquisition.search(query))
      .observations[0]!;
    const result = take(
      await capped.acquisition.verify({ observationId: original.id }),
    );
    expect(result.status).toBe('consistent-primary-metadata');
    expect(result.selectedObservationId).toBeUndefined();
    expect(result.limitations).toContain(
      'selected-text-not-retained-observation-limit',
    );
    expect(capped.acquisition.context().observations).toHaveLength(1);
    expect(capped.byId).toHaveBeenCalledTimes(1);
  });

  it('returns exact preview text immediately without eager verification or abstract duplication', async () => {
    const f = fixture();
    const result = take(await f.acquisition.search(query));
    expect(result.observations).toHaveLength(1);
    const observation = result.observations[0]!;
    expect(observation.record).not.toHaveProperty('abstract');
    expect(observation.preview).toMatchObject({
      window: { text: record.abstract, kind: 'abstract' },
      nextStart: null,
    });
    expect(observation.verification).toBeNull();
    expect(f.byId).not.toHaveBeenCalled();
    expect(f.byEntry).not.toHaveBeenCalled();
    expect(f.otherId).not.toHaveBeenCalled();
    error(
      f.acquisition.exportSources({ observationIds: [observation.id] }),
      'verification-required',
    );
  });

  it('retains actually observed abstract when selected ID metadata omits it, and verifies only that index', async () => {
    const f = fixture({ lookupRecords: [{ ...record, abstract: null }] });
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    const verified = take(
      await f.acquisition.verify({ observationId: observed.id }),
    );
    expect(verified).toMatchObject({
      status: 'consistent-primary-metadata',
      method: 'id',
    });
    expect(f.byId).toHaveBeenCalledTimes(1);
    expect(f.byEntry).not.toHaveBeenCalled();
    expect(f.otherId).not.toHaveBeenCalled();
    const read = take(
      f.acquisition.read({
        observationId: observed.id,
        start: 0,
        maxBytes: 8000,
      }),
    );
    expect(read.window?.text).toBe(record.abstract);
    const exported = take(
      f.acquisition.exportSources({ observationIds: [observed.id] }),
    );
    expect(exported.snapshot.documents[0]).toMatchObject({
      kind: 'abstract',
      text: record.abstract,
      work: 'doi:10.9999/acquisition-fixture',
    });
    expect(exported.sha256).toBe(fingerprint(exported.snapshot));
    expect(exported.lineage.snapshotSha256).toBe(exported.sha256);
    expect(exported.lineage.observations[0]).toMatchObject({
      observationId: observed.id,
      sourceUrl: record.sourceUrl,
      retrievedAt: record.retrievedAt,
    });
    expect(
      createSnapshotSourceAccess(exported.snapshot).corpus.metadata()
        .documents[0]!.kind,
    ).toBe('abstract');
    expect(
      take(await f.acquisition.verify({ observationId: observed.id })).cached,
    ).toBe(true);
    expect(f.byId).toHaveBeenCalledTimes(1);
  });

  it('performs one explicit primary identifier lookup and reuses its verification without another request', async () => {
    const f = fixture();
    const observed = take(
      await f.acquisition.lookup({ index: 'crossref', identifier: record.doi }),
    ).observations[0]!;
    expect(observed.verification?.status).toBe('consistent-primary-metadata');
    expect(f.search).not.toHaveBeenCalled();
    expect(f.byId).toHaveBeenCalledTimes(1);
    expect(
      take(await f.acquisition.verify({ observationId: observed.id })).cached,
    ).toBe(true);
    expect(f.byId).toHaveBeenCalledTimes(1);
  });

  it('keeps wrong-ID observations explicit and never silently substitutes a title match', async () => {
    const f = fixture({
      records: [{ ...record, doi: '10.9999/different-work' }],
    });
    const observed = take(
      await f.acquisition.lookup({ index: 'crossref', identifier: record.doi }),
    ).observations[0]!;
    expect(observed.record.doi).toBe('10.9999/different-work');
    expect(observed.verification?.status).toBe('metadata-differences');
    expect(f.byEntry).not.toHaveBeenCalled();
    expect(
      f.acquisition.exportSources({ observationIds: [observed.id] }).ok,
    ).toBe(false);
  });

  it('allows reading provider text with unknown canonical identity but does not invent an exportable work', async () => {
    const f = fixture({ records: [{ ...record, doi: null, arxivId: null }] });
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    expect(observed.work).toBeNull();
    expect(observed.preview.window).toMatchObject({
      work: null,
      text: record.abstract,
    });
    expect(
      take(
        f.acquisition.read({
          observationId: observed.id,
          start: 0,
          maxBytes: 8000,
        }),
      ).window?.text,
    ).toBe(record.abstract);
    expect(
      f.acquisition.exportSources({ observationIds: [observed.id] }).ok,
    ).toBe(false);
  });

  it('does not resolve an ID-less observation to an arbitrary one of two matching manifestations', async () => {
    const f = fixture({
      records: [{ ...record, doi: null, arxivId: null }],
      lookupRecords: [
        record,
        { ...record, doi: '10.9999/other-manifestation' },
      ],
    });
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    const result = await f.acquisition.verify({ observationId: observed.id });
    if (result.ok)
      expect(result.value.status).not.toBe('consistent-primary-metadata');
    expect(
      f.acquisition.exportSources({ observationIds: [observed.id] }).ok,
    ).toBe(false);
  });

  it('keeps long abstracts available for a new review while accurately recording unread acquisition ranges', async () => {
    const abstract = 'A scoped numerical observation. '.repeat(180);
    const f = fixture({ records: [{ ...record, abstract }] });
    const observed = take(
      await f.acquisition.lookup({ index: 'crossref', identifier: record.doi }),
    ).observations[0]!;
    expect(observed.preview.nextStart).not.toBeNull();
    const exported = take(
      f.acquisition.exportSources({ observationIds: [observed.id] }),
    );
    expect(exported.snapshot.documents[0]!.text).toBe(abstract);
    const windows = exported.lineage.observations[0]!.readWindows;
    expect(windows.every((w) => w.end < abstract.length)).toBe(true);
    expect(JSON.stringify(exported.lineage)).not.toContain(
      'semantic-support-established',
    );
  });

  it('isolates returned objects, source records and source versions', async () => {
    const first = {
      ...record,
      arxivId: '2401.01234v1',
      version: 1,
      publishedAt: '2024-01-02T00:00:00Z',
      updatedAt: '2024-01-02T00:00:00Z',
    };
    const second = {
      ...first,
      arxivId: '2401.01234v2',
      version: 2,
      abstract: 'Revised abstract.',
    };
    const f = fixture({ records: [first, second] });
    const result = take(await f.acquisition.search(query));
    expect(result.observations).toHaveLength(2);
    expect(result.observations[0]!.record).toMatchObject({
      version: 1,
      publishedAt: first.publishedAt,
      updatedAt: first.updatedAt,
    });
    result.observations[0]!.preview.window!.text = 'POISONED';
    result.observations[0]!.record.authors.push('Forged');
    const again = take(await f.acquisition.search(query));
    expect(again.cached).toBe(true);
    expect(again.observations[0]!.preview.window!.text).toBe(first.abstract);
    expect(again.observations[0]!.record.authors).toEqual(record.authors);
  });

  it.each([{}, { version: null }])(
    'derives exported arXiv lineage from an embedded version: %j',
    async (versionField) => {
      const f = fixture();
      const versioned = {
        ...record,
        doi: null,
        arxivId: '2401.01234v2',
        source: 'arxiv',
        sourceUrl: 'https://arxiv.org/abs/2401.01234v2',
        ...versionField,
      };
      f.otherId.mockResolvedValueOnce(found([versioned]));
      const observation = take(
        await f.acquisition.lookup({
          index: 'arxiv',
          identifier: '2401.01234v2',
        }),
      ).observations[0]!;
      const exported = take(
        f.acquisition.exportSources({ observationIds: [observation.id] }),
      );
      expect(exported.lineage.observations[0]).toMatchObject({
        work: 'arxiv:2401.01234v2',
        version: 2,
      });
      expect(exported.snapshot.documents[0]!.work).toBe('arxiv:2401.01234v2');
      expect(
        createSnapshotSourceAccess(exported.snapshot).corpus.metadata()
          .documents[0]!.work,
      ).toBe('arxiv:2401.01234v2');
    },
  );
});

describe('query budgets, retry semantics and stale acquisition fences', () => {
  it('retains and caches a provider-order prefix when observation capacity is smaller than a response', async () => {
    const second = {
      ...record,
      doi: '10.9999/second-observed-work',
      abstract: 'The second actual provider observation.',
    };
    const f = fixture({
      records: [record, second],
      limits: { maxObservations: 1 },
    });
    const result = take(await f.acquisition.search(query));
    expect(result).toMatchObject({
      status: 'partial',
      observedCount: 2,
      retainedCount: 1,
      omittedCount: 1,
    });
    expect(result.limitations).toEqual(
      expect.arrayContaining([
        'provider-observations-truncated',
        'observation-limit',
      ]),
    );
    expect(result.observations[0]!.record.doi).toBe(record.doi);
    expect(result.observations[0]!.preview.window?.text).toBe(record.abstract);
    expect(f.acquisition.context().observations).toHaveLength(1);
    const cached = take(await f.acquisition.search(query));
    expect(cached).toMatchObject({
      status: 'partial',
      cached: true,
      observedCount: 2,
      retainedCount: 1,
      omittedCount: 1,
    });
    expect(
      take(
        f.acquisition.read({
          observationId: result.observations[0]!.id,
          start: 0,
          maxBytes: 3000,
        }),
      ).window?.text,
    ).toBe(record.abstract);
    expect(f.search).toHaveBeenCalledTimes(1);
    error(
      await f.acquisition.search({
        ...query,
        terms: ['another neutral query'],
      }),
      'observation-limit',
    );
    error(
      await f.acquisition.lookup({ index: 'crossref', identifier: record.doi }),
      'observation-limit',
    );
    expect(f.search).toHaveBeenCalledTimes(1);
    expect(f.byId).not.toHaveBeenCalled();
  });

  it('retains a readable prefix when a later observed record exceeds the remaining byte budget', async () => {
    const second = {
      ...record,
      doi: '10.9999/large-observed-work',
      abstract: 'B'.repeat(20000),
    };
    const f = fixture({
      records: [record, second],
      limits: { maxRetainedBytes: 10000 },
    });
    const result = take(await f.acquisition.search(query));
    expect(result).toMatchObject({
      status: 'partial',
      observedCount: 2,
      retainedCount: 1,
      omittedCount: 1,
    });
    expect(result.limitations).toEqual(
      expect.arrayContaining(['provider-observations-truncated', 'size-limit']),
    );
    expect(result.limitations).not.toContain('source-unavailable');
    expect(result.observations[0]!.preview.window?.text).toBe(record.abstract);
    expect(f.acquisition.context().usage.retainedBytes).toBeLessThanOrEqual(
      10000,
    );
    const cached = take(await f.acquisition.search(query));
    expect(cached).toMatchObject({
      cached: true,
      status: 'partial',
      observedCount: 2,
      retainedCount: 1,
    });
    expect(cached.observations[0]!.id).toBe(result.observations[0]!.id);
    expect(
      take(
        f.acquisition.read({
          observationId: result.observations[0]!.id,
          start: 0,
          maxBytes: 8000,
        }),
      ).window?.text,
    ).toBe(record.abstract);
    expect(f.search).toHaveBeenCalledTimes(1);
  });

  it('reports and caches observed-but-unretained results as partial rather than a no-hit', async () => {
    const f = fixture({
      records: [{ ...record, abstract: 'B'.repeat(20000) }],
      limits: { maxRetainedBytes: 10000 },
    });
    const result = take(await f.acquisition.search(query));
    expect(result).toMatchObject({
      status: 'partial',
      observedCount: 1,
      retainedCount: 0,
      omittedCount: 1,
      observations: [],
    });
    expect(result.limitations).toContain('size-limit');
    expect(take(await f.acquisition.search(query))).toMatchObject({
      status: 'partial',
      cached: true,
      observedCount: 1,
    });
    expect(f.acquisition.context().observations).toHaveLength(0);
    expect(f.search).toHaveBeenCalledTimes(1);
  });

  it('refuses a new query before dispatch when even its receipt cannot fit, while retained reads still work', async () => {
    const calibration = fixture();
    take(await calibration.acquisition.search(query));
    const limit = calibration.acquisition.context().usage.retainedBytes + 32;
    const f = fixture({ limits: { maxRetainedBytes: limit } });
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    error(
      await f.acquisition.search({
        ...query,
        terms: ['another neutral query'],
      }),
      'size-limit',
    );
    expect(f.search).toHaveBeenCalledTimes(1);
    expect(
      take(
        f.acquisition.read({
          observationId: observed.id,
          start: 0,
          maxBytes: 3000,
        }),
      ),
    ).toMatchObject({ cached: true, window: { text: record.abstract } });
    expect(take(await f.acquisition.search(query)).cached).toBe(true);
    expect(f.acquisition.context().usage.retainedBytes).toBeLessThanOrEqual(
      limit,
    );
  });

  it('keys cache by effective query/index/cutoff/limit and preserves original observation times', async () => {
    const f = fixture({ limits: { maxQueries: 3 } });
    const first = take(await f.acquisition.search(query));
    const again = take(await f.acquisition.search(query));
    expect(again.cached).toBe(true);
    expect(again.observations[0]!.record.retrievedAt).toBe(
      first.observations[0]!.record.retrievedAt,
    );
    take(await f.acquisition.search({ ...query, beforeYear: 2024 }));
    take(await f.acquisition.search({ ...query, limit: 1 }));
    error(
      await f.acquisition.search({
        ...query,
        terms: [...query.terms].reverse(),
      }),
      'query-limit',
    );
    expect(f.search).toHaveBeenCalledTimes(3);
    expect(take(await f.acquisition.search(query)).cached).toBe(true);
  });

  it('does not cache outages as absence and caches only an actually observed empty result', async () => {
    const f = fixture();
    f.search.mockResolvedValueOnce({
      status: 'unreachable',
      reason: 'rate-limited',
    });
    error(await f.acquisition.search(query), 'source-unavailable');
    expect(take(await f.acquisition.search(query)).observations).toHaveLength(
      1,
    );
    f.search.mockResolvedValueOnce({ status: 'not-found' });
    const absent = { ...query, terms: ['different neutral query'] };
    expect(take(await f.acquisition.search(absent)).status).toBe('not-found');
    expect(take(await f.acquisition.search(absent)).cached).toBe(true);
  });

  it('coalesces identical concurrent discovery without another provider call', async () => {
    const f = fixture();
    let done!: (value: ResolverResult) => void;
    f.search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          done = resolve;
        }),
    );
    const first = f.acquisition.search(query),
      second = f.acquisition.search(query);
    await Promise.resolve();
    await Promise.resolve();
    done(found());
    const results = await Promise.all([first, second]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(f.search).toHaveBeenCalledTimes(1);
  });

  it('atomically retains bounded observations when concurrent responses share the last slot', async () => {
    const f = fixture({ limits: { maxObservations: 1 } });
    let firstDone!: (value: ResolverResult) => void;
    let secondDone!: (value: ResolverResult) => void;
    f.search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          firstDone = resolve;
        }),
    );
    f.search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          secondDone = resolve;
        }),
    );
    const secondQuery = { ...query, terms: ['another neutral query'] };
    const first = f.acquisition.search(query);
    const second = f.acquisition.search(secondQuery);
    await vi.waitFor(() => expect(f.search).toHaveBeenCalledTimes(2));
    firstDone(found());
    const retained = take(await first).observations[0]!;
    secondDone(found([{ ...record, doi: '10.9999/concurrent-observation' }]));
    expect(take(await second)).toMatchObject({
      status: 'partial',
      observedCount: 1,
      retainedCount: 0,
      omittedCount: 1,
    });
    expect(f.acquisition.context().observations).toHaveLength(1);
    expect(f.acquisition.context().usage.queryCalls).toBe(2);
    expect(
      take(
        f.acquisition.read({
          observationId: retained.id,
          start: 0,
          maxBytes: 3000,
        }),
      ).window?.text,
    ).toBe(record.abstract);
    expect(take(await f.acquisition.search(secondQuery))).toMatchObject({
      status: 'partial',
      cached: true,
      observedCount: 1,
    });
    expect(f.search).toHaveBeenCalledTimes(2);
  });

  it('permanently fences observed scope/generation drift and denies stale cached text', async () => {
    let current = {
      revision: binding.revision,
      generation: 0,
      scopeId: binding.scopeId,
    };
    const f = fixture({ current: () => current });
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    current = { ...current, generation: 1 };
    error(
      f.acquisition.read({
        observationId: observed.id,
        start: 0,
        maxBytes: 8000,
      }),
      'stale-acquisition',
    );
    current = {
      revision: binding.revision,
      generation: 0,
      scopeId: binding.scopeId,
    };
    error(await f.acquisition.search(query), 'stale-acquisition');
    expect(f.acquisition.context().invalidated).toBe(true);
    expect(f.acquisition.context().observations).toEqual([]);
    expect(f.acquisition.context().verifications).toEqual([]);
    expect(JSON.stringify(f.acquisition.context())).not.toContain(record.title);
    expect(f.acquisition.context().usage.observations).toBe(1);
    expect(f.search).toHaveBeenCalledTimes(1);
  });

  it('fences a delayed response after edit/revert epoch changes and retains consumed query accounting', async () => {
    let generation = 0;
    const f = fixture({
      current: () => ({
        revision: binding.revision,
        generation,
        scopeId: binding.scopeId,
      }),
    });
    let done!: (value: ResolverResult) => void;
    f.search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          done = resolve;
        }),
    );
    const operation = f.acquisition.search(query);
    await Promise.resolve();
    await Promise.resolve();
    generation = 2;
    done(found());
    error(await operation, 'stale-acquisition');
    expect(f.acquisition.context().observations).toHaveLength(0);
    expect(f.acquisition.context().usage.queryCalls).toBe(1);
  });

  it('refuses foreign IDs and malformed/oversized input without reflecting it in errors', async () => {
    const f = fixture();
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    const other = createSourceAcquisition({
      ...binding,
      id: 'another-context',
      discovery: {
        crossref: { search: f.search },
        arxiv: { search: f.otherSearch },
      },
      resolvers: {
        crossref: { lookupById: f.byId, lookupByEntry: f.byEntry },
        arxiv: { lookupById: f.otherId, lookupByEntry: f.otherEntry },
      },
    });
    error(
      other.read({ observationId: observed.id, start: 0, maxBytes: 8000 }),
      'unknown-observation',
    );
    const result = await f.acquisition.search({
      ...query,
      secretProviderMessage: 'PRIVATE_PAYLOAD',
    });
    error(result, 'invalid-input');
    expect(JSON.stringify(result)).not.toContain('PRIVATE_PAYLOAD');
    error(
      f.acquisition.read({
        observationId: observed.id,
        start: -1,
        maxBytes: 8000,
      }),
      'invalid-input',
    );
  });
});

describe('actual HTTP dispatch limits preserve retained evidence access', () => {
  function publicFixture() {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 'ok',
            'message-type': 'work-list',
            message: {
              items: [
                {
                  DOI: record.doi,
                  title: [record.title],
                  author: [{ given: 'A.', family: 'Tester' }],
                  published: { 'date-parts': [[2024]] },
                  'container-title': [record.venue],
                  type: record.type,
                  abstract: record.abstract,
                },
              ],
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    return {
      fetcher,
      acquisition: createPublicSourceAcquisition({
        ...binding,
        fetch: fetcher,
        maxRequests: 1,
      }),
    };
  }
  it('returns previews in one actual request and allows cached/retained reads after HTTP exhaustion', async () => {
    const f = publicFixture();
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    expect(observed.preview.window?.text).toBe(record.abstract);
    expect(f.acquisition.usage().httpDispatches).toBe(1);
    expect(
      take(
        f.acquisition.read({
          observationId: observed.id,
          start: 0,
          maxBytes: 8000,
        }),
      ).window?.text,
    ).toBe(record.abstract);
    expect(take(await f.acquisition.search(query)).cached).toBe(true);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects source budget overrun as unavailable rather than fabricated or contradictory', async () => {
    const f = publicFixture();
    const observed = take(await f.acquisition.search(query)).observations[0]!;
    const result = await f.acquisition.verify({ observationId: observed.id });
    expect(
      result.ok && result.value.status === 'consistent-primary-metadata',
    ).toBe(false);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(f.acquisition.usage().httpDispatches).toBe(1);
    expect(JSON.stringify(result)).not.toMatch(
      /fabricated|contradicting|PRIVATE_PAYLOAD/u,
    );
    expect(
      take(
        f.acquisition.read({
          observationId: observed.id,
          start: 0,
          maxBytes: 8000,
        }),
      ).window?.text,
    ).toBe(record.abstract);
  });
});
