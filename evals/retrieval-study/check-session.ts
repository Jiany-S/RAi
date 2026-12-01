import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { decode, parseOutcome, receipt } from './capture.js';

const expectedOutcomes = {
  valid: 'final-review',
  malformed: 'INVALID_RESPONSE_JSON',
} as const;
type Fixture = keyof typeof expectedOutcomes;

export function difference(left: Buffer, right: Buffer) {
  if (left.equals(right)) return 'identical';
  try {
    const comparable = (bytes: Buffer) =>
      decode(bytes).replace(/\r\n|\r/g, '\n');
    if (comparable(left) === comparable(right)) return 'line-endings-only';
  } catch {
    // Invalid UTF-8 is a content difference for this gate.
  }
  return 'content-difference';
}

export async function checkSession(fixture: Fixture, paths: string[]) {
  const expected = await readFile(
    new URL('./fixtures/' + fixture + '.reply', import.meta.url),
  );
  const expectedOutcome = expectedOutcomes[fixture];
  if (parseOutcome(decode(expected)) !== expectedOutcome)
    throw new Error('FIXTURE_OUTCOME_MISMATCH');

  const exports = await Promise.all(
    paths.map(async (path) => {
      const bytes = await readFile(path);
      const comparison = difference(expected, bytes);
      let observedOutcome: string;
      try {
        observedOutcome = parseOutcome(decode(bytes));
      } catch {
        observedOutcome = 'INVALID_UTF8';
      }
      return {
        bytes,
        result: {
          path,
          ...receipt(bytes),
          comparison,
          observedOutcome,
          result:
            comparison === 'identical' && observedOutcome === expectedOutcome
              ? 'PASS'
              : 'FAIL',
        },
      };
    }),
  );
  const result = exports.every((item) => item.result.result === 'PASS')
    ? 'PASS'
    : 'FAIL';
  return {
    result,
    fixture,
    expected: { ...receipt(expected), outcome: expectedOutcome },
    exports: exports.map((item) => item.result),
    betweenRoutes:
      exports.length === 2
        ? difference(exports[0]!.bytes, exports[1]!.bytes)
        : null,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [fixture, ...paths] = process.argv.slice(2);
  if (
    (fixture !== 'valid' && fixture !== 'malformed') ||
    paths.length < 1 ||
    paths.length > 2
  ) {
    console.error(
      'FAIL usage: check-session.ts <valid|malformed> <saved-reply> [second-export-of-same-reply]',
    );
    process.exitCode = 2;
  } else {
    try {
      const report = await checkSession(fixture, paths);
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = Number(report.result !== 'PASS');
    } catch (error) {
      console.error(
        'FAIL',
        (error as NodeJS.ErrnoException).code ?? (error as Error).message,
      );
      process.exitCode = 2;
    }
  }
}
