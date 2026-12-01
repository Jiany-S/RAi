import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { inspectTargetedSource } from '../../evals/agents/targeted-source-inspection.js';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';
import type {
  SourceSearchResult,
  SourceWindow,
} from '../../src/references/retrieval/source-corpus.js';

const binding = {
  revision: 'revision-one',
  generation: 2,
  scopeId: 'scope-one',
};
const work = 'arxiv:2608.12345v2';
const alternateWork = 'doi:10.1234/alternate';
const thirdWork = 'doi:10.1234/third';
const query = 'Some applications can do better.';
const sourceId = 'selected-paper';
const sourceText = 'a'.repeat(23_366) + '[4]' + 'b'.repeat(6_631);
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const sourceTextSha256 = hash(sourceText);
const corpus = createSourceCorpus([
  { work, sourceId, text: sourceText, authorization: 'operator-selected' },
  {
    work: alternateWork,
    sourceId: 'alternate-paper',
    text: 'An alternate result.',
    authorization: 'operator-selected',
  },
  {
    work: thirdWork,
    sourceId: 'third-paper',
    text: 'A third result.',
    authorization: 'operator-selected',
  },
]);

function window(start: number, end: number): SourceWindow {
  return {
    id: hash(`${start}:${end}`),
    work,
    sourceId,
    sourceTextSha256,
    start,
    end,
    text: sourceText.slice(start, end),
    authorization: 'operator-selected',
    kind: 'source-text',
    availableScope: 'supplied-text-unit',
    references: [],
    limitations: ['source-completeness-not-attested'],
  };
}

function supplied(hits: SourceWindow[]): SourceSearchResult {
  return {
    status: 'complete',
    hits,
    limitations: ['supplied-text-units-only'],
  };
}

function setup(
  hits: SourceWindow[] = [],
  deliveredWindows: SourceWindow[] = [],
) {
  const search = vi.fn<typeof corpus.search>(() => supplied(hits));
  const sourceAccess = { metadata: vi.fn(corpus.metadata), search };
  return {
    sourceAccess,
    input: {
      query,
      works: [work],
      deliveredWindows,
      binding,
      current: () => binding,
      sourceAccess,
    },
  };
}

describe('targeted selected-source inspection', () => {
  it('skips windows covered by the union of delivered intervals and preserves the complete new one', async () => {
    const delivered = [
      window(17_474, 23_366),
      window(0, 7_047),
      window(11_667, 17_474),
      window(5_834, 11_667),
    ];
    const newWindow: SourceWindow = {
      ...window(23_366, 29_255),
      page: 3,
      section: 'Results',
      role: 'original-result',
      references: [
        { marker: '[4]', offset: 0, target: { title: 'Other work' } },
      ],
    };
    const hits = [
      window(0, 7_047),
      window(6_900, 9_000),
      window(10_000, 14_500),
      window(16_500, 21_500),
      newWindow,
    ];
    const before = structuredClone({ hits, delivered });
    const { input, sourceAccess } = setup(hits, delivered);
    sourceAccess.search.mockReturnValue({
      ...supplied(hits),
      status: 'partial',
      limitations: ['search-result-limit', 'supplied-text-units-only'],
    });
    const result = await inspectTargetedSource(input);
    expect(sourceAccess.search).toHaveBeenCalledExactlyOnceWith(
      { query, work, maxResults: 5 },
      expect.any(AbortSignal),
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        binding,
        query,
        works: [work],
        searches: [
          {
            work,
            status: 'partial',
            limitations: ['search-result-limit', 'supplied-text-units-only'],
          },
        ],
        counts: {
          searchCalls: 1,
          seenWindows: 5,
          coveredWindows: 4,
          includedWindows: 1,
          omittedWindows: 4,
          windowLimitOmissions: 0,
          byteLimitOmissions: 0,
        },
      },
    });
    if (!result.ok) throw new Error(result.code);
    expect(result.value.windows).toEqual([newWindow]);
    expect(result.value.windows[0]).not.toBe(newWindow);
    result.value.windows[0]!.references[0]!.offset = 1;
    expect({ hits, delivered }).toEqual(before);
  });

  it('retains the whole hit when there is a one-unit gap in the delivered intervals', async () => {
    const hit = window(0, 70);
    const { input } = setup([hit], [window(0, 40), window(41, 70)]);
    const result = await inspectTargetedSource(input);
    expect(result).toMatchObject({
      ok: true,
      value: { windows: [hit], counts: { coveredWindows: 0 } },
    });
  });

  it('counts identical repeated hits as omissions and rejects conflicting receipt IDs', async () => {
    const hit = window(0, 70);
    const { input, sourceAccess } = setup([hit, structuredClone(hit)]);
    expect(await inspectTargetedSource(input)).toMatchObject({
      ok: true,
      value: {
        windows: [hit],
        counts: { seenWindows: 2, duplicateWindows: 1, omittedWindows: 1 },
      },
    });
    sourceAccess.search.mockReturnValue(
      supplied([hit, { ...hit, section: 'Conflicting locator' }]),
    );
    expect(await inspectTargetedSource(input)).toEqual({
      ok: false,
      code: 'invalid-source-result',
    });
  });

  it('keeps work version, source ID, and source text hash distinct for coverage', async () => {
    const hit = window(0, 70);
    const { input } = setup(
      [hit],
      [
        window(0, 40),
        { ...window(40, 70), work: 'arxiv:2608.12345v1' },
        { ...window(40, 70), sourceId: 'alternate-paper' },
        { ...window(40, 70), sourceTextSha256: hash('older text') },
      ],
    );
    const result = await inspectTargetedSource(input);
    expect(result).toMatchObject({
      ok: true,
      value: { windows: [hit], counts: { coveredWindows: 0 } },
    });
  });

  it('inspects at most three explicit works and keeps at most two new hits', async () => {
    const first = window(0, 20);
    const second = window(20, 40);
    const { input, sourceAccess } = setup();
    sourceAccess.search.mockImplementation((request) =>
      request.work === work
        ? supplied([first, second, window(40, 60)])
        : corpus.search({ ...request, query: 'result' }),
    );
    const works = [work, alternateWork, thirdWork];
    const result = await inspectTargetedSource({ ...input, works });
    expect(sourceAccess.search.mock.calls.map(([call]) => call)).toEqual(
      works.map((selected) => ({ query, work: selected, maxResults: 5 })),
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        works,
        windows: [first, second],
        counts: {
          searchCalls: 3,
          seenWindows: 5,
          coveredWindows: 0,
          includedWindows: 2,
          omittedWindows: 3,
          windowLimitOmissions: 3,
          byteLimitOmissions: 0,
        },
      },
    });
  });

  it('omits oversize windows whole and fits the UTF-8 JSON envelope including escapes', async () => {
    const text = '😀\n"\\'.repeat(2_000);
    const unicodeSource = createSourceCorpus([
      { work, sourceId, text, authorization: 'operator-selected' },
    ]);
    const big = unicodeSource.read({ sourceId, start: 0 }).window!;
    const small = unicodeSource.read({
      sourceId,
      start: 5,
      maxBytes: 900,
    }).window!;
    const { input } = setup();
    const sourceAccess = {
      metadata: unicodeSource.metadata,
      search: () => supplied([big, small]),
    };
    const maxBytes = 3_000;
    const result = await inspectTargetedSource({
      ...input,
      sourceAccess,
      maxBytes,
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        windows: [small],
        counts: { byteLimitOmissions: 1, omittedWindows: 1 },
      },
    });
    expect(
      Buffer.byteLength(JSON.stringify(result), 'utf8'),
    ).toBeLessThanOrEqual(maxBytes);
    const exact = Buffer.byteLength(JSON.stringify(result), 'utf8');
    const under = await inspectTargetedSource({
      ...input,
      sourceAccess,
      maxBytes: exact - 1,
    });
    expect(under).toMatchObject({
      ok: true,
      value: { windows: [], counts: { byteLimitOmissions: 2 } },
    });
    expect(await inspectTargetedSource({ ...input, maxBytes: 16 })).toEqual({
      ok: false,
      code: 'output-limit',
    });
  });

  it('retains bounded no-hit and no-absence limitations', async () => {
    const real = createSourceCorpus([
      {
        work,
        sourceId,
        text: 'A previously selected text.',
        authorization: 'operator-selected',
      },
    ]);
    const { input } = setup();
    const result = await inspectTargetedSource({
      ...input,
      sourceAccess: real,
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        windows: [],
        searches: [
          {
            work,
            status: 'complete',
            limitations: expect.arrayContaining(['no-lexical-hit']),
          },
        ],
        counts: { searchCalls: 1, seenWindows: 0, omittedWindows: 0 },
        limitations: expect.arrayContaining([
          'no-new-text-is-not-source-wide-absence',
        ]),
      },
    });
  });

  it('discards earlier hits and a delayed result when the caller binding changes during search', async () => {
    const hit = window(0, 60);
    const { input, sourceAccess } = setup([hit]);
    let release!: (value: SourceSearchResult) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const delayed = new Promise<SourceSearchResult>((resolve) => {
      release = resolve;
    });
    const search = vi
      .fn()
      .mockReturnValueOnce(supplied([hit]))
      .mockImplementationOnce(() => {
        entered();
        return delayed;
      });
    let current = binding;
    const result = inspectTargetedSource({
      ...input,
      works: [work, alternateWork, thirdWork],
      current: () => current,
      sourceAccess: { ...sourceAccess, search },
    });
    await started;
    current = { ...binding, scopeId: 'revoked-grant' };
    release(corpus.search({ query: 'result', work: alternateWork }));
    expect(await result).toEqual({ ok: false, code: 'stale-inspection' });
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('checks the binding again immediately before exposing a serialized result', async () => {
    const { input } = setup([window(0, 70)]);
    const current = vi.fn(() => binding);
    current
      .mockReturnValueOnce(binding)
      .mockReturnValueOnce(binding)
      .mockReturnValueOnce(binding);
    current.mockReturnValue({ ...binding, generation: binding.generation + 1 });
    expect(await inspectTargetedSource({ ...input, current })).toEqual({
      ok: false,
      code: 'stale-inspection',
    });
    expect(current).toHaveBeenCalledTimes(4);
  });

  it('rejects a work outside current metadata before making any search call', async () => {
    const { input, sourceAccess } = setup([window(0, 70)]);
    expect(
      await inspectTargetedSource({
        ...input,
        works: [work, 'arxiv:2608.12345v1'],
      }),
    ).toEqual({
      ok: false,
      code: 'work-outside-scope',
    });
    expect(sourceAccess.search).not.toHaveBeenCalled();
  });

  it.each([
    { sourceId: 'missing-source' },
    { work: alternateWork },
    { sourceTextSha256: hash('another version') },
    { start: 1 },
  ])(
    'rejects malformed or out-of-scope hits (%o) without releasing retained text',
    async (change) => {
      const hit = window(0, 70);
      const { input } = setup([window(80, 120), { ...hit, ...change }]);
      expect(await inspectTargetedSource(input)).toEqual({
        ok: false,
        code: 'invalid-source-result',
      });
    },
  );

  it('rejects non-scalar text and inconsistent UTF-16 delivered intervals', async () => {
    const { input, sourceAccess } = setup();
    for (const delivered of [
      { ...window(0, 2), text: '\ud800a' },
      { ...window(0, 1), text: '😀' },
    ]) {
      expect(
        await inspectTargetedSource({
          ...input,
          deliveredWindows: [delivered],
        }),
      ).toEqual({
        ok: false,
        code: 'invalid-delivered-window',
      });
    }
    expect(sourceAccess.search).not.toHaveBeenCalled();
  });

  it.each([
    '  ',
    'a'.repeat(301),
    Array(33).fill('word').join(' '),
    'clause\u0000',
  ])(
    'rejects malformed literal queries (%s) before metadata or search',
    async (badQuery) => {
      const { input, sourceAccess } = setup();
      expect(
        await inspectTargetedSource({ ...input, query: badQuery }),
      ).toEqual({
        ok: false,
        code: 'invalid-input',
      });
      expect(sourceAccess.metadata).not.toHaveBeenCalled();
      expect(sourceAccess.search).not.toHaveBeenCalled();
    },
  );

  it('passes the literal clause through verbatim at the lexical query limit', async () => {
    const { input, sourceAccess } = setup();
    const literal = ` ${Array(31).fill('α').join(' ')} 𝛼! ${' '.repeat(233)}`;
    expect(literal).toHaveLength(300);
    expect(
      await inspectTargetedSource({ ...input, query: literal }),
    ).toMatchObject({
      ok: true,
      value: { query: literal },
    });
    expect(sourceAccess.search).toHaveBeenCalledExactlyOnceWith(
      { query: literal, work, maxResults: 5 },
      expect.any(AbortSignal),
    );
  });

  it('rejects missing binding scope, duplicate works, too many works, and a cap above the hard limit', async () => {
    const { input, sourceAccess } = setup();
    for (const change of [
      { binding: { ...binding, scopeId: '' } },
      { works: [] },
      { works: [work, work] },
      { works: [work, alternateWork, thirdWork, 'doi:10.1234/fourth'] },
    ]) {
      expect(await inspectTargetedSource({ ...input, ...change })).toEqual({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(
      await inspectTargetedSource({ ...input, maxBytes: 196_001 }),
    ).toEqual({
      ok: false,
      code: 'invalid-limits',
    });
    expect(sourceAccess.search).not.toHaveBeenCalled();
  });

  it('returns only a static error if the source port rejects', async () => {
    const { input, sourceAccess } = setup();
    sourceAccess.search.mockImplementation(() => {
      throw new Error('Private data in provider failure');
    });
    expect(await inspectTargetedSource(input)).toEqual({
      ok: false,
      code: 'source-error',
    });
  });

  it('validates source receipts even if the port adds an unrelated status field', async () => {
    const { input, sourceAccess } = setup();
    sourceAccess.search.mockReturnValue({
      ...supplied([{ ...window(0, 70), work: alternateWork }]),
      ...{ ok: false, private: 'not a review receipt' },
    });
    expect(await inspectTargetedSource(input)).toEqual({
      ok: false,
      code: 'invalid-source-result',
    });
  });

  it('returns a static timeout even when the source port ignores its signal', async () => {
    const { input, sourceAccess } = setup([window(0, 70)]);
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const completed = vi.fn();
    const search = vi
      .fn()
      .mockReturnValueOnce(supplied([window(0, 40)]))
      .mockImplementationOnce(() => {
        entered();
        return new Promise<SourceSearchResult>(() => {});
      });
    vi.useFakeTimers();
    try {
      const pending = inspectTargetedSource({
        ...input,
        works: [work, alternateWork],
        sourceAccess: { ...sourceAccess, search },
      });
      void pending.then(completed);
      await started;
      await vi.advanceTimersByTimeAsync(9_999);
      expect(completed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toEqual({ ok: false, code: 'source-timeout' });
      expect(search).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
