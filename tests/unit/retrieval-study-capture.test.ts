import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'vitest';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { receipt, writeJson } from '../../evals/retrieval-study/capture.js';
import { convertDiagnostic } from '../../evals/retrieval-study/convert.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import {
  captureDualCopy,
  DUAL_COPY_ROUTE,
  verifyDualCopyCapture,
} from '../../evals/retrieval-study/dual-copy-capture.js';
import {
  checkSession,
  difference,
} from '../../evals/retrieval-study/check-session.js';

import { results } from '../../evals/retrieval-study/workspace.js';

const source = fileURLToPath(
  new URL('../../evals/retrieval-study/', import.meta.url),
);
const fixture = (name: string) => join(source, 'fixtures', name);
const readJson = async (path: string) =>
  JSON.parse(await readFile(path, 'utf8'));

async function start(
  t: TestContext,
  label: string,
  preload?: string,
  approval?: string,
  condition = 'mcp-generic',
) {
  const id = label + '-' + randomUUID().slice(0, 8);
  const path = join(results, 'sessions', id);
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      ...(preload ? ['--import', preload] : []),
      join(source, 'operate.ts'),
      '--session=' + id,
      '--condition=' + condition,
      '--draft=' + fixture('draft.json'),
      '--source-snapshot=' + fixture('snapshot.json'),
      ...(approval ? ['--capture-approval=' + approval] : []),
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill();
  });
  const closed = once(child, 'close');
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (value: string) => {
    stderr += value;
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  async function expectLine(pattern: RegExp) {
    const result = await lines.next();
    assert.equal(result.done, false, stderr);
    assert.match(result.value, pattern);
  }
  await expectLine(/^FRAME frame-01\.json relay-bootstrap/);
  await expectLine(/^READY .* MEASURED_DEADLINE_UTC \d{4}-\d{2}-\d{2}T/u);
  const send = (file: string) => child.stdin.write('send "' + file + '"\n');
  const expectExit = async (code: number) =>
    assert.equal((await closed)[0], code, stderr);
  return { path, child, expectLine, send, expectExit };
}

async function checkFrames(path: string, kinds: string[]) {
  for (const [index, kind] of kinds.entries()) {
    const key = 'frame-' + String(index + 1).padStart(2, '0');
    const file = key + '.json';
    const raw = await readFile(join(path, file));
    assert.equal(raw.at(-1), 10);
    assert.equal(JSON.parse(raw.toString()).kind, kind);
    assert.deepEqual(await readJson(join(path, key + '-receipt.json')), {
      file,
      kind,
      ...receipt(raw),
    });
  }
}

test(
  'synthetic B keeps one relay open across malformed, tool request and BOM/CRLF final replies',
  { timeout: 30000 },
  async (t) => {
    const { path, expectLine, send, expectExit } = await start(
      t,
      'synthetic-b',
    );
    const boot = await readJson(join(path, 'frame-01.json'));
    assert.equal(boot.condition, 'mcp-generic');
    assert.equal(boot.counts.bootstrap, 2);
    assert.equal(boot.limits.deadlineMs, 3600000);
    const clock = await readJson(join(path, 'operator-clock.json'));
    assert.equal(
      Date.parse(clock.deadlineAt) - Date.parse(clock.startedAt),
      3600000,
    );
    assert.equal(boot.configuration.previewTemplate.citationCommand, 'cite');

    send(fixture('malformed.reply'));
    await expectLine(
      /^FRAME frame-02\.json relay-error INVALID_RESPONSE_JSON$/,
    );
    await expectLine(/^VERIFIED 01/);
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-01-response.txt')),
      await readFile(fixture('malformed.reply')),
    );

    const request = join(path, 'synthetic-request.reply');
    await writeFile(
      request,
      JSON.stringify({
        kind: 'tool-requests',
        requests: [
          {
            name: 'rai_review_next_batch',
            arguments: { ...boot.handle, maxParagraphs: 20, maxBytes: 40000 },
          },
        ],
      }),
    );
    send(request);
    await expectLine(/^FRAME frame-03\.json tool-results/);
    await expectLine(/^VERIFIED 02/);
    const frame = await readJson(join(path, 'frame-03.json'));
    assert.equal(frame.counts.turns, 2);
    assert.equal(frame.counts.dispatched, 3);
    assert.ok(frame.results[0].result);
    assert.ok(!frame.results[0].result.isError);
    const batch = frame.results[0].result.structuredContent.result;
    assert.equal(typeof batch.id, 'string');
    assert.ok(batch.paragraphs.length > 0);

    const final = join(path, 'synthetic-bom-crlf.reply');
    const valid = await readFile(fixture('valid.reply'), 'utf8');
    const original = Buffer.from('\ufeff' + valid.replace(/\n/g, '\r\n'));
    await writeFile(final, original);
    send(final);
    await expectLine(/^FRAME frame-04\.json final-retained/);
    await expectLine(/^VERIFIED 03/);
    await expectLine(/^FRAME frame-05\.json relay-closed final-review$/);
    await expectExit(0);
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-03-response.txt')),
      original,
    );
    assert.deepEqual(
      await readJson(join(path, 'capture-03-verification.json')).then(
        (row) => row.expected.response,
      ),
      receipt(original),
    );
    await checkFrames(path, [
      'relay-bootstrap',
      'relay-error',
      'tool-results',
      'final-retained',
      'relay-closed',
    ]);
  },
);

test(
  'invalid UTF-8 locks the attempt and refuses a replacement send',
  { timeout: 30000 },
  async (t) => {
    const { path, child, expectLine, send, expectExit } = await start(
      t,
      'synthetic-lock-regression',
    );
    const invalid = join(path, 'invalid-utf8.reply');
    await writeFile(invalid, Buffer.from([0xff]));
    send(invalid);
    await expectLine(/^CAPTURE_FAILURE 01 INVALID_UTF8/);
    send(fixture('valid.reply'));
    await expectLine(/^ATTEMPT_LOCKED INVALID_UTF8/);
    child.stdin.write('stop\n');
    await expectLine(/^FRAME frame-02\.json relay-closed input-ended$/);
    await expectExit(1);
    assert.equal(
      (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
      0,
    );
    assert.deepEqual(
      await readFile(join(path, 'capture-01.reply')),
      Buffer.from([0xff]),
    );
    assert.ok(!(await readdir(path)).includes('capture-02.reply'));
    const summary = await readJson(join(path, 'operator-summary.json'));
    assert.equal(summary.reason, 'capture-failure');
    assert.equal(summary.failure.code, 'INVALID_UTF8');
    assert.equal(summary.relayReason, 'input-ended');
  },
);

const rejectedCaptures = [
  {
    label: 'response-limit',
    bytes: Buffer.alloc(2_000_001, 0x61),
    code: 'RESPONSE_LIMIT',
  },
  {
    label: 'line-limit',
    bytes: Buffer.alloc(1_100_000, 0x5c),
    code: 'CAPTURE_LINE_LIMIT',
  },
  { label: 'unreadable', bytes: null, code: 'RAW_COPY_FAILED' },
];
for (const { label, bytes, code } of rejectedCaptures) {
  test(
    label + ' locks without consuming a relay turn',
    { timeout: 30000 },
    async (t) => {
      const { path, child, expectLine, send, expectExit } = await start(
        t,
        'synthetic-' + label,
      );
      const file = join(path, 'input.reply');
      if (bytes) await writeFile(file, bytes);
      send(file);
      await expectLine(new RegExp('^CAPTURE_FAILURE 01 ' + code));
      const recorded = await readJson(join(path, 'capture-01.json'));
      assert.equal(recorded.status, 'capture-failure');
      assert.equal(recorded.intendedTurn, 1);
      if (bytes) {
        assert.equal(recorded.sha256, receipt(bytes).sha256);
        assert.deepEqual(await readFile(join(path, recorded.rawFile)), bytes);
      } else {
        assert.equal(recorded.error, 'ENOENT');
      }
      send(fixture('valid.reply'));
      await expectLine(new RegExp('^ATTEMPT_LOCKED ' + code));
      child.stdin.write('other command\n');
      await expectLine(new RegExp('^ATTEMPT_LOCKED ' + code));
      child.stdin.write('stop\n');
      await expectLine(/^FRAME frame-02\.json relay-closed input-ended$/);
      await expectExit(1);
      assert.ok(
        (await readdir(join(path, 'relay'))).every(
          (name) => !name.startsWith('turn-'),
        ),
      );
      assert.equal(
        (await readJson(join(path, 'operator-summary.json'))).failure.code,
        code,
      );
    },
  );
}

test(
  'relay byte mismatch locks against a subsequent send',
  { timeout: 30000 },
  async (t) => {
    // Inject a differing read of the first synthetic relay response in the verifier process.
    const hook = Buffer.from(
      `
    import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const read = fs.readFile;
    fs.readFile = async (path, ...options) => {
      const bytes = await read(path, ...options);
      return String(path).includes('synthetic-mismatch-') &&
        String(path).endsWith('turn-01-response.txt') ? Buffer.concat([bytes, Buffer.from('!')]) : bytes;
    };
    syncBuiltinESMExports();
  `,
    ).toString('base64');
    const { path, child, expectLine, send, expectExit } = await start(
      t,
      'synthetic-mismatch',
      'data:text/javascript;base64,' + hook,
    );
    send(fixture('malformed.reply'));
    await expectLine(
      /^FRAME frame-02\.json relay-error INVALID_RESPONSE_JSON$/,
    );
    await expectLine(/^CAPTURE_FAILURE 01 RELAY_BYTE_MISMATCH/);
    send(fixture('valid.reply'));
    await expectLine(/^ATTEMPT_LOCKED RELAY_BYTE_MISMATCH/);
    child.stdin.write('stop\n');
    await expectLine(/^FRAME frame-03\.json relay-closed input-ended$/);
    await expectExit(1);
    const summary = await readJson(join(path, 'operator-summary.json'));
    assert.equal(summary.reason, 'capture-failure');
    assert.equal(summary.failure.code, 'RELAY_BYTE_MISMATCH');
    assert.equal(summary.finalReceived, false);
    assert.equal(
      (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
      1,
    );
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-01-response.txt')),
      await readFile(fixture('malformed.reply')),
    );
  },
);

test(
  'operator stop closes stdin and preserves the incomplete run',
  { timeout: 30000 },
  async (t) => {
    const { path, child, expectLine, expectExit } = await start(
      t,
      'synthetic-stop',
    );
    child.stdin.write('stop\n');
    await expectLine(/^FRAME frame-02\.json relay-closed input-ended$/);
    await expectExit(1);
    const summary = await readJson(join(path, 'relay', 'summary.json'));
    assert.equal(summary.finalReceived, false);
    assert.equal(summary.counts.turns, 0);
  },
);

test('real-session verifier distinguishes identity, line endings and content for both exports', async () => {
  for (const name of ['valid', 'malformed'] as const) {
    const result = await checkSession(name, [
      fixture(name + '.reply'),
      fixture(name + '.reply'),
    ]);
    assert.equal(result.result, 'PASS');
    assert.equal(result.betweenRoutes, 'identical');
    assert.equal(
      result.expected.outcome,
      name === 'valid' ? 'final-review' : 'INVALID_RESPONSE_JSON',
    );
  }
  assert.equal(
    difference(Buffer.from('a\nb'), Buffer.from('a\r\nb')),
    'line-endings-only',
  );
  assert.equal(
    difference(Buffer.from('a\nb'), Buffer.from('z\r\nb')),
    'content-difference',
  );
  assert.equal(
    difference(Buffer.from('a\nb'), Buffer.from('\ufeffa\nb')),
    'content-difference',
  );
  const result = await checkSession('valid', [
    fixture('valid.reply'),
    fixture('malformed.reply'),
  ]);
  assert.equal(result.result, 'FAIL');
  assert.equal(result.exports[0]?.result, 'PASS');
  assert.equal(result.exports[1]?.result, 'FAIL');
  assert.equal(result.betweenRoutes, 'content-difference');
});

async function proposedApproval(
  t: TestContext,
  allowIdenticalBareJson?: boolean,
) {
  const directory = await mkdtemp(join(tmpdir(), 'rai-dual-feeder-'));
  const path = join(directory, 'synthetic-approval.json');
  await writeFile(
    path,
    JSON.stringify({
      route: DUAL_COPY_ROUTE,
      approved: true,
      record: 'synthetic-feeder',
      allowIdenticalBareJson,
    }),
  );
  t.onTestFinished(() => unlink(path));
  return path;
}

async function captureFixture(
  approvalPath: string,
  directory: string,
  id: string,
  whole: Buffer,
  code?: Buffer,
) {
  const wholePath = join(directory, id + '-whole.reply');
  const codePath =
    code === undefined ? undefined : join(directory, id + '-code.reply');
  await writeFile(wholePath, whole);
  if (codePath && code !== undefined) await writeFile(codePath, code);
  const outDir = join(directory, id);
  const result = await captureDualCopy({
    approvalPath,
    wholePath,
    codePath,
    outDir,
  });
  assert.notEqual(result.status, 'disabled');
  return outDir;
}
const fenced = (text: string) =>
  Buffer.from('\x60\x60\x60json\n' + text + '\n\x60\x60\x60');

test(
  'the feeder counts a parser-acceptable nonconforming whole copy and selects the code copy on agreement',
  { timeout: 30000 },
  async (t) => {
    const approval = await proposedApproval(t);
    const { path, expectLine, send, expectExit } = await start(
      t,
      'dual-copy-invalid',
      undefined,
      approval,
    );
    const bytes = Buffer.from('{"kind":"final-review"}\r\n');
    send(await captureFixture(approval, path, 'invalid', bytes));
    await expectLine(
      /^FRAME frame-02\.json relay-error INVALID_RESPONSE_JSON$/,
    );
    await expectLine(/^VERIFIED 01/);
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-01-response.txt')),
      bytes,
    );
    assert.deepEqual(
      await readFile(join(path, 'capture-01-dual', 'whole.reply')),
      bytes,
    );
    const frame = await readJson(join(path, 'frame-02.json'));
    assert.equal(frame.counts.turns, 1);
    assert.equal(frame.counts.dispatched, 2);
    const code = '{"kind":"final-review"}';
    send(
      await captureFixture(
        approval,
        path,
        'accepted',
        fenced(code),
        Buffer.from(code),
      ),
    );
    await expectExit(0);
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-02-response.txt')),
      Buffer.from(code),
    );
  },
);

test(
  'the feeder records a dual-copy failure with no relay turn',
  { timeout: 30000 },
  async (t) => {
    const approval = await proposedApproval(t);
    const { path, child, expectLine, send, expectExit } = await start(
      t,
      'dual-copy-failure',
      undefined,
      approval,
    );
    const bytes = fenced('{"kind":"final-review"}');
    send(
      await captureFixture(
        approval,
        path,
        'mismatch',
        bytes,
        Buffer.from('{}'),
      ),
    );
    await expectLine(/^CAPTURE_FAILURE 01 DUAL_COPY_FAILURE /);
    assert.deepEqual(await readFile(join(path, 'capture-01.reply')), bytes);
    assert.equal(
      (await readJson(join(path, 'attempt-lock.json'))).nothingSent,
      true,
    );
    child.stdin.write('stop\n');
    await expectExit(1);
    assert.equal(
      (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
      0,
    );
  },
);

test(
  'a tampered copy in a capture directory locks the feeder before dispatch',
  { timeout: 30000 },
  async (t) => {
    const approval = await proposedApproval(t);
    const { path, child, expectLine, send, expectExit } = await start(
      t,
      'dual-copy-tampered',
      undefined,
      approval,
    );
    const dir = await captureFixture(
      approval,
      path,
      'tampered',
      fenced('{}'),
      Buffer.from('{}'),
    );
    await writeFile(join(dir, 'whole.reply'), 'different bytes');
    send(dir);
    await expectLine(/^CAPTURE_FAILURE 01 DUAL_COPY_RECORD_INVALID /);
    child.stdin.write('stop\n');
    await expectExit(1);
    assert.equal(
      (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
      0,
    );
  },
);

test(
  'a missing or non-directory approval-route path can be retyped without using a capture or relay turn',
  { timeout: 30000 },
  async (t) => {
    const approval = await proposedApproval(t);
    const { path, expectLine, send, expectExit } = await start(
      t,
      'dual-copy-path-retry',
      undefined,
      approval,
    );
    send(join(path, 'misspelled-directory'));
    await expectLine(
      /^CAPTURE_PATH_ERROR NOT_FOUND \(nothing sent; retype send\)$/,
    );
    const file = join(path, 'raw.reply');
    const body = Buffer.from('{"kind":"final-review"}');
    await writeFile(file, body);
    send(file);
    await expectLine(
      /^CAPTURE_PATH_ERROR NOT_A_DIRECTORY \(nothing sent; retype send\)$/,
    );
    assert.ok(
      !(await readdir(path)).some(
        (name) => name.startsWith('capture-0') || name === 'attempt-lock.json',
      ),
    );
    send(
      await captureFixture(
        approval,
        path,
        'corrected-directory',
        fenced(body.toString()),
        body,
      ),
    );
    await expectLine(/^FRAME frame-02\.json final-retained/);
    await expectLine(/^VERIFIED 01/);
    await expectExit(0);
    assert.equal(
      (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
      1,
    );
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-01-response.txt')),
      body,
    );
  },
);

for (const enabled of [false, true])
  test(
    'the feeder and converter follow the pinned bare-copy mode ' + enabled,
    { timeout: 30000 },
    async (t) => {
      const approval = await proposedApproval(t, enabled);
      const { path, expectLine, send, expectExit } = await start(
        t,
        'bare-mode-' + enabled,
        undefined,
        approval,
      );
      const valid = JSON.stringify(
        JSON.parse(
          (await readFile(fixture('valid.reply'), 'utf8'))
            .trim()
            .split(/\r?\n/u)
            .slice(1, -1)
            .join('\n'),
        ),
      );
      const invalid = Buffer.from('{"kind":"final-review",}');
      const validBytes = Buffer.from(valid);
      const first = await captureFixture(
        approval,
        path,
        'bad-bare',
        invalid,
        invalid,
      );
      send(first);
      await expectLine(
        /^FRAME frame-02\.json relay-error INVALID_RESPONSE_JSON$/,
      );
      await expectLine(/^VERIFIED 01/);
      const second = await captureFixture(
        approval,
        path,
        'good-bare',
        validBytes,
        validBytes,
      );
      send(second);
      if (!enabled) {
        await expectLine(
          /^FRAME frame-03\.json relay-error INVALID_RESPONSE_JSON$/,
        );
        await expectLine(/^VERIFIED 02/);
        send(
          await captureFixture(
            approval,
            path,
            'good-fenced',
            fenced(valid),
            validBytes,
          ),
        );
      } else {
        await expectLine(/^FRAME frame-03\.json final-retained/);
        await expectLine(/^VERIFIED 02/);
      }
      await expectExit(0);
      assert.equal(
        (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
        enabled ? 2 : 3,
      );
      const marker = join(path, 'capture-route.json');
      const routeReceipt = await readJson(marker);
      assert.equal(routeReceipt.allowIdenticalBareJson ?? false, enabled);
      const initial = await readJson(join(first, 'capture.json'));
      assert.equal(initial.relayParse, 'INVALID_RESPONSE_JSON');
      assert.equal(initial.status, 'format-failure');
      const receiptPath = join(second, 'capture.json');
      assert.equal(
        (await readJson(receiptPath)).status,
        enabled ? 'accepted' : 'format-failure',
      );
      const draft = await readFile(fixture('draft.json'));
      const snapshot = await readFile(fixture('snapshot.json'));
      const revision = prepareCitationParagraphs(
        JSON.parse(draft.toString()),
      ).revision;
      const plan = join(path, 'capture-plan.json');
      await writeJson(plan, {
        kind: 'citation-review-observation-plan@1',
        drafts: [
          {
            id: 'fixture',
            draft: { path: fixture('draft.json'), ...receipt(draft) },
            snapshot: { path: fixture('snapshot.json'), ...receipt(snapshot) },
            revision,
          },
        ],
        attempts: [
          {
            id: 'ordinary',
            arm: 'A',
            draftId: 'fixture',
            captureDirectory: second,
          },
          {
            id: 'tool',
            arm: 'B',
            draftId: 'fixture',
            operatorSession: path,
            relayRun: join(path, 'relay'),
          },
        ],
      });
      const id = randomUUID().slice(0, 8);
      const { report } = await convertDiagnostic(plan, 'bare-mode-' + id);
      assert.equal(
        report.attempts[0]!.firstFinal!.observations.status,
        enabled ? 'valid' : 'invalid',
      );
      const tool = report.attempts[1]!;
      assert.equal(tool.firstFinal!.observations.status, 'invalid');
      assert.equal(tool.relayAcceptedFinal!.capture.turn, enabled ? 2 : 3);
      assert.equal(tool.relayAcceptedFinal!.observations.status, 'valid');
      if (enabled) delete routeReceipt.allowIdenticalBareJson;
      else routeReceipt.allowIdenticalBareJson = true;
      await writeFile(marker, JSON.stringify(routeReceipt));
      await assert.rejects(
        convertDiagnostic(plan, 'bare-tampered-' + id),
        /DUAL_COPY_RECORD_INVALID|DUAL_COPY_DISPOSITION_MISMATCH/,
      );
    },
  );

test(
  'the feeder preserves the original helper directory separately from the verified selection',
  { timeout: 30000 },
  async (t) => {
    const approval = await proposedApproval(t);
    const { path, expectLine, send, expectExit } = await start(
      t,
      'dual-copy-helper-archive',
      undefined,
      approval,
    );
    const helper = join(path, 'helper-output');
    await mkdir(helper);
    const code = Buffer.from('{"kind":"final-review"}');
    const whole = fenced(code.toString());
    const candidates = {
      'code.clipboard.reply': Buffer.from('first wrong code copy'),
      'code-02.clipboard.reply': code,
      'whole.clipboard.reply': whole,
      'interrupted.partial': Buffer.from([0x61, 0x0d, 0x0a, 0xff]),
    };
    for (const [name, bytes] of Object.entries(candidates))
      await writeFile(join(helper, name), bytes);
    const selected = join(helper, 'capture');
    await captureDualCopy({
      approvalPath: approval,
      codePath: join(helper, 'code-02.clipboard.reply'),
      wholePath: join(helper, 'whole.clipboard.reply'),
      outDir: selected,
    });
    await writeFile(
      join(selected, 'incomplete.partial'),
      Buffer.from([0, 0xff]),
    );
    send(selected);
    await expectLine(/^FRAME frame-02\.json final-retained/);
    await expectLine(/^VERIFIED 01/);
    await expectExit(0);
    const archived = join(path, 'capture-01-helper');
    for (const [name, bytes] of Object.entries(candidates)) {
      assert.deepEqual(await readFile(join(archived, name)), bytes);
      assert.deepEqual(await readFile(join(helper, name)), bytes);
    }
    for (const name of await readdir(selected))
      assert.deepEqual(
        await readFile(join(archived, 'capture', name)),
        await readFile(join(selected, name)),
      );
    assert.deepEqual((await readdir(join(path, 'capture-01-dual'))).sort(), [
      'capture.json',
      'code.reply',
      'whole.reply',
    ]);
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-01-response.txt')),
      code,
    );
  },
);

for (const reason of ['MISSING_CODE_COPY', 'COPY_MISMATCH'] as const)
  test(
    'rehearsal retries a wrong directory before recording ' + reason,
    { timeout: 30000 },
    async (t) => {
      const approval = await proposedApproval(t);
      const { path, child, send, expectLine, expectExit } = await start(
        t,
        'dry-run-' + reason.toLowerCase().replaceAll('_', '-'),
        undefined,
        approval,
      );
      const visible = '{"kind":"final-review"}';
      const selected = await captureFixture(
        approval,
        path,
        'capture-fixture',
        fenced(visible),
        reason === 'COPY_MISMATCH' ? Buffer.from(visible + ' ') : undefined,
      );
      send(join(path, 'wrong-location'));
      await expectLine(
        /^CAPTURE_PATH_ERROR NOT_FOUND \(nothing sent; retype send\)$/,
      );
      const listing = await readdir(path);
      assert.ok(
        !listing.includes('attempt-lock.json') &&
          !listing.includes('capture-01-dual'),
      );
      send(selected);
      await expectLine(/^CAPTURE_FAILURE 01 DUAL_COPY_FAILURE /);
      child.stdin.write('stop\n');
      await expectExit(1);
      assert.equal(
        (await readJson(join(path, 'capture-01-dual', 'capture.json'))).reason,
        reason,
      );
      assert.equal(
        (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
        0,
      );
    },
  );

test('whole-message pairs enforce exact bytes, approval mode, parser outcome, and both retained hashes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'rai-whole-pair-test-'));
  const strict = await proposedApproval(t, false);
  const enabled = await proposedApproval(t, true);
  const bare = '{"kind":"final-review"}';
  for (const [id, approvalPath, first, second, status, reason] of [
    ['strict', strict, bare, bare, 'format-failure', 'INVALID_FENCE'],
    ['bare', enabled, bare, bare, 'accepted', undefined],
    [
      'fenced',
      strict,
      fenced(bare).toString(),
      fenced(bare).toString(),
      'accepted',
      undefined,
    ],
    [
      'malformed',
      enabled,
      bare.slice(0, -1),
      bare.slice(0, -1),
      'format-failure',
      'INVALID_FENCE',
    ],
    [
      'mismatch',
      enabled,
      bare,
      bare + '\\r\\n',
      'capture-failure',
      'COPY_MISMATCH',
    ],
  ] as const) {
    const wholePath = join(root, id + '-whole');
    const secondWholePath = join(root, id + '-second');
    const outDir = join(root, id);
    await writeFile(wholePath, first);
    await writeFile(secondWholePath, second);
    const result = await captureDualCopy({
      approvalPath,
      wholePath,
      secondWholePath,
      outDir,
    });
    assert.equal(result.status, status, id);
    assert.equal('reason' in result ? result.reason : undefined, reason, id);
    assert.deepEqual(
      await readFile(join(outDir, 'second-whole.reply')),
      Buffer.from(second),
    );
    const verified = await verifyDualCopyCapture(outDir);
    assert.equal(verified.record.status, status);
    if (status !== 'capture-failure')
      assert.deepEqual(verified.selected?.bytes, Buffer.from(first));
    await writeFile(join(outDir, 'second-whole.reply'), second + ' ');
    await assert.rejects(
      verifyDualCopyCapture(outDir),
      /DUAL_COPY_RECORD_INVALID/,
    );
  }
});

for (const [arm, condition] of [
  ['B', 'mcp-generic'],
  ['C', 'mcp-rai'],
] as const) {
  for (const format of ['bare', 'fenced', 'code-box'] as const) {
    test(
      'Arm A and Arm ' +
        arm +
        ' retain matching ' +
        format +
        ' replies and reject malformed JSON',
      { timeout: 30000 },
      async (t) => {
        const approvalPath = await proposedApproval(t, format !== 'code-box');
        const { path, expectLine, send, expectExit } = await start(
          t,
          'whole-parity-' + arm.toLowerCase() + '-' + format,
          undefined,
          approvalPath,
          condition,
        );
        const json = JSON.stringify(
          JSON.parse(
            (await readFile(fixture('valid.reply'), 'utf8'))
              .trim()
              .split(/\r?\n/u)
              .slice(1, -1)
              .join('\n'),
          ),
        );
        async function comparison(name: string, body: string) {
          if (format === 'code-box')
            return captureFixture(
              approvalPath,
              path,
              name,
              fenced(body),
              Buffer.from(body),
            );
          const bytes = format === 'fenced' ? fenced(body) : Buffer.from(body);
          const wholePath = join(path, name + '-first.txt');
          const secondWholePath = join(path, name + '-second.txt');
          const outDir = join(path, name);
          await writeFile(wholePath, bytes);
          await writeFile(secondWholePath, bytes);
          await captureDualCopy({
            approvalPath,
            wholePath,
            secondWholePath,
            outDir,
          });
          return outDir;
        }

        const malformed = '{"kind":"final-review",}';
        send(await comparison('relay-malformed', malformed));
        await expectLine(
          /^FRAME frame-02\.json relay-error INVALID_RESPONSE_JSON$/,
        );
        await expectLine(/^VERIFIED 01/);
        send(await comparison('relay-valid', json));
        await expectLine(/^FRAME frame-03\.json final-retained/);
        await expectLine(/^VERIFIED 02/);
        await expectExit(0);
        const validCapture = await comparison('ordinary-valid', json);
        const malformedCapture = await comparison(
          'ordinary-malformed',
          malformed,
        );
        const draft = await readFile(fixture('draft.json'));
        const snapshot = await readFile(fixture('snapshot.json'));
        const plan = join(path, 'whole-pair-plan.json');
        await writeJson(plan, {
          kind: 'citation-review-observation-plan@1',
          drafts: [
            {
              id: 'fixture',
              draft: { path: fixture('draft.json'), ...receipt(draft) },
              snapshot: {
                path: fixture('snapshot.json'),
                ...receipt(snapshot),
              },
              revision: prepareCitationParagraphs(JSON.parse(draft.toString()))
                .revision,
            },
          ],
          attempts: [
            {
              id: 'ordinary-valid',
              arm: 'A',
              draftId: 'fixture',
              captureDirectory: validCapture,
            },
            {
              id: 'ordinary-malformed',
              arm: 'A',
              draftId: 'fixture',
              captureDirectory: malformedCapture,
            },
            {
              id: 'tool',
              arm,
              draftId: 'fixture',
              operatorSession: path,
              relayRun: join(path, 'relay'),
            },
          ],
        });
        const id = randomUUID().slice(0, 8);
        const { report } = await convertDiagnostic(plan, 'whole-parity-' + id);
        assert.equal(
          report.attempts[0]!.firstFinal!.observations.status,
          'valid',
        );
        assert.equal(
          report.attempts[1]!.firstFinal!.observations.status,
          'invalid',
        );
        assert.equal(
          report.attempts[2]!.firstFinal!.observations.status,
          'invalid',
        );
        assert.equal(
          report.attempts[2]!.relayAcceptedFinal!.observations.status,
          'valid',
        );
        assert.deepEqual(
          await readFile(join(path, 'relay', 'turn-02-response.txt')),
          format === 'fenced' ? fenced(json) : Buffer.from(json),
        );

        if (format !== 'code-box') {
          const retained = 'second-whole.reply';
          const a = join(validCapture, retained);
          const original = await readFile(a);
          await writeFile(a, Buffer.concat([original, Buffer.from(' ')]));
          await assert.rejects(
            convertDiagnostic(plan, 'pair-tampered-a-' + id),
            /DUAL_COPY_RECORD_INVALID/,
          );
          await writeFile(a, original);
          await unlink(join(path, 'capture-02-dual', retained));
          await assert.rejects(
            convertDiagnostic(plan, 'pair-tampered-relay-' + id),
            /DUAL_COPY_RECORD_INVALID/,
          );
        }
      },
    );
  }
}

test(
  'the feeder retains both mismatched whole copies and all helper candidates without sending a turn',
  { timeout: 30000 },
  async (t) => {
    const approvalPath = await proposedApproval(t, true);
    const { path, child, send, expectLine, expectExit } = await start(
      t,
      'whole-pair-mismatch',
      undefined,
      approvalPath,
    );
    const helper = join(path, 'synthetic-helper');
    await mkdir(helper);
    const wholePath = join(helper, 'whole.clipboard.reply');
    const secondWholePath = join(helper, 'whole-second.clipboard.reply');
    const outDir = join(helper, 'capture');
    const primary = Buffer.from('{"kind":"final-review"}');
    const secondary = Buffer.concat([primary, Buffer.from(' ')]);
    await writeFile(wholePath, primary);
    await writeFile(secondWholePath, secondary);
    await writeFile(join(helper, 'whole-second-02.clipboard.reply'), primary);
    await captureDualCopy({ approvalPath, wholePath, secondWholePath, outDir });
    send(outDir);
    await expectLine(/^CAPTURE_FAILURE 01 DUAL_COPY_FAILURE /);
    child.stdin.write('stop\n');
    await expectExit(1);
    const staged = join(path, 'capture-01-dual');
    assert.equal(
      (await verifyDualCopyCapture(staged)).record.status,
      'capture-failure',
    );
    assert.deepEqual(await readFile(join(staged, 'whole.reply')), primary);
    assert.deepEqual(
      await readFile(join(staged, 'second-whole.reply')),
      secondary,
    );
    assert.deepEqual(
      await readFile(
        join(path, 'capture-01-helper', 'whole-second-02.clipboard.reply'),
      ),
      primary,
    );
    assert.equal(
      (await readJson(join(path, 'relay', 'summary.json'))).counts.turns,
      0,
    );
  },
);

// These fixtures cover classifier inputs. The saved file names do not establish which control was used.
const savedClipboardByteFixtures = [
  {
    name: 'pair1',
    wholePair: true,
    bytes: Buffer.from(
      '{\\\n&#x20; "kind": "final-review",\\\n&#x20; "note": "pair-match"\\\n}',
    ),
    hash: 'f535755d1a8f6f53a704e129a8c4602b93b97dcbfc247bfe26d00d551b020428',
    whenEnabled: 'format-failure',
    selected: 'whole.reply',
    relayParse: 'INVALID_RESPONSE_JSON',
  },
  {
    name: 'pair1b',
    wholePair: true,
    bytes: Buffer.from('{"kind":"final-review","note":"pair-compact"}'),
    hash: '348abe938c2af362a91ba835dc38901796cf743630056beca0044506600f34d0',
    whenEnabled: 'accepted',
    selected: 'whole.reply',
    relayParse: 'final-review',
  },
  {
    name: 'pair1c',
    wholePair: false,
    bytes: Buffer.from(
      '{\n  "kind": "final-review",\n  "note": "pair-fenced"\n}',
    ),
    hash: '04a9764f9240b6cb8f61684a4a9d307071a1ccd5ccf61ccb87ac61a23689068f',
    whenEnabled: 'accepted',
    selected: 'code.reply',
    relayParse: 'final-review',
  },
] as const;

for (const sample of savedClipboardByteFixtures) {
  test('reclassifies the saved bytes from ' + sample.name, async (t) => {
    assert.equal(receipt(sample.bytes).sha256, sample.hash);
    const root = await mkdtemp(join(tmpdir(), 'rai-real-control-fixture-'));
    const wholePath = join(root, 'whole.clipboard.reply');
    const otherPath = join(root, 'other.clipboard.reply');
    await writeFile(wholePath, sample.bytes);
    await writeFile(otherPath, sample.bytes);

    for (const allowBare of [false, true]) {
      const approvalPath = await proposedApproval(t, allowBare);
      const outDir = join(root, allowBare ? 'enabled' : 'strict');
      await captureDualCopy({
        approvalPath,
        wholePath,
        ...(sample.wholePair
          ? { secondWholePath: otherPath }
          : { codePath: otherPath }),
        outDir,
      });
      const { record, selected } = await verifyDualCopyCapture(outDir);
      const status = allowBare ? sample.whenEnabled : 'format-failure';
      assert.equal(record.status, status);
      assert.equal(record.codeAttempted, !sample.wholePair);
      assert.deepEqual(record.whole, receipt(sample.bytes));
      assert.deepEqual(
        await readFile(
          join(outDir, sample.wholePair ? 'second-whole.reply' : 'code.reply'),
        ),
        sample.bytes,
      );
      assert.deepEqual(selected?.bytes, sample.bytes);
      assert.equal(
        selected?.path,
        join(outDir, allowBare ? sample.selected : 'whole.reply'),
      );
      if (record.status === 'format-failure') {
        assert.equal(record.reason, 'INVALID_FENCE');
        assert.equal(record.relayParse, sample.relayParse);
      }

      if (sample.name === 'pair1c' && allowBare) {
        await writeFile(
          join(outDir, 'whole.reply'),
          Buffer.from(sample.bytes.toString('hex')),
        );
        await assert.rejects(
          verifyDualCopyCapture(outDir),
          /DUAL_COPY_RECORD_INVALID/,
        );
      }
    }
  });
}

for (const sample of [
  {
    id: 'pairA-120057',
    wholePin: {
      bytes: 63,
      sha256:
        'd458424bd98e36aa3dabaa774c0aea6ea00725ebe99abe1cc766626d29183d09',
    },
    otherName: 'code.reply',
    otherPin: {
      bytes: 55,
      sha256:
        '9bebef61456df4b4315f4cc1e075f4b09c341e36eb97ed68af6c8c040fcfe4a7',
    },
  },
  {
    id: 'pairB-120232',
    wholePin: {
      bytes: 67,
      sha256:
        '6c89310ea744639970443dfd7a03df19ef654d548463d906a63c43a56aca2150',
    },
    otherName: 'second-whole.reply',
    otherPin: {
      bytes: 67,
      sha256:
        '6c89310ea744639970443dfd7a03df19ef654d548463d906a63c43a56aca2150',
    },
  },
  {
    id: 'pair1k2',
    wholePin: {
      bytes: 1100,
      sha256:
        '978bbd52ea1e52fbd55c55405e873592bb302c7190008e861a47561226f2e71d',
    },
    otherName: 'code.reply',
    otherPin: {
      bytes: 1092,
      sha256:
        '9ce4b038c3c546044fdea26f6186224a1429ef63db45b2cafe0e2b7c46a8d3b0',
    },
  },
] as const) {
  test(
    'replays the confirmed Copy exports in strict mode for ' + sample.id,
    async (t) => {
      const prefix = 'strict-' + sample.id + '-';
      const wholePath = fixture(prefix + 'whole.reply');
      const otherPath = fixture(prefix + sample.otherName);
      const [whole, other] = await Promise.all([
        readFile(wholePath),
        readFile(otherPath),
      ]);
      assert.deepEqual(receipt(whole), sample.wholePin);
      assert.deepEqual(receipt(other), sample.otherPin);

      const wholePair = sample.otherName === 'second-whole.reply';
      const approvalPath = await proposedApproval(t, false);
      const root = await mkdtemp(
        join(tmpdir(), 'rai-confirmed-control-fixture-'),
      );
      const outDir = join(root, 'capture');
      await captureDualCopy({
        approvalPath,
        wholePath,
        ...(wholePair
          ? { secondWholePath: otherPath }
          : { codePath: otherPath }),
        outDir,
      });
      const { record, selected } = await verifyDualCopyCapture(outDir, {
        record: 'synthetic-feeder',
        allowIdenticalBareJson: false,
      });
      assert.equal('allowIdenticalBareJson' in record, false);
      assert.deepEqual(record.whole, sample.wholePin);
      if (wholePair) {
        assert.deepEqual(whole, other);
        assert.equal(record.status, 'format-failure');
        assert.equal(record.reason, 'INVALID_FENCE');
        assert.equal(record.relayParse, 'INVALID_RESPONSE_JSON');
        assert.deepEqual(selected?.bytes, whole);
      } else {
        const fence = Buffer.from([96, 96, 96, 10]);
        assert.deepEqual(
          whole,
          Buffer.concat([fence, other, Buffer.from([10, 96, 96, 96])]),
        );
        assert.equal(record.status, 'accepted');
        assert.equal(record.inputFile, 'code.reply');
        assert.deepEqual(selected?.bytes, other);
      }
    },
  );
}

test(
  'a truncated fenced reply is retained as a format failure with one turn and no response-driven calls',
  { timeout: 30000 },
  async (t) => {
    const approval = await proposedApproval(t);
    const { path, child, send, expectLine, expectExit } = await start(
      t,
      'truncated-fenced',
      undefined,
      approval,
    );
    const payload = '{"kind":"final-review"';
    const whole = fenced(payload);
    const capture = await captureFixture(
      approval,
      path,
      'capture',
      whole,
      Buffer.from(payload),
    );
    const { record, selected } = await verifyDualCopyCapture(capture);
    assert.equal(record.status, 'format-failure');
    assert.equal(record.reason, 'INVALID_RESPONSE_JSON');
    assert.equal(record.relayParse, 'INVALID_RESPONSE_JSON');
    assert.deepEqual(selected?.bytes, whole);

    send(capture);
    await expectLine(
      /^FRAME frame-02\.json relay-error INVALID_RESPONSE_JSON$/,
    );
    await expectLine(/^VERIFIED 01/);
    child.stdin.write('stop\n');
    await expectLine(/^FRAME frame-03\.json relay-closed input-ended$/);
    await expectExit(1);
    const { counts } = await readJson(join(path, 'relay', 'summary.json'));
    assert.equal(counts.turns, 1);
    assert.equal(counts.requested, 0);
    assert.equal(counts.dispatched, counts.bootstrap);
    assert.deepEqual(
      await readFile(join(path, 'relay', 'turn-01-response.txt')),
      whole,
    );
  },
);
