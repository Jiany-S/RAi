import { describe, expect, it, vi } from 'vitest';
import {
  proposeCitationSwap,
  rankSwapCandidates,
} from '../../../src/references/repair/index.js';
import type {
  SwapCandidate,
  SwapInput,
} from '../../../src/references/repair/index.js';
import {
  supportInputSha256,
  SUPPORT_PROMPT_VERSION,
  createSupportJudge,
} from '../../../src/references/support/index.js';
import type {
  SupportInput,
  SupportJudge,
  SupportResult,
  SupportAnswer,
} from '../../../src/references/support/index.js';
const current: SwapCandidate = {
  key: 'wrong',
  file: 'refs.bib',
  title: 'Unrelated methods',
  abstract: 'An unrelated synthetic abstract.',
};
const input: SwapInput = {
  sentence: 'A graph method improves accuracy [CITATION].',
  current,
  candidates: [
    {
      key: 'first',
      file: 'refs.bib',
      title: 'Graph method improves accuracy',
      abstract: 'Graph method improves accuracy is false.',
    },
    {
      key: 'second',
      file: 'refs.bib',
      title: 'Graph learning',
      abstract: 'A graph method improves accuracy.',
    },
    {
      key: 'other-file',
      file: 'other.bib',
      title: 'Graph method accuracy',
      abstract: 'A graph method improves accuracy.',
    },
    current,
  ],
};
function judged(
  input: SupportInput,
  label: SupportAnswer['label'],
): SupportResult {
  return {
    status: 'judged',
    scope: 'abstract-only',
    promptVersion: SUPPORT_PROMPT_VERSION,
    inputSha256: supportInputSha256(input),
    answer: {
      label,
      explanation: 'Synthetic judge fixture.',
      sentenceQuotes: [{ start: 0, end: 1, text: input.sentence.slice(0, 1) }],
      abstractQuotes: input.abstract
        ? [{ start: 0, end: 1, text: input.abstract.slice(0, 1) }]
        : [],
    },
  };
}
const original = (value = input) =>
  judged(
    { sentence: value.sentence, abstract: value.current.abstract },
    'unsupported',
  );
describe('reference-check/repair', () => {
  it('composes with the actual quote-validating support judge using synthetic completions', async () => {
    const complete = vi.fn(
      async (request: { messages: { content: string }[] }) => {
        const data = JSON.parse(request.messages[0]!.content) as SupportInput;
        const result = judged(
          data,
          data.abstract === input.candidates[1]!.abstract
            ? 'supported'
            : 'unsupported',
        );
        if (result.status !== 'judged') throw new Error('SYNTHETIC_FIXTURE');
        return {
          status: 'completed' as const,
          text: JSON.stringify(result.answer),
          model: 'synthetic-mid',
          usd: 0,
          usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
        };
      },
    );
    const judge = createSupportJudge({ complete });
    const currentJudgment = await judge.judge({
      sentence: input.sentence,
      abstract: current.abstract,
    });
    expect(
      await proposeCitationSwap(input, currentJudgment, judge),
    ).toMatchObject({
      status: 'proposed',
      proposedFix: { key: 'second' },
      bm25OnlyKey: 'first',
    });
    expect(complete).toHaveBeenCalledTimes(3);
  });
  it('matches a hand-computed BM25 value and an absent term score', () => {
    const data = {
      ...input,
      sentence: 'graph',
      candidates: [
        { ...current, key: 'one', title: 'graph', abstract: null },
        { ...current, key: 'two', title: 'dog', abstract: null },
      ],
    };
    const result = rankSwapCandidates(data);
    expect(result[0]?.score).toBeCloseTo(Math.log(2), 12);
    expect(result[1]?.score).toBe(0);
  });
  it('ranks same-bibliography alternatives and preserves the BM25-only baseline', async () => {
    const ranked = rankSwapCandidates(input);
    expect(ranked.map((r) => r.candidate.key)).toEqual(['first', 'second']);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
    const judge = vi.fn<SupportJudge['judge']>(async (data) =>
      judged(
        data,
        data.abstract === input.candidates[1]!.abstract
          ? 'supported'
          : 'unsupported',
      ),
    );
    const before = JSON.stringify(input);
    expect(
      await proposeCitationSwap(input, original(), { judge }),
    ).toMatchObject({
      status: 'proposed',
      file: 'refs.bib',
      fromKey: 'wrong',
      bm25OnlyKey: 'first',
      proposedFix: { action: 'replace-key', key: 'second' },
    });
    expect(judge).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(input)).toBe(before);
  });
  it('breaks exact BM25 ties by key, independent of input order', () => {
    const a = {
      ...input,
      current,
      candidates: ['z', 'a'].map((key) => ({ ...input.candidates[0]!, key })),
    };
    expect(rankSwapCandidates(a).map((r) => r.candidate.key)).toEqual([
      'a',
      'z',
    ]);
    expect(
      rankSwapCandidates({ ...a, candidates: [...a.candidates].reverse() }),
    ).toEqual(rankSwapCandidates(a));
  });
  it('judges only the top five, even when a sixth candidate would be supported', async () => {
    const data = {
      ...input,
      candidates: Array.from({ length: 7 }, (_, n) => ({
        ...input.candidates[0]!,
        key: 'candidate' + n,
      })),
    };
    const judge = vi.fn<SupportJudge['judge']>(async (data) =>
      judged(data, 'unsupported'),
    );
    const result = await proposeCitationSwap(data, original(data), { judge });
    expect(result).toMatchObject({
      status: 'no-swap',
      reason: 'no-supported-candidate',
    });
    expect(result.assessments.map((a) => a.key)).toEqual([
      'candidate0',
      'candidate1',
      'candidate2',
      'candidate3',
      'candidate4',
    ]);
    expect(judge).toHaveBeenCalledTimes(5);
  });
  it.each(['supported', 'partially-supported', 'not-enough-evidence'] as const)(
    'does not initiate a swap for %s',
    async (label) => {
      const judge = vi.fn<SupportJudge['judge']>();
      expect(
        await proposeCitationSwap(
          input,
          judged(
            { sentence: input.sentence, abstract: current.abstract },
            label,
          ),
          { judge },
        ),
      ).toMatchObject({ status: 'no-swap', reason: 'current-not-unsupported' });
      expect(judge).not.toHaveBeenCalled();
    },
  );
  it('rejects stale current or candidate evidence', async () => {
    const judge = vi.fn<SupportJudge['judge']>(async () =>
      judged({ sentence: 'different', abstract: 'other' }, 'supported'),
    );
    expect(
      await proposeCitationSwap(
        { ...input, sentence: 'Changed claim.' },
        original(),
        { judge },
      ),
    ).toMatchObject({ reason: 'stale-current-evidence' });
    expect(judge).not.toHaveBeenCalled();
    expect(
      await proposeCitationSwap(input, original(), { judge }),
    ).toMatchObject({ reason: 'judge-unavailable' });
  });
  it('stops after budget exhaustion and never calls a sixth or new-budget judge', async () => {
    const judge = vi.fn<SupportJudge['judge']>(async () => ({
      status: 'not-judged',
      scope: 'abstract-only',
      reason: 'budget-exhausted',
    }));
    expect(
      await proposeCitationSwap(input, original(), { judge }),
    ).toMatchObject({ status: 'no-swap' });
    expect(judge).toHaveBeenCalledTimes(1);
  });
  it('never treats partial support or unavailable abstracts as a supported repair', async () => {
    const judge = vi.fn<SupportJudge['judge']>(async (data) =>
      data.abstract
        ? judged(data, 'partially-supported')
        : {
            status: 'not-judged',
            scope: 'abstract-only',
            reason: 'abstract-unavailable',
          },
    );
    const data = {
      ...input,
      candidates: [
        input.candidates[0]!,
        { ...input.candidates[1]!, abstract: null },
      ],
    };
    expect(
      await proposeCitationSwap(data, original(data), { judge }),
    ).toMatchObject({ status: 'no-swap', reason: 'no-supported-candidate' });
  });
  it('rejects ambiguous keys and oversized candidate collections before inference', async () => {
    const judge = vi.fn<SupportJudge['judge']>();
    for (const candidates of [
      [input.candidates[0]!, input.candidates[0]!],
      Array.from({ length: 1001 }, () => input.candidates[0]!),
    ])
      expect(
        await proposeCitationSwap({ ...input, candidates }, original(), {
          judge,
        }),
      ).toMatchObject({ reason: 'invalid-input' });
    expect(judge).not.toHaveBeenCalled();
  });
  it('bounds an uncooperative judge and cancellation', async () => {
    const judge = vi.fn<SupportJudge['judge']>(
      async () => new Promise(() => {}),
    );
    expect(
      await proposeCitationSwap(
        input,
        original(),
        { judge },
        { signal: AbortSignal.abort() },
      ),
    ).toMatchObject({ reason: 'cancelled' });
    expect(judge).not.toHaveBeenCalled();
    expect(
      await proposeCitationSwap(
        input,
        original(),
        { judge },
        { timeoutMs: 20 },
      ),
    ).toMatchObject({ reason: 'timeout' });
  });
});
