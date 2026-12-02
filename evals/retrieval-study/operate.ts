import { spawn } from 'node:child_process';
import { mkdir, realpath, rename, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  ordinal,
  prepareCapture,
  saveFrame,
  verifyCapture,
  writeJson,
} from './capture.js';

import {
  archiveHelperCapture,
  DUAL_COPY_ROUTE,
  readDualCopyApproval,
  stageDualCopyCapture,
  type VerifiedDualCopy,
} from './dual-copy-capture.js';

import { results, worktree } from './workspace.js';
import { limits } from './freeze-config.js';
const relay = fileURLToPath(
  new URL('../../scripts/citation-review-relay.ts', import.meta.url),
);

async function* wireFrames(stdout: Readable) {
  let pending = Buffer.alloc(0);
  for await (const chunk of stdout) {
    const bytes = Buffer.concat([pending, chunk as Buffer]);
    let start = 0;
    for (
      let end = bytes.indexOf(10, start);
      end >= 0;
      end = bytes.indexOf(10, start)
    ) {
      yield bytes.subarray(start, end + 1);
      start = end + 1;
    }
    pending = Buffer.from(bytes.subarray(start));
  }
  if (pending.length) throw new Error('TRUNCATED_RELAY_FRAME');
}

async function main() {
  const startedAt = Date.now();
  const deadlineAt = startedAt + limits.deadlineMs;
  const { values } = parseArgs({
    options: {
      session: { type: 'string' },
      rehearsal: { type: 'string' },
      draft: { type: 'string' },
      'source-snapshot': { type: 'string' },
      'capture-approval': { type: 'string' },
      condition: { type: 'string' },
    },
  });
  const {
    session,
    rehearsal,
    draft,
    'source-snapshot': snapshot,
    condition,
    'capture-approval': approvalPath,
  } = values;
  if (
    !session ||
    !/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(session) ||
    (rehearsal !== undefined &&
      !/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(rehearsal)) ||
    !draft ||
    !snapshot ||
    (condition !== 'mcp-generic' && condition !== 'mcp-rai')
  ) {
    throw new Error(
      'Usage: operate.ts --session=<new-id> --draft=<file> --source-snapshot=<file> --condition=mcp-generic|mcp-rai [--capture-approval=<file>]',
    );
  }
  const approval =
    approvalPath === undefined
      ? undefined
      : await readDualCopyApproval(resolve(approvalPath));
  if (approvalPath !== undefined && !approval)
    throw new Error('DUAL_COPY_APPROVAL_REQUIRED');

  const sessions = rehearsal
    ? join(results, 'rehearsals', rehearsal, 'captures')
    : join(results, 'sessions');
  await mkdir(sessions, { recursive: true });
  const directory = join(sessions, session);
  await mkdir(directory);
  const clock = {
    startedAt: new Date(startedAt).toISOString(),
    deadlineAt: new Date(deadlineAt).toISOString(),
  };
  await writeJson(join(directory, 'operator-clock.json'), clock);
  if (approval)
    await writeJson(join(directory, 'capture-route.json'), {
      route: DUAL_COPY_ROUTE,
      approval: approval.record,
      ...(approval.allowIdenticalBareJson
        ? { allowIdenticalBareJson: true }
        : {}),
    });
  const relayDir = join(directory, 'relay');
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      relay,
      '--draft=' + resolve(draft),
      '--source-snapshot=' + resolve(snapshot),
      '--run-dir=' + relayDir,
      '--condition=' + condition,
      '--deadline-ms=' + limits.deadlineMs,
      '--operator-deadline-epoch-ms=' + deadlineAt,
      '--citation-command=cite',
    ],
    { cwd: worktree, stdio: ['pipe', 'pipe', 'inherit'] },
  );

  let childError: Error | undefined;
  child.on('error', (error) => {
    childError = error;
  });
  child.stdin.on('error', (error) => {
    childError = error;
  });
  const childClosed = new Promise<number | null>((done) =>
    child.once('close', done),
  );
  const operator = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  const commands = operator[Symbol.asyncIterator]();
  const frames = wireFrames(child.stdout);
  const nextCommand = async () => ({
    event: 'command' as const,
    item: await commands.next(),
  });
  const nextFrame = async () => ({
    event: 'frame' as const,
    item: await frames.next(),
  });
  let command: ReturnType<typeof nextCommand> | undefined;
  let outbound = nextFrame();
  let frameNumber = 0;
  let captureNumber = 0;
  let turn = 1;
  let failure: { code: string; capture: number; turn: number } | undefined;
  let capture:
    | Extract<Awaited<ReturnType<typeof prepareCapture>>, { ok: true }>
    | undefined;
  let finalReceived = false;
  let ready = false;
  let sendClosed = false;
  let relayReason: string | undefined;
  const sentDirectories = new Set<string>();
  let cutoffDuringCapture = false;
  const sendUsage = approval
    ? 'send <capture-directory> or stop'
    : 'send <saved-reply-path> or stop';

  async function keepLateCapture(captureNumber: number) {
    const stem = 'capture-' + ordinal(captureNumber);
    const late = join(directory, 'late-' + stem);
    await mkdir(late);
    for (const suffix of [
      '-helper',
      '-dual',
      '.reply',
      '.json',
      '-verification.json',
    ]) {
      const name = stem + suffix;
      await rename(join(directory, name), join(late, name)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        },
      );
    }
    cutoffDuringCapture = true;
    sendClosed = true;
    child.stdin.end();
    console.log('MEASURED_DEADLINE_REACHED', late);
  }

  async function lockAttempt(
    captureNumber: number,
    code: string,
    nothingSent = false,
  ) {
    failure = { code, capture: captureNumber, turn };
    await writeJson(join(directory, 'attempt-lock.json'), {
      reason: 'capture-failure',
      ...failure,
      nothingSent,
    });
    console.log(
      'CAPTURE_FAILURE',
      ordinal(captureNumber),
      code,
      nothingSent ? '(nothing sent)' : '',
      '(locked; type stop)',
    );
  }

  try {
    for (;;) {
      const event = await Promise.race(
        command ? [outbound, command] : [outbound],
      );
      if (event.event === 'frame') {
        if (event.item.done) break;
        const { file, frame } = await saveFrame(
          directory,
          ++frameNumber,
          event.item.value,
        );
        console.log(
          'FRAME',
          file,
          frame.kind,
          frame.code ?? frame.reason ?? '',
        );
        if (frame.kind === 'relay-closed') {
          relayReason = frame.reason;
          finalReceived =
            frame.finalReceived === true && !frame.persistenceError;
          sendClosed = true;
          operator.close();
        }
        if (capture) {
          const code = await verifyCapture(directory, relayDir, capture);
          if (code === 'ENOENT' && relayReason === 'DEADLINE')
            await keepLateCapture(capture.captureNumber);
          else if (code) await lockAttempt(capture.captureNumber, code);
          else console.log('VERIFIED', ordinal(capture.captureNumber));
          turn++;
          capture = undefined;
        }
        if (frame.kind === 'final-retained') sendClosed = true;
        if (frame.kind === 'relay-bootstrap') {
          ready = true;
          console.log(
            'READY',
            directory,
            '(' + sendUsage + ')',
            'MEASURED_DEADLINE_UTC',
            clock.deadlineAt,
          );
          command = nextCommand();
        }
        outbound = nextFrame();
        continue;
      }

      if (event.item.done || event.item.value === 'stop') {
        sendClosed = true;
        child.stdin.end();
        command = undefined;
        continue;
      }
      const send = /^send (.+)$/u.exec(event.item.value);
      if (failure) {
        console.log('ATTEMPT_LOCKED', failure.code, '(only stop accepted)');
      } else if (Date.now() >= deadlineAt) {
        sendClosed = true;
        child.stdin.end();
        console.log('MEASURED_DEADLINE_REACHED');
      } else if (!ready || sendClosed || capture) {
        console.log('WAIT_FOR_RELAY');
      } else if (send?.[1]?.trim()) {
        let input = resolve(send[1].trim().replace(/^"([^"]+)"$/, '$1'));
        if (approval) {
          try {
            input = await realpath(input);
            if (!(await stat(input)).isDirectory()) {
              console.log(
                'CAPTURE_PATH_ERROR NOT_A_DIRECTORY (nothing sent; retype send)',
              );
              command = nextCommand();
              continue;
            }
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code === 'ENOENT' || code === 'ENOTDIR') {
              console.log(
                'CAPTURE_PATH_ERROR NOT_FOUND (nothing sent; retype send)',
              );
            } else {
              await lockAttempt(
                ++captureNumber,
                'DUAL_COPY_RECORD_INVALID',
                true,
              );
            }
            command = nextCommand();
            continue;
          }
        }
        ++captureNumber;
        let dualCopy: VerifiedDualCopy | undefined;
        let selected = input;
        if (approval) {
          const staged = join(
            directory,
            'capture-' + ordinal(captureNumber) + '-dual',
          );
          try {
            const key =
              process.platform === 'win32' ? input.toLowerCase() : input;
            if (sentDirectories.has(key))
              throw new Error('DUPLICATE_CAPTURE_INPUT');
            sentDirectories.add(key);
            await archiveHelperCapture(
              input,
              join(directory, 'capture-' + ordinal(captureNumber) + '-helper'),
            );
            dualCopy = await stageDualCopyCapture(input, staged, approval);
            selected = dualCopy.selected?.path ?? join(staged, 'whole.reply');
          } catch {
            await lockAttempt(captureNumber, 'DUAL_COPY_RECORD_INVALID', true);
            command = nextCommand();
            continue;
          }
        }
        const prepared = await prepareCapture(
          selected,
          directory,
          captureNumber,
          turn,
          dualCopy,
        );
        if (Date.now() >= deadlineAt) {
          await keepLateCapture(captureNumber);
        } else if (prepared.ok) {
          capture = prepared;
          await new Promise<void>((done, reject) => {
            child.stdin.write(
              Buffer.concat([prepared.line, Buffer.from('\n')]),
              (error) => (error ? reject(error) : done()),
            );
          }).catch((error: Error) => {
            childError = error;
            sendClosed = true;
          });
        } else {
          await lockAttempt(prepared.captureNumber, prepared.code, true);
        }
      } else {
        console.log('Use ' + sendUsage);
      }
      command = nextCommand();
    }
  } finally {
    if (!child.stdin.destroyed) child.stdin.end();
    operator.close();
    // If stdout handling itself fails, keep draining so the relay can close.
    child.stdout.resume();
    if (capture) {
      const code = await verifyCapture(directory, relayDir, capture);
      if (code) await lockAttempt(capture.captureNumber, code);
      else console.log('VERIFIED', ordinal(capture.captureNumber));
    }
  }
  const code = await childClosed;
  await writeJson(join(directory, 'operator-summary.json'), {
    reason: failure
      ? 'capture-failure'
      : cutoffDuringCapture
        ? 'DEADLINE'
        : (relayReason ?? 'relay-exited-without-closure'),
    clock,
    failure: failure ?? null,
    relayReason: relayReason ?? null,
    relayFinalReceived: finalReceived,
    finalReceived: finalReceived && !failure,
    relayExitCode: code,
  });
  if (childError) throw childError;
  if (code !== 0 || !relayReason || !finalReceived || failure)
    process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error('OPERATOR_ERROR', (error as Error).message);
  process.exitCode = 1;
}
