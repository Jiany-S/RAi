/** Offline manual-relay assistance, not an MCP deployment or semantic verifier.
 * Example: pnpm exec tsx scripts/citation-review-study-tools.ts
 *   --input results/study/datasets/dev_a/reviewer_packet.json
 *   --out results/study/datasets/dev_a/tool_packet.json
 * Optional --requests results/study/datasets/dev_a/tool_requests.json executes only
 * those bounded requests instead of the frozen default search + ledger policy.
 * Only reviewer inputs are read. Never point this script at evaluator/gold data.
 */
import { createHash } from 'node:crypto';
import { open, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { ResolvedRecord } from '../src/connectors/resolver.js';
import { normalizeText } from '../src/references/match/index.js';
import {
  createSnapshotSearch,
  snapshotDiscoveryConfig,
  SNAPSHOT_QUERY_MAX_CHARS,
  SNAPSHOT_QUERY_MAX_TOKENS,
} from '../evals/runners/citation-review-search.js';

export const STUDY_TOOLS_VERSION = 'rai-passage-study-tools@1';
export const STUDY_LIMITS = {
  cases: 64,
  contextBytes: 8000,
  passageBytes: 16000,
  inputBytes: 512000,
  requestFileBytes: 256000,
  requests: 128,
  sentencesPerField: 512,
  cuesPerField: 512,
  resultBytes: 128000,
  outputBytes: 2000000,
} as const;
const hash = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const size = (value: unknown) => {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string'
      ? Buffer.byteLength(serialized, 'utf8')
      : fail('INVALID_INPUT');
  } catch {
    return fail('INVALID_INPUT');
  }
};
const text = (maxBytes: number) =>
  z
    .string()
    .min(1)
    .max(maxBytes)
    .refine((value) => {
      for (const character of value) {
        const point = character.codePointAt(0)!;
        if (point >= 0xd800 && point <= 0xdfff) return false;
      }
      return true;
    })
    .refine((value) => Buffer.byteLength(value, 'utf8') <= maxBytes);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u);
const casesSchema = z
  .array(
    z.strictObject({
      id,
      citationContext: text(STUDY_LIMITS.contextBytes),
      citedPassage: text(STUDY_LIMITS.passageBytes),
    }),
  )
  .min(1)
  .max(STUDY_LIMITS.cases);
type StudyCase = z.infer<typeof casesSchema>[number];
const field = z.enum(['citationContext', 'citedPassage']);
export const studyRequestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('search'),
    caseId: id,
    query: z.string().max(SNAPSHOT_QUERY_MAX_CHARS),
  }),
  z.strictObject({
    operation: z.literal('ledger'),
    caseId: id,
    includeCues: z.boolean().default(true),
  }),
  z.strictObject({
    operation: z.literal('verify'),
    caseId: id,
    field,
    sha256: z.string().regex(/^[0-9a-f]{64}$/u),
    start: z.int().nonnegative(),
    end: z.int().nonnegative(),
    quote: text(STUDY_LIMITS.passageBytes),
  }),
]);
export type StudyRequest = z.input<typeof studyRequestSchema>;
export type StudyErrorCode =
  | 'INVALID_INPUT'
  | 'UNKNOWN_CASE'
  | 'QUERY_LIMIT'
  | 'LEDGER_LIMIT'
  | 'RESULT_LIMIT'
  | 'INPUT_LIMIT'
  | 'OUTPUT_LIMIT'
  | 'UNSAFE_PATH'
  | 'IO_FAILED';
export class StudyToolError extends Error {
  constructor(readonly code: StudyErrorCode) {
    super(code);
  }
}
const fail = (code: StudyErrorCode): never => {
  throw new StudyToolError(code);
};
const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const result = schema.safeParse(value);
  return result.success ? result.data : fail('INVALID_INPUT');
};

/** A deliberately simple punctuation heuristic; spans partition the original
 * UTF-16 string, including all whitespace. No rewriting or linguistic claim. */
function sentences(value: string) {
  const spans: { start: number; end: number; text: string }[] = [];
  let start = 0;
  const add = (end: number) => {
    if (spans.length >= STUDY_LIMITS.sentencesPerField) fail('LEDGER_LIMIT');
    spans.push({ start, end, text: value.slice(start, end) });
    start = end;
  };
  for (const match of value.matchAll(/[.!?]+["'’”)\]]*(?:\s+|$)/gu))
    add(match.index + match[0].length);
  if (start < value.length) add(value.length);
  return spans;
}
function lexicalCues(value: string, spans: ReturnType<typeof sentences>) {
  const cues: {
    kind: 'number' | 'negation';
    start: number;
    end: number;
    text: string;
    sentenceIndex: number;
    unit: 'percent' | null;
  }[] = [];
  const patterns = [
    ['number', /[+-]?\d+(?:[.,]\d+)*(?:[eE][+-]?\d+)?(?:\\?%|\b)/gu],
    ['negation', /\b(?:no|not|never|without|cannot|neither|nor)\b|n['’]t\b/giu],
  ] as const;
  for (const [kind, pattern] of patterns)
    for (const match of value.matchAll(pattern)) {
      if (cues.length >= STUDY_LIMITS.cuesPerField) fail('LEDGER_LIMIT');
      cues.push({
        kind,
        start: match.index,
        end: match.index + match[0].length,
        text: match[0],
        sentenceIndex: spans.findIndex(
          (span) => span.start <= match.index && span.end > match.index,
        ),
        unit: kind === 'number' && match[0].endsWith('%') ? 'percent' : null,
      });
    }
  return cues.sort((left, right) => left.start - right.start);
}

export const STUDY_DEFAULT_POLICY = {
  version: 'context-prefix-search-and-ledger@1',
  caseSelection: 'all input cases, in frozen input order',
  query:
    'normalizeText(citationContext), first 48 space-separated tokens, then first 300 UTF-16 code units; trim terminal high surrogate and whitespace',
  operations: ['search', 'ledger'],
  includeCues: true,
} as const;
function defaultQuery(value: string) {
  return normalizeText(value)
    .split(' ')
    .slice(0, SNAPSHOT_QUERY_MAX_TOKENS)
    .join(' ')
    .slice(0, SNAPSHOT_QUERY_MAX_CHARS)
    .replace(/[\uD800-\uDBFF]$/u, '')
    .trim();
}

/** Pure, case-scoped closed corpus. Search indexes only the supplied passage;
 * synthetic metadata is not a bibliographic identity or external verification. */
export function createStudyTools(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > STUDY_LIMITS.cases)
    fail('INVALID_INPUT');
  const cases = parse(casesSchema, raw);
  if (size(cases) > STUDY_LIMITS.inputBytes) fail('INPUT_LIMIT');
  if (new Set(cases.map((item) => item.id)).size !== cases.length)
    fail('INVALID_INPUT');
  const corpusSha256 = hash(JSON.stringify(cases));
  const indexed = new Map(
    cases.map((item, index) => {
      const record: ResolvedRecord = {
        title: '',
        abstract: item.citedPassage,
        authors: [],
        year: null,
        venue: null,
        type: 'synthetic-supplied-passage',
        doi: null,
        arxivId: null,
        source: 'offline-study-fixture',
        sourceUrl: 'urn:rai-study-passage:' + hash(item.citedPassage),
        retrievedAt: '1970-01-01T00:00:00Z', // Synthetic, never a retrieval claim.
      };
      return [item.id, { item, index, search: createSnapshotSearch([record]) }];
    }),
  );
  function execute(rawRequest: unknown) {
    const request = parse(studyRequestSchema, rawRequest);
    const entry = indexed.get(request.caseId) ?? fail('UNKNOWN_CASE');
    const { item, index } = entry;
    const binding = {
      caseId: item.id,
      corpusSha256,
      citationContextSha256: hash(item.citationContext),
      citedPassageSha256: hash(item.citedPassage),
    };
    const locate = (
      key: keyof Pick<StudyCase, 'citationContext' | 'citedPassage'>,
    ) =>
      ({
        source: 'reviewer_packet.json',
        pointer: '/' + index + '/' + key,
        offsets: 'UTF-16 code units; end exclusive',
      }) as const;
    let result: object;
    if (request.operation === 'search') {
      let found: ResolvedRecord[];
      try {
        found = entry.search(request.query);
      } catch {
        return fail('QUERY_LIMIT');
      }
      result = {
        ...binding,
        operation: request.operation,
        discovery: snapshotDiscoveryConfig,
        scope: 'this case supplied passage only; lexical ranking, not support',
        matches: found.map(() => ({
          id: 'passage_' + hash(item.citedPassage),
          identity: 'synthetic-passage-id; bibliographic identity not verified',
          locator: locate('citedPassage'),
          sha256: hash(item.citedPassage),
          text: item.citedPassage,
        })),
        fullPassageAccess: { operation: 'ledger', caseId: item.id },
      };
    } else if (request.operation === 'ledger') {
      const ledger = (key: 'citationContext' | 'citedPassage') => {
        const spans = sentences(item[key]);
        return {
          locator: locate(key),
          sha256: hash(item[key]),
          text: item[key],
          sentences: spans,
          ...(request.includeCues
            ? { lexicalCues: lexicalCues(item[key], spans) }
            : {}),
        };
      };
      result = {
        ...binding,
        operation: request.operation,
        segmentation:
          'punctuation-boundary heuristic; all original text retained',
        cuePolicy:
          'Literal ASCII numbers (including scientific notation and % or \\%) and listed English negation tokens only; sentenceIndex selects exact contextual sentence. No numeric conversion. Neither differences nor absence imply semantic agreement/disagreement.',
        citationContext: ledger('citationContext'),
        citedPassage: ledger('citedPassage'),
      };
    } else {
      const value = item[request.field];
      const reason =
        hash(value) !== request.sha256
          ? 'HASH_MISMATCH'
          : request.start >= request.end || request.end > value.length
            ? 'SPAN_OUT_OF_RANGE'
            : value.slice(request.start, request.end) !== request.quote
              ? 'QUOTE_MISMATCH'
              : null;
      result = {
        ...binding,
        operation: request.operation,
        locator: locate(request.field),
        start: request.start,
        end: request.end,
        exact: reason === null,
        reason,
        meaning:
          'Exact UTF-8 text hash and UTF-16 substring only; no semantic verdict',
      };
    }
    if (size(result) > STUDY_LIMITS.resultBytes) fail('RESULT_LIMIT');
    return result;
  }
  return {
    corpusSha256,
    caseIds: cases.map((item) => item.id),
    defaultRequests: (): StudyRequest[] =>
      cases.flatMap((item) => [
        {
          operation: 'search',
          caseId: item.id,
          query: defaultQuery(item.citationContext),
        },
        { operation: 'ledger', caseId: item.id, includeCues: true },
      ]),
    execute,
  };
}

export function buildStudyToolPacket(raw: unknown, requests?: unknown) {
  const tools = createStudyTools(raw);
  const issued =
    requests === undefined
      ? tools.defaultRequests()
      : parse(
          z.strictObject({
            schemaVersion: z.literal('rai-study-requests@1'),
            requests: z
              .array(studyRequestSchema)
              .min(1)
              .max(STUDY_LIMITS.requests),
          }),
          requests,
        ).requests;
  if (requests !== undefined && size(issued) > STUDY_LIMITS.requestFileBytes)
    fail('INPUT_LIMIT');
  const packet = {
    schemaVersion: STUDY_TOOLS_VERSION,
    mode: 'offline manual/attached tool-output assistance',
    limitations: [
      'Same supplied claim/passage text only; no outside evidence, gold, model or provider calls.',
      'Synthetic passage IDs do not verify bibliographic identity. Search misses do not establish absent support.',
      'Quotes, offsets and lexical cues do not establish semantic support, citation approval or whole-paper review.',
      'This packet is not native ChatGPT MCP deployment or a full-plugin benchmark.',
    ],
    corpusSha256: tools.corpusSha256,
    caseIds: tools.caseIds,
    limits: STUDY_LIMITS,
    policy:
      requests === undefined
        ? STUDY_DEFAULT_POLICY
        : { version: 'explicit-requests@1' },
    requestsSha256: hash(JSON.stringify(issued)),
    interactions: issued.map((request) => {
      try {
        return {
          request,
          status: 'ok' as const,
          result: tools.execute(request),
        };
      } catch (error) {
        // Explicit manual requests retain executed domain failures. Defaults fail
        // closed so a supposedly complete precomputed packet never hides a ledger.
        if (requests === undefined || !(error instanceof StudyToolError))
          throw error;
        return {
          request,
          status: 'error' as const,
          result: { code: error.code, corpusSha256: tools.corpusSha256 },
        };
      }
    }),
  };
  if (size(packet) > STUDY_LIMITS.outputBytes) fail('OUTPUT_LIMIT');
  return packet;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const resultsRoot = resolve(root, 'results');
function inside(base: string, path: string) {
  const part = relative(base, path);
  return (
    part !== '' &&
    !isAbsolute(part) &&
    part !== '..' &&
    !part.startsWith('..' + (process.platform === 'win32' ? '\\' : '/'))
  );
}
async function approvedPath(path: string, basename: string, writing = false) {
  const absolute = resolve(root, path);
  if (
    !inside(resultsRoot, absolute) ||
    absolute.split(/[\\/]/u).at(-1) !== basename
  )
    fail('UNSAFE_PATH');
  const actualRoot = await realpath(resultsRoot);
  const actual = await realpath(writing ? dirname(absolute) : absolute);
  if (
    relative(resultsRoot, actualRoot) !== '' ||
    relative(writing ? dirname(absolute) : absolute, actual) !== '' ||
    !inside(actualRoot, actual)
  )
    fail('UNSAFE_PATH');
  // Refuse an existing output symlink as well as symlinked parent escapes.
  if (writing) {
    try {
      if (!inside(actualRoot, await realpath(absolute))) fail('UNSAFE_PATH');
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ))
        throw error;
    }
  }
  return absolute;
}
async function readJson(path: string, limit: number) {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(limit + 1);
    let count = 0;
    while (count < buffer.length) {
      const result = await handle.read(
        buffer,
        count,
        buffer.length - count,
        null,
      );
      if (!result.bytesRead) break;
      count += result.bytesRead;
    }
    if (count > limit) fail('INPUT_LIMIT');
    try {
      const raw = buffer.subarray(0, count);
      return {
        value: JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(raw),
        ) as unknown,
        sha256: hash(raw),
      };
    } catch {
      return fail('INVALID_INPUT');
    }
  } finally {
    await handle.close();
  }
}
async function runCli(argv: string[]) {
  if (argv.length !== 4 && argv.length !== 6) fail('INVALID_INPUT');
  const options = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index]!;
    if (!['--input', '--out', '--requests'].includes(name) || options.has(name))
      fail('INVALID_INPUT');
    options.set(name, argv[index + 1]!);
  }
  const input = await approvedPath(
    options.get('--input') ?? fail('INVALID_INPUT'),
    'reviewer_packet.json',
  );
  const output = await approvedPath(
    options.get('--out') ?? fail('INVALID_INPUT'),
    'tool_packet.json',
    true,
  );
  const requested = options.get('--requests');
  const requestPath = requested
    ? await approvedPath(requested, 'tool_requests.json')
    : undefined;
  if (
    dirname(output) !== dirname(input) ||
    (requestPath && dirname(requestPath) !== dirname(input))
  )
    fail('UNSAFE_PATH');
  const source = await readJson(input, STUDY_LIMITS.inputBytes);
  const requestSource = requestPath
    ? await readJson(requestPath, STUDY_LIMITS.requestFileBytes)
    : undefined;
  const packet = buildStudyToolPacket(source.value, requestSource?.value);
  const serialized =
    JSON.stringify({
      ...packet,
      inputSha256: source.sha256,
      ...(requestSource ? { requestFileSha256: requestSource.sha256 } : {}),
    }) + '\n';
  if (Buffer.byteLength(serialized, 'utf8') > STUDY_LIMITS.outputBytes)
    fail('OUTPUT_LIMIT');
  await writeFile(output, serialized, { encoding: 'utf8', flag: 'wx' });
  return {
    schemaVersion: STUDY_TOOLS_VERSION,
    cases: packet.caseIds.length,
    requests: packet.interactions.length,
    errors: packet.interactions.filter((item) => item.status === 'error')
      .length,
    sha256: hash(serialized),
    bytes: Buffer.byteLength(serialized, 'utf8'),
  };
}
export async function studyToolsCli(argv: string[]) {
  try {
    return await runCli(argv);
  } catch (error) {
    throw error instanceof StudyToolError
      ? error
      : new StudyToolError('IO_FAILED');
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  studyToolsCli(process.argv.slice(2)).then(
    (summary) => process.stdout.write(JSON.stringify(summary) + '\n'),
    (error: unknown) => {
      process.stderr.write(
        (error instanceof StudyToolError ? error.code : 'IO_FAILED') + '\n',
      );
      process.exitCode = 1;
    },
  );
}
