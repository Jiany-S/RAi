import { constants } from 'node:fs';
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { RELAY_LIMITS } from '../../scripts/citation-review-relay.js';
import {
  captureLine,
  decode,
  fileReceipt,
  parseOutcome,
  receipt,
  writeJson,
} from './capture.js';

export const DUAL_COPY_ROUTE = 'whole-message-code-copy-exact';
const decisionId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u;

export interface DualCopyApproval {
  record: string;
  allowIdenticalBareJson?: boolean;
}

interface Inputs {
  approvalPath: string;
  wholePath: string;
  codePath?: string | undefined;
  secondWholePath?: string | undefined;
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
      allowIdenticalBareJson?: unknown;
    } | null;
    if (
      value?.route === DUAL_COPY_ROUTE &&
      value.approved === true &&
      typeof value.record === 'string' &&
      decisionId.test(value.record) &&
      (value.allowIdenticalBareJson === undefined ||
        typeof value.allowIdenticalBareJson === 'boolean')
    ) {
      return {
        record: value.record,
        allowIdenticalBareJson: value.allowIdenticalBareJson === true,
        bytes,
      };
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

export function classifyDualCopy(
  whole: Buffer,
  code?: Buffer,
  allowIdenticalBareJson = false,
  wholePair = false,
) {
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
  if (wholePair && !whole.equals(code!)) {
    return { status: 'capture-failure', reason: 'COPY_MISMATCH' } as const;
  }
  const inner = outerBlock(wholePair ? wholeText.trim() : wholeText);
  const relayParse =
    wholePair || inner === undefined ? parseOutcome(wholeText) : undefined;
  const bareMatch =
    inner === undefined &&
    allowIdenticalBareJson &&
    code !== undefined &&
    whole.equals(code) &&
    !wholeText.trimStart().startsWith('\x60\x60\x60') &&
    relayParse !== 'INVALID_RESPONSE_JSON';
  const malformedCode =
    !wholePair &&
    inner !== undefined &&
    inner === codeText &&
    parseOutcome(inner) === 'INVALID_RESPONSE_JSON';
  const invalid = wholePair
    ? relayParse === 'INVALID_RESPONSE_JSON' ||
      (inner === undefined && !bareMatch)
    : malformedCode || (inner === undefined && !bareMatch);
  if (
    captureLine(wholeText, invalid).length > RELAY_LIMITS.lineBytes ||
    (codeText !== undefined &&
      captureLine(codeText).length > RELAY_LIMITS.lineBytes)
  ) {
    return { status: 'capture-failure', reason: 'CAPTURE_LINE_LIMIT' } as const;
  }
  if (wholePair && !invalid)
    return { status: 'accepted', inputFile: 'whole.reply' } as const;
  if (bareMatch)
    return { status: 'accepted', inputFile: 'code.reply' } as const;
  if (invalid) {
    return {
      status: 'format-failure',
      reason: malformedCode ? 'INVALID_RESPONSE_JSON' : 'INVALID_FENCE',
      inputFile: 'whole.reply',
      relayParse: malformedCode ? 'INVALID_RESPONSE_JSON' : relayParse!,
    } as const;
  }
  if (code === undefined) {
    return { status: 'capture-failure', reason: 'MISSING_CODE_COPY' } as const;
  }
  // Strict UTF-8 decoding preserves every byte on re-encoding, including a BOM.
  if (!Buffer.from(inner!, 'utf8').equals(code)) {
    return { status: 'capture-failure', reason: 'COPY_MISMATCH' } as const;
  }
  return { status: 'accepted', inputFile: 'code.reply' } as const;
}

const wholeFile = 'whole.reply';
const codeFile = 'code.reply';
const secondWholeFile = 'second-whole.reply';
const recordFile = 'capture.json';
const recordLimit = 4096;

async function regularInfo(path: string) {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (info && !info.isFile()) throw new Error('DUAL_COPY_RECORD_INVALID');
  return info;
}

async function retainedCopy(path: string) {
  const info = await regularInfo(path);
  if (!info) return null;
  const bytes =
    info.size <= RELAY_LIMITS.responseBytes ? await readFile(path) : null;
  return {
    path,
    bytes,
    pin: bytes === null ? await fileReceipt(path) : receipt(bytes),
  };
}
type Copy = Awaited<ReturnType<typeof retainedCopy>>;

function makeRecord(
  approval: DualCopyApproval,
  codeAttempted: boolean,
  whole: Copy,
  second: Copy,
  wholePair: boolean,
) {
  const outcome =
    !whole || ((wholePair || codeAttempted) && !second)
      ? ({ status: 'capture-failure', reason: 'COPY_IO_FAILURE' } as const)
      : !whole.bytes || (second && !second.bytes)
        ? ({ status: 'capture-failure', reason: 'RESPONSE_LIMIT' } as const)
        : classifyDualCopy(
            whole.bytes,
            second?.bytes ?? undefined,
            approval.allowIdenticalBareJson,
            wholePair,
          );
  return {
    route: DUAL_COPY_ROUTE,
    approval: approval.record,
    ...(approval.allowIdenticalBareJson
      ? { allowIdenticalBareJson: true }
      : {}),
    codeAttempted,
    ...outcome,
    whole: whole?.pin ?? null,
    code: wholePair ? null : (second?.pin ?? null),
    ...(wholePair ? { wholePair: true, secondWhole: second?.pin ?? null } : {}),
  };
}

export async function verifyDualCopyCapture(
  directory: string,
  approval?: DualCopyApproval,
) {
  try {
    const path = join(directory, recordFile);
    const info = await regularInfo(path);
    if (!info || info.size > recordLimit) throw new Error();
    const raw = await readFile(path);
    if (raw.length > recordLimit) throw new Error();
    const saved: unknown = JSON.parse(decode(raw));
    const header = z
      .object({
        route: z.literal(DUAL_COPY_ROUTE),
        approval: z.string().regex(decisionId),
        codeAttempted: z.boolean(),
        wholePair: z.literal(true).optional(),
        allowIdenticalBareJson: z.literal(true).optional(),
      })
      .parse(saved);
    if (
      approval &&
      (header.approval !== approval.record ||
        (header.allowIdenticalBareJson === true) !==
          (approval.allowIdenticalBareJson === true))
    )
      throw new Error();
    const [whole, code, secondWhole] = await Promise.all([
      retainedCopy(join(directory, wholeFile)),
      retainedCopy(join(directory, codeFile)),
      retainedCopy(join(directory, secondWholeFile)),
    ]);
    const wholePair = header.wholePair === true;
    if (
      wholePair
        ? code || header.codeAttempted
        : secondWhole || (code && !header.codeAttempted)
    )
      throw new Error();
    const record = makeRecord(
      {
        record: header.approval,
        allowIdenticalBareJson: header.allowIdenticalBareJson === true,
      },
      header.codeAttempted,
      whole,
      wholePair ? secondWhole : code,
      wholePair,
    );
    if (!isDeepStrictEqual(saved, record)) throw new Error();
    return {
      record,
      recordPin: receipt(raw),
      selected:
        'inputFile' in record && record.inputFile === codeFile ? code : whole,
    };
  } catch {
    throw new Error('DUAL_COPY_RECORD_INVALID');
  }
}
export type VerifiedDualCopy = Awaited<
  ReturnType<typeof verifyDualCopyCapture>
>;

export async function archiveHelperCapture(source: string, archive: string) {
  if (basename(source) !== 'capture') return;
  const directory = dirname(source);
  const entries = await readdir(directory, { withFileTypes: true });
  if (
    !entries.some(
      (entry) =>
        entry.isFile() &&
        /^(?:code|whole(?:-second)?)(?:-\d{2,})?\.clipboard\.reply$/u.test(
          entry.name,
        ),
    )
  )
    return;

  // The archive is supplemental. The verifier still stages only the three selected record files.
  await cp(directory, archive, {
    recursive: true,
    force: false,
    errorOnExist: true,
    filter: async (path) => {
      const info = await lstat(path);
      return info.isDirectory() || info.isFile();
    },
  });
}

export async function stageDualCopyCapture(
  source: string,
  destination: string,
  approval: DualCopyApproval,
) {
  await mkdir(destination);
  for (const name of [recordFile, wholeFile, codeFile, secondWholeFile]) {
    const path = join(source, name);
    const info = await regularInfo(path);
    if (!info) continue;
    if (name === recordFile && info.size > recordLimit)
      throw new Error('DUAL_COPY_RECORD_INVALID');
    await copyFile(path, join(destination, name), constants.COPYFILE_EXCL);
  }
  return verifyDualCopyCapture(destination, approval);
}

async function retain(source: string, target: string) {
  try {
    if (!(await regularInfo(source))) return null;
    await copyFile(source, target, constants.COPYFILE_EXCL);
    return await retainedCopy(target);
  } catch {
    return null;
  }
}

export async function captureDualCopy(inputs: Inputs) {
  const approval = await readDualCopyApproval(inputs.approvalPath);
  if (!approval) return { status: 'disabled' } as const;

  await mkdir(inputs.outDir);
  const whole = await retain(inputs.wholePath, join(inputs.outDir, wholeFile));
  const wholePair = inputs.secondWholePath !== undefined;
  const secondPath = inputs.secondWholePath ?? inputs.codePath;
  const second =
    secondPath === undefined
      ? null
      : await retain(
          secondPath,
          join(inputs.outDir, wholePair ? secondWholeFile : codeFile),
        );
  const result = makeRecord(
    approval,
    !wholePair && inputs.codePath !== undefined,
    whole,
    second,
    wholePair,
  );
  await writeJson(join(inputs.outDir, recordFile), result);
  return result;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [approvalPath, wholePath, second, outDir, mode, ...extra] =
    process.argv.slice(2);
  try {
    if (
      !approvalPath ||
      !wholePath ||
      !second ||
      !outDir ||
      extra.length ||
      (mode !== undefined &&
        (mode !== '--whole-pair' || second === '--no-code-block'))
    )
      throw new Error('INVALID_ARGUMENTS');
    const result = await captureDualCopy({
      approvalPath,
      wholePath,
      codePath: mode || second === '--no-code-block' ? undefined : second,
      secondWholePath: mode === '--whole-pair' ? second : undefined,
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
