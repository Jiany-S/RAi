import { z } from 'zod';
import { supportInputSha256 } from '../support/index.js';
import type { SupportJudge, SupportResult } from '../support/index.js';

const key = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[^\s,{}()[\]"#%'=\\~\x00-\x1f]+$/);
const candidateSchema = z.strictObject({
  key,
  file: z.string().min(1).max(500),
  title: z.string().max(4096),
  abstract: z.string().max(16000).nullable(),
});
const inputSchema = z.strictObject({
  sentence: z.string().min(1).max(8000),
  current: candidateSchema,
  candidates: z.array(candidateSchema).max(1000),
});
export type SwapCandidate = z.infer<typeof candidateSchema>;
export type SwapInput = z.infer<typeof inputSchema>;
export interface RankedCandidate {
  candidate: SwapCandidate;
  score: number;
}
export const SWAP_POLICY = {
  version: 'citation-swap@1',
  k1: 1.2,
  b: 0.75,
  shortlist: 5,
} as const;
const tokenize = (text: string) =>
  text
    .replaceAll('[CITATION]', ' ')
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.filter((t) => t.length > 1) ?? [];

/** Pure BM25 baseline over other entries in the same bibliography. */
export function rankSwapCandidates(raw: SwapInput): RankedCandidate[] {
  const checked = inputSchema.safeParse(raw);
  if (
    !checked.success ||
    !checked.data.sentence.trim() ||
    Buffer.byteLength(JSON.stringify(checked.data), 'utf8') > 4 * 1024 * 1024
  )
    throw new Error('INVALID_SWAP_INPUT');
  const { sentence, current, candidates } = checked.data;
  const eligible = candidates.filter(
    (c) => c.file === current.file && c.key !== current.key,
  );
  const seen = new Set<string>();
  for (const candidate of eligible) {
    if (seen.has(candidate.key)) throw new Error('AMBIGUOUS_SWAP_KEY');
    seen.add(candidate.key);
  }
  if (!eligible.length) return [];
  const terms = [...new Set(tokenize(sentence))];
  const documents = eligible.map((candidate) => {
    const words = tokenize(candidate.title + '\n' + (candidate.abstract ?? ''));
    const frequencies = new Map<string, number>();
    for (const word of words)
      frequencies.set(word, (frequencies.get(word) ?? 0) + 1);
    return { candidate, length: words.length, frequencies };
  });
  const meanLength =
    documents.reduce((sum, d) => sum + d.length, 0) / documents.length || 1;
  const dfs = new Map(
    terms.map((term) => [
      term,
      documents.filter((d) => d.frequencies.has(term)).length,
    ]),
  );
  return documents
    .map((d) => ({
      candidate: d.candidate,
      score: terms.reduce((sum, term) => {
        const tf = d.frequencies.get(term) ?? 0;
        if (!tf) return sum;
        const df = dfs.get(term)!;
        const idf = Math.log(1 + (documents.length - df + 0.5) / (df + 0.5));
        return (
          sum +
          (idf * (tf * (SWAP_POLICY.k1 + 1))) /
            (tf +
              SWAP_POLICY.k1 *
                (1 - SWAP_POLICY.b + (SWAP_POLICY.b * d.length) / meanLength))
        );
      }, 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.candidate.key < b.candidate.key
          ? -1
          : a.candidate.key > b.candidate.key
            ? 1
            : 0),
    );
}
export interface SwapAssessment {
  key: string;
  score: number;
  support: SupportResult;
}
type Reason =
  | 'invalid-input'
  | 'current-not-unsupported'
  | 'stale-current-evidence'
  | 'no-candidates'
  | 'no-supported-candidate'
  | 'cancelled'
  | 'timeout'
  | 'judge-unavailable';
export type SwapResult =
  | {
      status: 'proposed';
      policyVersion: typeof SWAP_POLICY.version;
      file: string;
      fromKey: string;
      proposedFix: { action: 'replace-key'; key: string };
      bm25OnlyKey: string;
      assessments: SwapAssessment[];
    }
  | {
      status: 'no-swap';
      reason: Reason;
      bm25OnlyKey: string | null;
      assessments: SwapAssessment[];
    };

/** Advisory proposal only. The caller supplies its existing shared-budget judge. */
export async function proposeCitationSwap(
  raw: SwapInput,
  currentSupport: SupportResult,
  judge: SupportJudge,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<SwapResult> {
  const assessments: SwapAssessment[] = [];
  let baseline: string | null = null;
  const fail = (reason: Reason): SwapResult => ({
    status: 'no-swap',
    reason,
    bm25OnlyKey: baseline,
    assessments,
  });
  if (options.signal?.aborted) return fail('cancelled');
  const timeout = options.timeoutMs ?? 300000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000)
    return fail('invalid-input');
  let ranked: RankedCandidate[];
  let input: SwapInput;
  try {
    input = inputSchema.parse(raw);
    ranked = rankSwapCandidates(input);
  } catch {
    return fail('invalid-input');
  }
  // A failed or insufficient-evidence judgment never initiates a swap.
  if (
    currentSupport.status !== 'judged' ||
    currentSupport.answer.label !== 'unsupported'
  )
    return fail('current-not-unsupported');
  if (
    currentSupport.inputSha256 !==
    supportInputSha256({
      sentence: input.sentence,
      abstract: input.current.abstract,
    })
  )
    return fail('stale-current-evidence');
  baseline = ranked[0]?.candidate.key ?? null;
  if (!ranked.length) return fail('no-candidates');
  const signal = AbortSignal.any([
    ...(options.signal ? [options.signal] : []),
    AbortSignal.timeout(timeout),
  ]);
  let abort!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('SWAP_STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    for (const { candidate, score } of ranked.slice(0, SWAP_POLICY.shortlist)) {
      signal.throwIfAborted();
      const support = await Promise.race([
        stopped,
        Promise.resolve().then(() => {
          signal.throwIfAborted();
          return judge.judge(
            { sentence: input.sentence, abstract: candidate.abstract },
            { signal },
          );
        }),
      ]);
      signal.throwIfAborted();
      // Do not accept a result for another candidate or stale text from a cache.
      if (
        support.status === 'judged' &&
        support.inputSha256 !==
          supportInputSha256({
            sentence: input.sentence,
            abstract: candidate.abstract,
          })
      )
        return fail('judge-unavailable');
      assessments.push({ key: candidate.key, score, support });
      if (
        support.status === 'not-judged' &&
        ['budget-exhausted', 'cancelled', 'timeout'].includes(support.reason)
      )
        break;
    }
    const supported = assessments.find(
      (a) =>
        a.support.status === 'judged' && a.support.answer.label === 'supported',
    );
    if (!supported) return fail('no-supported-candidate');
    return {
      status: 'proposed',
      policyVersion: SWAP_POLICY.version,
      file: input.current.file,
      fromKey: input.current.key,
      proposedFix: { action: 'replace-key', key: supported.key },
      bm25OnlyKey: baseline!,
      assessments,
    };
  } catch {
    return fail(
      options.signal?.aborted
        ? 'cancelled'
        : signal.aborted
          ? 'timeout'
          : 'judge-unavailable',
    );
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
