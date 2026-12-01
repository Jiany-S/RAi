import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  parseRelayResponse,
  RelayError,
} from '../../scripts/citation-review-relay.js';
import { decode, receipt } from './capture.js';

type Markers = Record<'start' | 'middle' | 'end', string>;
type Probe = { file: string; bytes: number; sha256: string; markers: Markers };
type Fixture = 'bootstrap' | 'batch';
import { defaultInboundSet, results } from './workspace.js';

export async function checkInbound(
  fixture: Fixture,
  path: string,
  fixtureSet = defaultInboundSet,
) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u.test(fixtureSet))
    throw new Error('INVALID_FIXTURE_SET');
  const fixtures = join(results, 'inbound', fixtureSet);
  const manifest = JSON.parse(
    await readFile(join(fixtures, 'manifest.json'), 'utf8'),
  ) as Record<Fixture, Probe>;
  const expected = manifest[fixture];
  const actual = receipt(await readFile(join(fixtures, expected.file)));
  if (actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256)
    throw new Error('FIXTURE_HASH_MISMATCH');

  const bytes = await readFile(path);
  let text: string | undefined;
  let reply: unknown;
  let error: string | undefined;
  try {
    text = decode(bytes);
  } catch {
    error = 'INVALID_UTF8';
  }
  if (text !== undefined) {
    try {
      reply = parseRelayResponse(text);
    } catch (cause) {
      if (!(cause instanceof RelayError)) throw cause;
      error = cause.code;
    }
  }
  const values =
    reply && typeof reply === 'object'
      ? (reply as Record<string, unknown>)
      : {};
  const markers = Object.fromEntries(
    Object.entries(expected.markers).map(([key, value]) => [
      key,
      values[key] === value
        ? 'exact'
        : !(key in values)
          ? 'missing'
          : 'different',
    ]),
  );
  return {
    result:
      !error && Object.values(markers).every((value) => value === 'exact')
        ? 'PASS'
        : 'FAIL',
    fixture,
    error,
    markers,
    reply: receipt(bytes),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [fixture, file, fixtureSet, ...extra] = process.argv.slice(2);
  if (
    (fixture !== 'bootstrap' && fixture !== 'batch') ||
    !file ||
    extra.length
  ) {
    console.error(
      'FAIL usage: check-inbound.ts <bootstrap|batch> <first-reply-file> [fixture-set]',
    );
    process.exitCode = 2;
  } else {
    try {
      const report = await checkInbound(fixture, file, fixtureSet);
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
