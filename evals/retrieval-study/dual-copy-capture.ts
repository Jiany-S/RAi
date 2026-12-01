import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELAY_LIMITS } from '../../scripts/citation-review-relay.js';
import {
  captureLine,
  decode,
  fileReceipt,
  parseOutcome,
  writeJson,
} from './capture.js';

export const DUAL_COPY_ROUTE = 'whole-message-code-copy-exact';

interface Inputs {
  approvalPath: string;
  wholePath: string;
  codePath?: string | undefined;
  outDir: string;
}

export async function readDualCopyApproval(path: string) {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > 4096) return undefined;
    const bytes = await readFile(path);
    if (bytes.length > 4096) return undefined;
    const value = JSON.parse(decode(bytes)) as {
      route?: unknown;
      approved?: unknown;
      record?: unknown;
    } | null;
    if (
      value?.route === DUAL_COPY_ROUTE &&
      value.approved === true &&
      typeof value.record === 'string' &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(value.record)
    ) {
      return { record: value.record, bytes };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

const opening = /^(\x60{3,})(?:json)?\r?\n/u;

function outerBlock(text: string) {
  const start = opening.exec(text);
  const fence = start?.[1];
  const lastBreak = text.lastIndexOf('\n');
  if (!start || !fence || text.slice(lastBreak + 1) !== fence) return;
  const end = text[lastBreak - 1] === '\r' ? lastBreak - 1 : lastBreak;
  const inner = text.slice(start[0].length, end);
  if (!inner.split('\n').some((line) => line.startsWith(fence))) return inner;
}

export function classifyDualCopy(whole: Buffer, code?: Buffer) {
  if (
    whole.length > RELAY_LIMITS.responseBytes ||
    (code && code.length > RELAY_LIMITS.responseBytes)
  ) {
    return { status: 'capture-failure', reason: 'RESPONSE_LIMIT' } as const;
  }
  let wholeText: string;
  let codeText: string | undefined;
  try {
    wholeText = decode(whole);
    codeText = code === undefined ? undefined : decode(code);
  } catch {
    return { status: 'capture-failure', reason: 'INVALID_UTF8' } as const;
  }
  const inner = outerBlock(wholeText);
  const invalid = inner === undefined;
  if (
    captureLine(wholeText, invalid).length > RELAY_LIMITS.lineBytes ||
    (codeText !== undefined &&
      captureLine(codeText).length > RELAY_LIMITS.lineBytes)
  ) {
    return { status: 'capture-failure', reason: 'CAPTURE_LINE_LIMIT' } as const;
  }
  if (invalid) {
    return {
      status: 'format-failure',
      reason: 'INVALID_FENCE',
      inputFile: 'whole.reply',
      relayParse: parseOutcome(wholeText),
    } as const;
  }
  if (code === undefined) {
    return { status: 'capture-failure', reason: 'MISSING_CODE_COPY' } as const;
  }
  // Strict UTF-8 decoding preserves every byte on re-encoding, including a BOM.
  if (!Buffer.from(inner, 'utf8').equals(code)) {
    return { status: 'capture-failure', reason: 'COPY_MISMATCH' } as const;
  }
  return { status: 'accepted', inputFile: 'code.reply' } as const;
}

async function retain(source: string, target: string) {
  try {
    if (!(await lstat(source)).isFile()) return null;
    await copyFile(source, target, constants.COPYFILE_EXCL);
    return await fileReceipt(target);
  } catch {
    return null;
  }
}

export async function captureDualCopy(inputs: Inputs) {
  const approval = await readDualCopyApproval(inputs.approvalPath);
  if (!approval) return { status: 'disabled' } as const;

  await mkdir(inputs.outDir);
  const wholePath = join(inputs.outDir, 'whole.reply');
  const codePath = join(inputs.outDir, 'code.reply');
  const whole = await retain(inputs.wholePath, wholePath);
  const code =
    inputs.codePath === undefined
      ? null
      : await retain(inputs.codePath, codePath);
  let outcome:
    | ReturnType<typeof classifyDualCopy>
    | { status: 'capture-failure'; reason: 'COPY_IO_FAILURE' } = {
    status: 'capture-failure',
    reason: 'COPY_IO_FAILURE',
  };
  if (whole && (code || inputs.codePath === undefined)) {
    if (
      whole.bytes > RELAY_LIMITS.responseBytes ||
      (code && code.bytes > RELAY_LIMITS.responseBytes)
    ) {
      outcome = { status: 'capture-failure', reason: 'RESPONSE_LIMIT' };
    } else {
      try {
        outcome = classifyDualCopy(
          await readFile(wholePath),
          code ? await readFile(codePath) : undefined,
        );
      } catch {
        // Keep the I/O failure disposition and receipts for the retained copies.
      }
    }
  }
  const result = {
    route: DUAL_COPY_ROUTE,
    approval: approval.record,
    ...outcome,
    whole,
    code,
  };
  await writeJson(join(inputs.outDir, 'capture.json'), result);
  return result;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [approvalPath, wholePath, code, outDir, ...extra] =
    process.argv.slice(2);
  try {
    if (!approvalPath || !wholePath || !code || !outDir || extra.length)
      throw new Error('INVALID_ARGUMENTS');
    const result = await captureDualCopy({
      approvalPath,
      wholePath,
      codePath: code === '--no-code-block' ? undefined : code,
      outDir,
    });
    console.log(result.status);
    process.exitCode =
      result.status === 'accepted' || result.status === 'format-failure'
        ? 0
        : 1;
  } catch {
    console.log('capture-error');
    process.exitCode = 2;
  }
}
