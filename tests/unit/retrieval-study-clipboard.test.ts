import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtemp,
  readFile,
  readdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'vitest';

const helper = fileURLToPath(
  new URL('../../evals/retrieval-study/capture-reply.ps1', import.meta.url),
);
const powershell = (
  process.platform === 'win32' ? ['pwsh', 'powershell.exe'] : ['pwsh']
).find(
  (shell) =>
    spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'])
      .status === 0,
);
const shellTest = powershell ? test : test.skip;
const fence = String.fromCharCode(96).repeat(3);
const framed = (text: string) => fence + 'json\r\n' + text + '\r\n' + fence;

async function harness() {
  const root = await mkdtemp(join(tmpdir(), 'rai-clipboard-test-'));
  const output = join(root, 'reply');
  const runner = join(root, 'runner.ps1');
  const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'";
  return {
    root,
    output,
    async run(
      sequence: string[],
      actions: string[],
      options = '',
      pauseAfterFirstCopySample = false,
    ) {
      await writeFile(
        runner,
        [
          '$ErrorActionPreference = "Stop"',
          'function Get-Clipboard { throw "FORBIDDEN_REAL_CLIPBOARD_READ" }',
          'function Set-Clipboard { throw "FORBIDDEN_REAL_CLIPBOARD_WRITE" }',
          '$values = @(' +
            sequence
              .map((value) => literal(Buffer.from(value).toString('base64')))
              .join(',') +
            ')',
          '$actions = @(' + actions.map(literal).join(',') + ')',
          '$testState = @{ index = 0; choice = 0; clears = 0; empty = $false; elapsedMs = 0; paused = $false }',
          '$writer = { param([string]$text) if ($text -ne "") { throw "NOT_CLEARED" }; $testState.clears++; $testState.empty = $true }',
          '$reader = { if ($testState.clears -eq 0) { throw "READ_BEFORE_CLEAR" }; if ($testState.empty) { $testState.empty = $false; return "" }; if ($testState.index -lt $values.Count) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($values[$testState.index++])) } }',
          // Advance logical time only when the helper requests another poll.
          '$clock = { $testState.elapsedMs / 1000.0 }',
          'function Start-Sleep { param([int]$Milliseconds) ' +
            (pauseAfterFirstCopySample
              ? 'if ($testState.index -eq 1 -and -not $testState.paused) { $testState.paused = $true; Write-Host "INJECTED_POLL_PAUSE"; Microsoft.PowerShell.Utility\\Start-Sleep -Milliseconds 1200 }; '
              : '') +
            '$testState.elapsedMs += $Milliseconds }',
          '$choose = { if ($testState.choice -lt $actions.Count) { return $actions[$testState.choice++] }; "abort" }',
          'try { & ' +
            literal(helper) +
            ' -OutputDirectory ' +
            literal(output) +
            ' -PollMilliseconds 25 -TimeoutSeconds 1 -ReadClipboard $reader -WriteClipboard $writer -ChooseCandidate $choose -GetMonotonicSeconds $clock ' +
            options +
            ' } finally { Write-Host ("CLEARS=" + $testState.clears) }',
        ].join('\n'),
      );
      return spawnSync(
        powershell!,
        ['-NoProfile', '-NonInteractive', '-File', runner],
        { encoding: 'utf8', timeout: 12000 },
      );
    },
    async approval(t: TestContext) {
      const path = join(root, 'fixture.json');
      await writeFile(
        path,
        JSON.stringify({
          route: 'whole-message-code-copy-exact',
          approved: true,
          record: 'synthetic-only',
        }),
      );
      t.onTestFinished(() => unlink(path));
      return '-ApprovalPath ' + literal(path);
    },
  };
}

shellTest(
  'keeps every candidate, detects an identical recopy after clearing, and compares only after explicit submit',
  { timeout: 20000 },
  async (t) => {
    const { output, run, approval } = await harness();
    const code = '{"note":"Synthetic 💡"}';
    const firstWhole = framed('wrong');
    const finalWhole = framed(code);
    const result = await run(
      [code, firstWhole, code, finalWhole],
      ['', 'code', 'whole', 'submit'],
      await approval(t),
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /CLEARS=4/);
    assert.match(result.stdout, /CAPTURE_DIRECTORY/);
    for (const [name, bytes] of [
      ['code.clipboard.reply', code],
      ['whole.clipboard.reply', firstWhole],
      ['code-02.clipboard.reply', code],
      ['whole-02.clipboard.reply', finalWhole],
      ['capture/code.reply', code],
      ['capture/whole.reply', finalWhole],
    ] as const)
      assert.deepEqual(await readFile(join(output, name)), Buffer.from(bytes));
    assert.equal(
      JSON.parse(
        await readFile(join(output, 'capture', 'capture.json'), 'utf8'),
      ).status,
      'accepted',
    );
    const duplicate = await run(['new'], ['submit']);
    assert.notEqual(duplicate.status, 0);
    assert.deepEqual(
      await readFile(join(output, 'code.clipboard.reply')),
      Buffer.from(code),
    );
  },
);

shellTest(
  'saves an unrelated whole copy and lets the comparator record the exact mismatch',
  { timeout: 20000 },
  async (t) => {
    const { output, run, approval } = await harness();
    const whole = framed('other content');
    const result = await run(
      ['not JSON', whole],
      ['submit'],
      await approval(t),
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /CAPTURE_DIRECTORY/);
    assert.match(result.stdout, /CLEARS=2/);
    assert.deepEqual(
      await readFile(join(output, 'whole.clipboard.reply')),
      Buffer.from(whole),
    );
    assert.equal(
      JSON.parse(
        await readFile(join(output, 'capture', 'capture.json'), 'utf8'),
      ).reason,
      'COPY_MISMATCH',
    );
  },
);

shellTest(
  'never saves study commands, send lines, or standalone paths and accepts non-JSON replies',
  { timeout: 20000 },
  async () => {
    const { output, run } = await harness();
    const rejected = [
      'capture-reply.ps1 -OutputDirectory x',
      '& ./evals/retrieval-study/capture-reply.ps1 -OutputDirectory x',
      '& "C:\\Program Files\\study\\capture-reply.ps1" -OutputDirectory x',
      'node --import tsx evals/retrieval-study/operate.ts --capture-approval=x',
      'send "C:\\scratch\\capture"',
      'stop',
      'Stop\r\n',
      'send "C:\\scratch\\capture"\n',
      'code',
      'whole',
      'submit',
      'abort',
      "$kit = 'evals/retrieval-study'",
      'CAPTURE_DIRECTORY "C:\\scratch\\capture"',
      '"C:\\scratch\\capture"',
      '\\\\server\\share\\capture',
      './results/study/capture',
      'results/study/capture',
      '/tmp/study/capture',
      'whole.clipboard.reply',
      'NEW_RESPONSE_DIRECTORY',
    ];
    const code = 'An unstructured code copy.';
    const whole = 'Yes / no.';
    const result = await run(
      [...rejected, code, ...rejected, whole],
      ['submit'],
      '',
      true,
    );
    assert.match(result.stdout, /INJECTED_POLL_PAUSE/);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      (result.stdout.match(/REJECT OPERATOR_TEXT/g) ?? []).length,
      2 * rejected.length,
    );
    assert.deepEqual(
      await readFile(join(output, 'code.clipboard.reply')),
      Buffer.from(code),
    );
    assert.deepEqual(
      await readFile(join(output, 'whole.clipboard.reply')),
      Buffer.from(whole),
    );
  },
);

shellTest(
  'stops measured capture when the deadline passes during a clipboard read',
  { timeout: 20000 },
  async () => {
    const { output, run } = await harness();
    const result = await run(
      ['synthetic', framed('synthetic')],
      ['submit'],
      "-DeadlineUtc '2026-12-03T09:00:00Z' -GetUtc { if ($testState.index) { [DateTimeOffset]'2026-12-03T09:00:00Z' } else { [DateTimeOffset]'2026-12-03T08:59:59Z' } }",
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /MEASURED_DEADLINE_REACHED/);
    assert.doesNotMatch(result.stdout, /CAPTURE_DIRECTORY/);
    assert.deepEqual(await readdir(output), []);
  },
);

shellTest(
  'binds Arm A start, cutoff and capture completion to the selected dual-copy record',
  { timeout: 20000 },
  async (t) => {
    const { output, run, approval } = await harness();
    const code = '{"note":"synthetic"}';
    const result = await run(
      [code, framed(code)],
      ['submit'],
      (await approval(t)) +
        " -AttemptStartedUtc '2026-12-03T08:00:00Z' -DeadlineUtc '2026-12-03T09:00:00Z' -GetUtc { [DateTimeOffset]'2026-12-03T08:59:59Z' }",
    );
    assert.equal(result.status, 0, result.stderr);
    const { createHash } = await import('node:crypto');
    const raw = await readFile(join(output, 'capture', 'capture.json'));
    const timing = JSON.parse(
      await readFile(join(output, 'capture', 'arm-a-timing.json'), 'utf8'),
    );
    assert.deepEqual(timing, {
      kind: 'citation-review-arm-a-timing@1',
      startedAt: '2026-12-03T08:00:00.000Z',
      deadlineAt: '2026-12-03T09:00:00.000Z',
      capturedAt: '2026-12-03T08:59:59.000Z',
      captureRecord: {
        bytes: raw.length,
        sha256: createHash('sha256').update(raw).digest('hex'),
      },
    });
  },
);

shellTest(
  'keeps Arm A comparison finishing at cutoff as diagnostic only',
  { timeout: 20000 },
  async (t) => {
    const { output, run, approval } = await harness();
    const code = '{"note":"synthetic"}';
    const record = join(output, 'capture', 'capture.json').replaceAll(
      "'",
      "''",
    );
    const status = await run(
      [code, framed(code)],
      ['submit'],
      (await approval(t)) +
        " -AttemptStartedUtc '2026-12-03T08:00:00Z' -DeadlineUtc '2026-12-03T09:00:00Z'" +
        " -GetUtc { if (Test-Path -LiteralPath '" +
        record +
        "') { [DateTimeOffset]'2026-12-03T09:00:00Z' } else { [DateTimeOffset]'2026-12-03T08:59:59Z' } }",
    );
    assert.notEqual(status.status, 0);
    assert.match(status.stdout, /^LATE_CAPTURE_DIRECTORY /mu);
    assert.doesNotMatch(status.stdout, /^CAPTURE_DIRECTORY /mu);
    assert.match(status.stderr, /MEASURED_DEADLINE_REACHED/);
    const timing = JSON.parse(
      await readFile(join(output, 'capture', 'arm-a-timing.json'), 'utf8'),
    );
    assert.equal(timing.capturedAt, timing.deadlineAt);
  },
);

shellTest(
  'supports a deliberate no-code copy and preserves first bytes on timeout or abort',
  { timeout: 20000 },
  async () => {
    const a = await harness();
    const whole = 'Visible response marker. The response has no block.\r\n';
    const captured = await a.run(
      ['wrong reply', whole, whole],
      ['submit'],
      "-NoCodeBlock -ExpectedText 'Visible response marker'",
    );
    assert.equal(captured.status, 0, captured.stderr);
    assert.match(captured.stdout, /CLEARS=2/);
    assert.deepEqual(
      await readFile(join(a.output, 'whole.clipboard.reply')),
      Buffer.from(whole),
    );
    await assert.rejects(stat(join(a.output, 'code.clipboard.reply')), {
      code: 'ENOENT',
    });
    const b = await harness();
    const timeout = await b.run(['unstructured'], []);
    assert.notEqual(timeout.status, 0);
    assert.match(timeout.stderr, /CAPTURE_TIMEOUT_WHOLE/);
    assert.deepEqual(
      await readFile(join(b.output, 'code.clipboard.reply')),
      Buffer.from('unstructured'),
    );
    const c = await harness();
    const aborted = await c.run(['scratch text', 'whole reply'], ['abort']);
    assert.notEqual(aborted.status, 0);
    assert.match(aborted.stderr, /CAPTURE_ABORTED/);
    assert.deepEqual(
      await readFile(join(c.output, 'whole.clipboard.reply')),
      Buffer.from('whole reply'),
    );
    await assert.rejects(stat(join(c.output, 'capture')), { code: 'ENOENT' });
  },
);

shellTest.each([
  [
    'a whole copy with a Send line',
    framed('First line.\r\nSend the next item.'),
    '',
  ],
  ['a whole copy ending in Stop', 'The explanation follows.\nStop', ''],
  [
    'a no-code reply with a Send line',
    'Visible marker.\rSend the next item.',
    "-NoCodeBlock -ExpectedText 'Visible marker'",
  ],
])('saves %s exactly as a candidate', async (_name, whole, options) => {
  const { output, run } = await harness();
  const result = await run(
    options ? [whole, whole] : ['Copy of the block.', whole],
    ['submit'],
    options,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /REJECT/);
  assert.deepEqual(
    await readFile(join(output, 'whole.clipboard.reply')),
    Buffer.from(whole),
  );
});

shellTest(
  'a no-code capture rejects an unrelated multiline copy before saving the matching copy exactly',
  { timeout: 20000 },
  async () => {
    const { output, run } = await harness();
    const selected = 'Visible marker.\r\nSend the next item.\r\nStop';
    const outcome = await run(
      [
        'unrelated reply\nSend the next item.',
        'Stop',
        'C:\\scratch\\capture',
        selected,
        'different multiline reply\nwithout the marker',
        selected,
      ],
      ['submit'],
      "-NoCodeBlock -ExpectedText 'Visible marker'",
    );
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.match(outcome.stdout, /REJECT NO_CODE_MARKER_MISMATCH/);
    assert.equal(
      (outcome.stdout.match(/REJECT OPERATOR_TEXT/g) ?? []).length,
      2,
    );
    assert.deepEqual(
      await readFile(join(output, 'whole.clipboard.reply')),
      Buffer.from(selected),
    );
  },
);

shellTest(
  'rehearsal preserves the first copy if the second is missing and submits a corrected copy of the same reply',
  { timeout: 20000 },
  async (t) => {
    const missing = await harness();
    const code = '{"kind":"final-review"}';
    const first = await missing.run(
      [code],
      ['submit'],
      await missing.approval(t),
    );
    assert.notEqual(first.status, 0);
    assert.match(first.stderr, /CAPTURE_TIMEOUT_WHOLE/);
    assert.doesNotMatch(first.stdout, /CAPTURE_DIRECTORY/);
    assert.deepEqual(
      await readFile(join(missing.output, 'code.clipboard.reply')),
      Buffer.from(code),
    );
    await assert.rejects(stat(join(missing.output, 'capture')), {
      code: 'ENOENT',
    });

    const corrected = await harness();
    const wrong = framed(code + ' ');
    const exact = framed(code);
    const final = await corrected.run(
      [code, wrong, exact],
      ['whole', 'submit'],
      await corrected.approval(t),
    );
    assert.equal(final.status, 0, final.stderr);
    assert.match(final.stdout, /CAPTURE_DIRECTORY/);
    assert.deepEqual(
      await readFile(join(corrected.output, 'whole.clipboard.reply')),
      Buffer.from(wrong),
    );
    assert.deepEqual(
      await readFile(join(corrected.output, 'whole-02.clipboard.reply')),
      Buffer.from(exact),
    );
    assert.deepEqual(
      await readFile(join(corrected.output, 'capture', 'whole.reply')),
      Buffer.from(exact),
    );
    assert.equal(
      JSON.parse(
        await readFile(
          join(corrected.output, 'capture', 'capture.json'),
          'utf8',
        ),
      ).status,
      'accepted',
    );
  },
);

test('every attempt sheet links to the four capture rehearsal cases', async () => {
  const docs = new URL('../../docs/retrieval-study/', import.meta.url);
  const runbook = await readFile(new URL('RUNBOOK.md', docs), 'utf8');
  assert.match(runbook, /^## Rehearse capture before a study attempt\r?$/mu);
  for (const title of [
    'Missing copy',
    'Wrong directory',
    'Changed copy',
    'Corrected copy',
  ])
    assert.ok(runbook.includes('**' + title + '.**'), title);

  const directory = new URL('run-pack/', docs);
  const sheets = (await readdir(directory)).filter((name) =>
    /^\d{2}-.*\.md$/u.test(name),
  );
  assert.equal(sheets.length, 9);
  for (const sheet of sheets) {
    const text = await readFile(new URL(sheet, directory), 'utf8');
    assert.match(
      text,
      /\]\(\.\.\/RUNBOOK\.md#rehearse-capture-before-a-study-attempt\)/u,
      sheet,
    );
  }
});

shellTest(
  'no-code mode clears for both whole candidates, retains recopy history, and records a byte mismatch',
  { timeout: 20000 },
  async (t) => {
    const { output, run, approval } = await harness();
    const first = 'Visible marker.\r\nSynthetic reply.';
    const changed = first + ' ';
    const result = await run(
      [first, 'unrelated\nsecond copy', first, changed],
      ['second', 'submit'],
      (await approval(t)) + " -NoCodeBlock -ExpectedText 'Visible marker'",
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /CLEARS=3/);
    assert.match(result.stdout, /REJECT NO_CODE_MARKER_MISMATCH/);
    assert.match(result.stdout, /CAPTURE_DIRECTORY/);
    for (const [name, text] of [
      ['whole.clipboard.reply', first],
      ['whole-second.clipboard.reply', first],
      ['whole-second-02.clipboard.reply', changed],
      ['capture/whole.reply', first],
      ['capture/second-whole.reply', changed],
    ] as const) {
      assert.deepEqual(await readFile(join(output, name)), Buffer.from(text));
    }
    const record = JSON.parse(
      await readFile(join(output, 'capture/capture.json'), 'utf8'),
    );
    assert.equal(record.reason, 'COPY_MISMATCH');
  },
);

shellTest(
  'no-code mode waits for a fresh second copy and retains the first on timeout',
  { timeout: 20000 },
  async () => {
    const { output, run } = await harness();
    const first = 'Visible marker. Synthetic reply.';
    const result = await run(
      [first],
      ['submit'],
      "-NoCodeBlock -ExpectedText 'Visible marker'",
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CAPTURE_TIMEOUT_WHOLE-SECOND/);
    assert.match(result.stdout, /CLEARS=2/);
    assert.deepEqual(
      await readFile(join(output, 'whole.clipboard.reply')),
      Buffer.from(first),
    );
    await assert.rejects(stat(join(output, 'capture')), { code: 'ENOENT' });
  },
);

test('all attempt sheets link the three manual whole-copy cases and the guide preserves the dry-run failures', async () => {
  const docs = new URL('../../docs/retrieval-study/', import.meta.url);
  const guide = await readFile(new URL('RUNBOOK.md', docs), 'utf8');
  assert.doesNotMatch(guide, /results\/dryrun2\/RECORD\.md/u);
  assert.match(guide, /an old clipboard watcher prevented delivery twice/u);
  assert.match(guide, /DUAL_COPY_RECORD_INVALID/u);
  assert.match(guide, /INVALID_RESPONSE_JSON/u);
  const titles = ['Matching pair', 'Mismatched pair', 'Malformed JSON'];
  for (const title of titles)
    assert.ok(guide.includes('**' + title + '.**'), title);
  const directory = new URL('run-pack/', docs);
  const sheets = (await readdir(directory)).filter((name) =>
    /^\d{2}-.*\.md$/u.test(name),
  );
  assert.equal(sheets.length, 9);
  for (const sheet of sheets) {
    const text = await readFile(new URL(sheet, directory), 'utf8');
    assert.match(text, /#rehearse-two-whole-message-copies/u, sheet);
    for (const title of titles)
      assert.ok(
        text.toLowerCase().includes(title.toLowerCase()),
        sheet + ': ' + title,
      );
  }
});
