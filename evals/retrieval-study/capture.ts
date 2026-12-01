import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, lstat, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { VerifiedDualCopy } from './dual-copy-capture.js';
import {
  parseRelayResponse,
  RELAY_LIMITS,
  RelayError,
} from '../../scripts/citation-review-relay.js';

export function receipt(bytes: Buffer) {
  return {
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

export async function fileReceipt(path: string) {
  const digest = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length;
    digest.update(chunk);
  }
  return { bytes, sha256: digest.digest('hex') };
}

// Keep U+FEFF in the decoded string when the file starts with an UTF-8 BOM.
export function decode(bytes: Buffer) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

export function parseOutcome(response: string) {
  try {
    const value: unknown = parseRelayResponse(response);
    if (value && typeof value === 'object' && 'kind' in value) {
      if (value.kind === 'final-review') return 'final-review';
      if (value.kind === 'tool-requests') return 'tool-requests';
    }
    return 'other-json';
  } catch (error) {
    if (error instanceof RelayError) return error.code;
    throw error;
  }
}

export function captureLine(response: string, invalidOuterBlock = false) {
  return Buffer.from(
    JSON.stringify(
      invalidOuterBlock ? { response, invalidOuterBlock } : { response },
    ),
    'utf8',
  );
}

export function ordinal(n: number) {
  return String(n).padStart(2, '0');
}

export async function writeJson(path: string, value: unknown) {
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

export async function prepareCapture(
  path: string,
  directory: string,
  captureNumber: number,
  turn: number,
  dualCopy?: VerifiedDualCopy,
) {
  const stem = 'capture-' + ordinal(captureNumber);
  const raw = join(directory, stem + '.reply');
  const record = {
    capture: captureNumber,
    intendedTurn: turn,
    inputName: basename(path),
    ...(dualCopy ? { dualCopy: dualCopy.recordPin } : {}),
  };

  async function fail(code: string, details: object = {}) {
    await writeJson(join(directory, stem + '.json'), {
      ...record,
      status: 'capture-failure',
      code,
      ...details,
    });
    return { ok: false as const, captureNumber, code };
  }

  if (dualCopy?.record.status === 'capture-failure' && !dualCopy.selected)
    return fail('DUAL_COPY_FAILURE');

  try {
    if (!(await lstat(path)).isFile()) return fail('NOT_REGULAR_FILE');
    await copyFile(path, raw, constants.COPYFILE_EXCL);
  } catch (error) {
    return fail('RAW_COPY_FAILED', {
      error: (error as NodeJS.ErrnoException).code,
    });
  }

  let retained: { rawFile: string } & ReturnType<typeof receipt>;
  let original: Buffer;
  try {
    retained = { rawFile: basename(raw), ...(await fileReceipt(raw)) };
    if (
      dualCopy &&
      (retained.sha256 !== dualCopy.selected?.pin.sha256 ||
        retained.bytes !== dualCopy.selected.pin.bytes)
    )
      return fail('DUAL_COPY_RECORD_INVALID', retained);
    if (dualCopy?.record.status === 'capture-failure')
      return fail('DUAL_COPY_FAILURE', retained);
    if (retained.bytes > RELAY_LIMITS.responseBytes)
      return fail('RESPONSE_LIMIT', retained);
    original = await readFile(raw);
    if (dualCopy && !original.equals(dualCopy.selected!.bytes!))
      return fail('DUAL_COPY_RECORD_INVALID', retained);
  } catch (error) {
    return fail('RAW_READ_FAILED', {
      rawFile: basename(raw),
      error: (error as NodeJS.ErrnoException).code,
    });
  }
  let response: string;
  try {
    response = decode(original);
  } catch {
    return fail('INVALID_UTF8', retained);
  }
  const invalidOuterBlock = dualCopy?.record.status === 'format-failure';
  const line = captureLine(response, invalidOuterBlock);
  if (line.length > RELAY_LIMITS.lineBytes) {
    return fail('CAPTURE_LINE_LIMIT', { ...retained, lineBytes: line.length });
  }
  await writeJson(join(directory, stem + '.json'), {
    ...record,
    status: 'ready',
    ...retained,
    envelope: receipt(line),
    parse: parseOutcome(response),
    ...(invalidOuterBlock ? { invalidOuterBlock } : {}),
  });
  return { ok: true as const, captureNumber, turn, line, original };
}

export async function verifyCapture(
  directory: string,
  relayDir: string,
  capture: Extract<Awaited<ReturnType<typeof prepareCapture>>, { ok: true }>,
) {
  const turn = 'turn-' + ordinal(capture.turn);
  const actual: Record<string, ReturnType<typeof receipt>> = {};
  let code: string | undefined;
  try {
    const response = await readFile(join(relayDir, turn + '-response.txt'));
    const envelope = await readFile(join(relayDir, turn + '-capture.txt'));
    actual.response = receipt(response);
    actual.envelope = receipt(envelope);
    if (!capture.original.equals(response) || !capture.line.equals(envelope)) {
      code = 'RELAY_BYTE_MISMATCH';
    }
  } catch (error) {
    code = (error as NodeJS.ErrnoException).code ?? 'RELAY_READ_FAILED';
  }
  await writeJson(
    join(
      directory,
      'capture-' + ordinal(capture.captureNumber) + '-verification.json',
    ),
    {
      turn: capture.turn,
      status: code ? 'capture-failure' : 'verified',
      code,
      expected: {
        response: receipt(capture.original),
        envelope: receipt(capture.line),
      },
      actual,
    },
  );
  return code;
}

export async function saveFrame(
  directory: string,
  index: number,
  wire: Buffer,
) {
  const stem = 'frame-' + ordinal(index);
  const file = stem + '.json';
  await writeFile(join(directory, file), wire, { flag: 'wx' });
  const frame = JSON.parse(decode(wire)) as {
    kind: string;
    code?: string;
    reason?: string;
    finalReceived?: boolean;
    persistenceError?: string;
  };
  await writeJson(join(directory, stem + '-receipt.json'), {
    file,
    kind: frame.kind,
    ...receipt(wire),
  });
  return { file, frame };
}
