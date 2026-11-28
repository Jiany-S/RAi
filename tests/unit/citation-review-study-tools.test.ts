import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import {
  buildStudyToolPacket,
  createStudyTools,
  STUDY_DEFAULT_POLICY,
  STUDY_LIMITS,
  studyToolsCli,
} from '../../scripts/citation-review-study-tools.js';
import { createSnapshotSearch } from '../../evals/runners/citation-review-search.js';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';

const sha = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const one = (
  citationContext = 'Seeds increased 25\\%.',
  citedPassage = 'Seeds increased 25\\%.',
) => [{ id: 'case_a', citationContext, citedPassage }];
interface Span {
  start: number;
  end: number;
  text: string;
}
interface FieldLedger {
  text: string;
  sha256: string;
  locator: { pointer: string; offsets: string };
  sentences: Span[];
  lexicalCues: (Span & {
    kind: string;
    unit: string | null;
    sentenceIndex: number;
  })[];
}
interface Ledger {
  citationContext: FieldLedger;
  citedPassage: FieldLedger;
}
const ledger = (tools: ReturnType<typeof createStudyTools>) =>
  tools.execute({ operation: 'ledger', caseId: 'case_a' }) as Ledger;
const resultsRoot = resolve('results');
const temporaryDirectories: string[] = [];
async function fixture(layout = 'reviewer') {
  await mkdir(resultsRoot, { recursive: true });
  const directory = await mkdtemp(join(resultsRoot, 'study-tools-test-'));
  temporaryDirectories.push(directory);
  const reviewer = join(directory, layout);
  await mkdir(reviewer, { recursive: true });
  const input = join(reviewer, 'reviewer_packet.json');
  const output = join(reviewer, 'tool_packet.json');
  const requests = join(reviewer, 'tool_requests.json');
  const args = ['--input', input, '--out', output];
  return { directory, reviewer, input, output, requests, args };
}
afterAll(async () => {
  for (const directory of temporaryDirectories) {
    // Only generated children of this checkout's ignored results may be removed.
    expect(dirname(resolve(directory))).toBe(resultsRoot);
    expect(basename(directory)).toMatch(/^study-tools-test-/u);
    await rm(directory, { recursive: true, force: true });
  }
});

describe('offline case-scoped passage study assistance', () => {
  it('retains every character and exact UTF-16 offsets, including whitespace, emoji and CRLF', () => {
    const original =
      '  🧪 Seeds grew 25\\%.\r\nThey did not wilt!  Tail without punctuation\t';
    const result = ledger(createStudyTools(one('Claim\r\n🧪.', original)));
    expect(result.citedPassage.text).toBe(original);
    expect(result.citedPassage.sha256).toBe(sha(original));
    expect(result.citedPassage.locator).toMatchObject({
      pointer: '/0/citedPassage',
      offsets: 'UTF-16 code units; end exclusive',
    });
    for (const field of [result.citationContext, result.citedPassage]) {
      expect(field.sentences.map((span) => span.text).join('')).toBe(
        field.text,
      );
      expect(field.sentences[0]?.start).toBe(0);
      expect(field.sentences.at(-1)?.end).toBe(field.text.length);
      field.sentences.forEach((span, index) => {
        expect(field.text.slice(span.start, span.end)).toBe(span.text);
        if (index) expect(span.start).toBe(field.sentences[index - 1]?.end);
      });
    }
    const first = result.citedPassage.sentences[0]!;
    expect(first.text).toBe('  🧪 Seeds grew 25\\%.\r\n');
  });

  it('preserves numeric notation, percent units and negation as lexical spans with sentence context', () => {
    const passage =
      'Mass was -1.20e-3 kg, not 25\\%. No rounding: 30% remained; noninferiority is not a verdict.';
    const result = ledger(
      createStudyTools(one('Read numeric context.', passage)),
    );
    const cues = result.citedPassage.lexicalCues;
    expect(
      cues
        .filter((cue) => cue.kind === 'number')
        .map((cue) => [cue.text, cue.unit]),
    ).toEqual([
      ['-1.20e-3', null],
      ['25\\%', 'percent'],
      ['30%', 'percent'],
    ]);
    expect(
      cues.filter((cue) => cue.kind === 'negation').map((cue) => cue.text),
    ).toEqual(['not', 'No', 'not']);
    for (const cue of cues) {
      expect(passage.slice(cue.start, cue.end)).toBe(cue.text);
      const sentence = result.citedPassage.sentences[cue.sentenceIndex]!;
      expect(sentence.start).toBeLessThanOrEqual(cue.start);
      expect(sentence.end).toBeGreaterThanOrEqual(cue.end);
    }
    expect(result).not.toHaveProperty('verdict');
    expect(result).not.toHaveProperty('support');
  });

  it('uses actual snapshot search while keeping another case passage inaccessible', () => {
    const cases = [
      ...one('Seed germination.', 'Seed germination increased after chilling.'),
      {
        id: 'case_b',
        citationContext: 'Quantum flux.',
        citedPassage: 'Quantum flux reached 30%.',
      },
    ];
    const tools = createStudyTools(cases);
    expect(
      tools.execute({
        operation: 'search',
        caseId: 'case_a',
        query: 'quantum flux',
      }),
    ).toMatchObject({ matches: [] });
    const record: ResolvedRecord = {
      title: '',
      abstract: cases[0]!.citedPassage,
      authors: [],
      year: null,
      venue: null,
      doi: null,
      arxivId: null,
      type: 'synthetic-supplied-passage',
      source: 'offline-study-fixture',
      sourceUrl: 'urn:rai-study-passage:' + sha(cases[0]!.citedPassage),
      retrievedAt: '1970-01-01T00:00:00Z',
    };
    const expected = createSnapshotSearch([record])('germination chilling');
    expect(expected).toHaveLength(1);
    expect(
      tools.execute({
        operation: 'search',
        caseId: 'case_a',
        query: 'germination chilling',
      }),
    ).toMatchObject({
      discovery: { discovery: 'snapshot-bm25@1', k: 5 },
      matches: [
        {
          text: expected[0]!.abstract,
          sha256: sha(cases[0]!.citedPassage),
          locator: { pointer: '/0/citedPassage' },
        },
      ],
    });
    expect(
      JSON.stringify(tools.execute({ operation: 'ledger', caseId: 'case_a' })),
    ).not.toContain(cases[1]!.citedPassage);
  });

  it('builds a reproducible default request trace with frozen case order/query policy and full original access', () => {
    const context =
      '\\textit{Café} ' +
      Array.from({ length: 60 }, (_, index) => 'term' + index).join(' ');
    const cases = [
      ...one(context, 'No matching vocabulary.'),
      {
        id: 'case_b',
        citationContext: '😀',
        citedPassage: 'Still fully available.',
      },
    ];
    const packet = buildStudyToolPacket(cases);
    expect(packet).toEqual(buildStudyToolPacket(cases));
    expect(packet.caseIds).toEqual(['case_a', 'case_b']);
    expect(packet.policy).toEqual(STUDY_DEFAULT_POLICY);
    expect(packet.interactions).toHaveLength(4);
    const query = packet.interactions[0]!.request;
    expect(query.operation).toBe('search');
    if (query.operation !== 'search') throw new Error('Expected search');
    expect(query.query.startsWith('cafe term0')).toBe(true);
    expect(query.query.length).toBeLessThanOrEqual(300);
    expect(query.query.split(' ').length).toBeLessThanOrEqual(48);
    expect(packet.requestsSha256).toBe(
      sha(JSON.stringify(packet.interactions.map(({ request }) => request))),
    );
    expect(packet.interactions[0]!.result).toMatchObject({
      matches: [],
      fullPassageAccess: { operation: 'ledger', caseId: 'case_a' },
    });
    expect(packet.interactions[1]!.result).toMatchObject({
      citationContext: { text: context },
      citedPassage: { text: cases[0]!.citedPassage },
    });
    expect(packet.interactions[2]!.request).toMatchObject({ query: '' });
    expect(packet.interactions[3]!.result).toMatchObject({
      citedPassage: { text: 'Still fully available.' },
    });
  });

  it('checks explicit hash-bound spans exactly without normalizing quotes or inventing semantic labels', () => {
    const passage = '🧪 A\r\n25\\%';
    const tools = createStudyTools(one('A claim.', passage));
    const request = {
      operation: 'verify',
      caseId: 'case_a',
      field: 'citedPassage',
      sha256: sha(passage),
      start: 6,
      end: passage.length,
      quote: '25\\%',
    };
    expect(tools.execute(request)).toMatchObject({ exact: true, reason: null });
    expect(tools.execute({ ...request, start: 5 })).toMatchObject({
      exact: false,
      reason: 'QUOTE_MISMATCH',
    });
    expect(tools.execute({ ...request, quote: '25%' })).toMatchObject({
      exact: false,
      reason: 'QUOTE_MISMATCH',
    });
    expect(
      tools.execute({ ...request, end: passage.length + 1 }),
    ).toMatchObject({ exact: false, reason: 'SPAN_OUT_OF_RANGE' });
    expect(
      tools.execute({ ...request, sha256: sha('tampered') }),
    ).toMatchObject({ exact: false, reason: 'HASH_MISMATCH' });
    expect(
      tools.execute({ ...request, field: 'citationContext' }),
    ).toMatchObject({ exact: false, reason: 'HASH_MISMATCH' });
  });

  it('strictly rejects gold, extra fields, duplicate IDs and out-of-scope requests', () => {
    for (const raw of [
      undefined,
      { cases: one() },
      [{ ...one()[0], label: 'Correct' }],
      [{ ...one()[0], gold: {} }],
      one('Unpaired surrogate: \uD800'),
      [...one(), ...one()],
    ])
      expect(() => createStudyTools(raw)).toThrow('INVALID_INPUT');
    const tools = createStudyTools(one());
    expect(() =>
      tools.execute({ operation: 'ledger', caseId: 'missing' }),
    ).toThrow('UNKNOWN_CASE');
    expect(() =>
      tools.execute({
        operation: 'ledger',
        caseId: 'case_a',
        path: '../evaluator/gold.json',
      }),
    ).toThrow('INVALID_INPUT');
    expect(() =>
      tools.execute({
        operation: 'browse',
        caseId: 'case_a',
        url: 'https://example.com',
      }),
    ).toThrow('INVALID_INPUT');
    expect(() =>
      buildStudyToolPacket(one(), {
        schemaVersion: 'rai-study-requests@1',
        requests: [],
        gold: [],
      }),
    ).toThrow('INVALID_INPUT');
  });

  it('enforces query, UTF-8 input, request, sentence, cue and result budgets explicitly', () => {
    const tools = createStudyTools(one());
    expect(() =>
      tools.execute({
        operation: 'search',
        caseId: 'case_a',
        query: 'x'.repeat(301),
      }),
    ).toThrow('INVALID_INPUT');
    expect(() =>
      tools.execute({
        operation: 'search',
        caseId: 'case_a',
        query: Array(49).fill('x').join(' '),
      }),
    ).toThrow('QUERY_LIMIT');
    expect(() => createStudyTools(one('x', '🧪'.repeat(4001)))).toThrow(
      'INVALID_INPUT',
    );
    expect(() => createStudyTools(one('x'.repeat(8001)))).toThrow(
      'INVALID_INPUT',
    );
    expect(() =>
      createStudyTools(
        Array.from({ length: 65 }, (_, index) => ({
          ...one()[0],
          id: 'case_' + index,
        })),
      ),
    ).toThrow('INVALID_INPUT');
    expect(() => ledger(createStudyTools(one('x', 'A. '.repeat(513))))).toThrow(
      'LEDGER_LIMIT',
    );
    expect(() => ledger(createStudyTools(one('x', '1 '.repeat(513))))).toThrow(
      'LEDGER_LIMIT',
    );
    expect(() =>
      ledger(
        createStudyTools(
          one(
            '1 '.repeat(512).padEnd(8000, 'x'),
            '1 '.repeat(512).padEnd(16000, 'x'),
          ),
        ),
      ),
    ).toThrow('RESULT_LIMIT');
    expect(() =>
      buildStudyToolPacket(one(), {
        schemaVersion: 'rai-study-requests@1',
        requests: Array.from({ length: 129 }, () => ({
          operation: 'ledger',
          caseId: 'case_a',
        })),
      }),
    ).toThrow('INVALID_INPUT');
  });

  it('refuses oversized aggregate packets rather than dropping original passages or interactions', () => {
    const cases = Array.from({ length: 64 }, (_, index) => ({
      id: 'case_' + index,
      citationContext: 'Seed.',
      citedPassage: '1 '.repeat(200) + 'seed ' + 'x'.repeat(5500),
    }));
    expect(Buffer.byteLength(JSON.stringify(cases))).toBeLessThan(
      STUDY_LIMITS.inputBytes,
    );
    expect(() => buildStudyToolPacket(cases)).toThrow('OUTPUT_LIMIT');
    const oversizedRequests = {
      schemaVersion: 'rai-study-requests@1',
      requests: Array.from({ length: 128 }, () => ({
        operation: 'verify',
        caseId: 'case_a',
        field: 'citedPassage',
        sha256: sha('x'),
        start: 0,
        end: 1,
        quote: 'x'.repeat(16000),
      })),
    };
    expect(() => buildStudyToolPacket(one(), oversizedRequests)).toThrow(
      'INPUT_LIMIT',
    );
  });

  it('retains executed explicit request failures while keeping later bounded requests and exact tamper results', () => {
    const original = one('Claim.', 'Original passage.');
    const changed = one('Claim.', 'Changed passage.');
    const requests = {
      schemaVersion: 'rai-study-requests@1',
      requests: [
        {
          operation: 'search',
          caseId: 'case_a',
          query: Array(49).fill('x').join(' '),
        },
        { operation: 'ledger', caseId: 'missing' },
        {
          operation: 'verify',
          caseId: 'case_a',
          field: 'citedPassage',
          sha256: sha(original[0]!.citedPassage),
          start: 0,
          end: 8,
          quote: 'Original',
        },
        { operation: 'ledger', caseId: 'case_a', includeCues: false },
      ],
    };
    const packet = buildStudyToolPacket(changed, requests);
    expect(packet.interactions).toHaveLength(4);
    expect(packet.interactions.map(({ status }) => status)).toEqual([
      'error',
      'error',
      'ok',
      'ok',
    ]);
    expect(packet.interactions[0]!.result).toMatchObject({
      code: 'QUERY_LIMIT',
      corpusSha256: packet.corpusSha256,
    });
    expect(packet.interactions[1]!.result).toMatchObject({
      code: 'UNKNOWN_CASE',
    });
    expect(packet.interactions[2]!.result).toMatchObject({
      exact: false,
      reason: 'HASH_MISMATCH',
    });
    expect(packet.interactions[3]!.result).toMatchObject({
      citedPassage: { text: 'Changed passage.' },
    });
    expect(packet.interactions[3]!.result).not.toHaveProperty(
      'citedPassage.lexicalCues',
    );
    expect(packet.corpusSha256).not.toBe(
      createStudyTools(original).corpusSha256,
    );
  });

  it('fails the default packet explicitly when a complete ledger cannot be represented', () => {
    expect(() =>
      buildStudyToolPacket(one('Claim.', 'A. '.repeat(513))),
    ).toThrow('LEDGER_LIMIT');
  });

  it('records exact CLI input/request/output bytes and refuses to overwrite an existing trace', async () => {
    const files = await fixture();
    const source =
      JSON.stringify(one('SECRET claim.', 'SECRET passage.')) + '\n';
    const requests = JSON.stringify({
      schemaVersion: 'rai-study-requests@1',
      requests: [
        {
          operation: 'verify',
          caseId: 'case_a',
          field: 'citedPassage',
          sha256: sha('SECRET passage.'),
          start: 0,
          end: 6,
          quote: 'SECRET',
        },
      ],
    });
    await writeFile(files.input, source);
    await writeFile(files.requests, requests);
    const summary = await studyToolsCli([
      ...files.args,
      '--requests',
      files.requests,
    ]);
    const bytes = await readFile(files.output);
    const packet: unknown = JSON.parse(bytes.toString('utf8'));
    expect(packet).toMatchObject({
      inputSha256: sha(source),
      requestFileSha256: sha(requests),
      interactions: [{ result: { exact: true } }],
    });
    expect(summary.sha256).toBe(sha(bytes));
    expect(summary.bytes).toBe(bytes.length);
    expect(JSON.stringify(summary)).not.toContain('SECRET');
    await expect(
      studyToolsCli([...files.args, '--requests', files.requests]),
    ).rejects.toThrow('IO_FAILED');
    expect(await readFile(files.output)).toEqual(bytes);
    expect(await readFile(files.input, 'utf8')).toBe(source);
  });

  it('rejects unsafe input names, output escapes and symlinked gold without creating output', async () => {
    const files = await fixture();
    await writeFile(files.input, JSON.stringify(one()));
    await expect(
      studyToolsCli([
        '--input',
        join(files.directory, 'evaluator.json'),
        '--out',
        files.output,
      ]),
    ).rejects.toThrow('UNSAFE_PATH');
    await expect(
      studyToolsCli([
        '--input',
        files.input,
        '--out',
        resolve('tool_packet.json'),
      ]),
    ).rejects.toThrow('UNSAFE_PATH');
    const other = await fixture();
    await writeFile(
      other.input,
      JSON.stringify([{ ...one()[0], gold: 'private' }]),
    );
    // Windows file symlinks may require privileges; use an existing parent directory
    // junction there, a normal symlink on POSIX. Both must fail before any read.
    const linked = join(files.directory, 'linked');
    await symlink(
      other.reviewer,
      linked,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    await expect(
      studyToolsCli([
        '--input',
        join(linked, 'reviewer_packet.json'),
        '--out',
        files.output,
      ]),
    ).rejects.toThrow('UNSAFE_PATH');
    await expect(stat(files.output)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('bounds raw file reads before parsing and leaves no partial trace on admission failure', async () => {
    const files = await fixture(join('datasets', 'validation'));
    await writeFile(
      files.input,
      'PRIVATE'.repeat(Math.ceil((STUDY_LIMITS.inputBytes + 1) / 7)),
    );
    await expect(studyToolsCli(files.args)).rejects.toThrow('INPUT_LIMIT');
    await expect(stat(files.output)).rejects.toMatchObject({ code: 'ENOENT' });
    await writeFile(files.input, JSON.stringify(one()));
    await writeFile(
      files.requests,
      'PRIVATE'.repeat(Math.ceil((STUDY_LIMITS.requestFileBytes + 1) / 7)),
    );
    await expect(
      studyToolsCli([...files.args, '--requests', files.requests]),
    ).rejects.toThrow('INPUT_LIMIT');
    await expect(stat(files.output)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('executes the real CLI with static stdout and keeps all passage text in the ignored output artifact', async () => {
    const files = await fixture(join('datasets', 'dev_a'));
    await writeFile(
      files.input,
      JSON.stringify(one('PRIVATE context.', 'PRIVATE source.')),
    );
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/citation-review-study-tools.ts',
        ...files.args,
      ],
      { cwd: resolve('.'), timeout: 10000, maxBuffer: 2000 },
    );
    expect(stderr).toBe('');
    expect(stdout).not.toContain('PRIVATE');
    const summary: unknown = JSON.parse(stdout);
    const output = await readFile(files.output);
    expect(summary).toMatchObject({
      cases: 1,
      requests: 2,
      sha256: sha(output),
      bytes: output.length,
    });
    expect(output.toString('utf8')).toContain('PRIVATE source.');
  });
});
