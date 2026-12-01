import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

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

async function harness() {
  const root = await mkdtemp(join(tmpdir(), 'rai-clipboard-test-'));
  const output = join(root, 'reply');
  const runner = join(root, 'runner.ps1');
  return {
    root,
    output,
    async run(sequence: string[], options = '') {
      const encode = (value: string) => Buffer.from(value).toString('base64');
      const literal = (value: string) =>
        "'" + value.replaceAll("'", "''") + "'";
      await writeFile(
        runner,
        [
          '$ErrorActionPreference = "Stop"',
          '$values = @(' +
            sequence.map((value) => literal(encode(value))).join(',') +
            ')',
          '$script:index = 0',
          '$reader = { $position = [Math]::Min($script:index++, $values.Count - 1); [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($values[$position])) }',
          '& ' +
            literal(helper) +
            ' -OutputDirectory ' +
            literal(output) +
            ' -PollMilliseconds 1 -TimeoutSeconds 1 -ReadClipboard $reader ' +
            options,
        ].join('\n'),
      );
      return spawnSync(
        powershell!,
        ['-NoProfile', '-NonInteractive', '-File', runner],
        {
          encoding: 'utf8',
          timeout: 12000,
        },
      );
    },
  };
}

shellTest(
  'captures only ordered related copies and hands their exact bytes to the comparator',
  async () => {
    const { root, output, run } = await harness();
    const approval = join(root, 'fixture.json');
    await writeFile(
      approval,
      JSON.stringify({
        route: 'whole-message-code-copy-exact',
        approved: true,
        record: 'synthetic-only',
      }),
    );
    const code = '{"value":"💡"}';
    const fence = String.fromCharCode(96).repeat(3);
    const whole = fence + 'json\r\n' + code + '\r\n' + fence;
    try {
      const result = await run(
        [
          'stale',
          whole,
          'capture-reply.ps1 -OutputDirectory x',
          code,
          'unrelated',
          code,
          whole,
        ],
        "-ApprovalPath '" + approval + "'",
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /REJECT WHOLE_BEFORE_CODE/);
      assert.match(result.stdout, /REJECT COMMAND/);
      assert.match(result.stdout, /REJECT UNRELATED/);
      assert.match(result.stdout, /REJECT IDENTICAL/);
      assert.match(result.stdout, /CAPTURE_DIRECTORY/);
      assert.match(
        result.stdout,
        new RegExp(
          'code[.]clipboard[.]reply ' + Buffer.byteLength(code) + ' bytes',
        ),
      );
      assert.deepEqual(
        await readFile(join(output, 'code.clipboard.reply')),
        Buffer.from(code),
      );
      assert.deepEqual(
        await readFile(join(output, 'whole.clipboard.reply')),
        Buffer.from(whole),
      );
      assert.equal(
        JSON.parse(
          await readFile(join(output, 'capture', 'capture.json'), 'utf8'),
        ).status,
        'accepted',
      );
      const duplicate = await run(['stale', 'different']);
      assert.notEqual(duplicate.status, 0);
      assert.deepEqual(
        await readFile(join(output, 'code.clipboard.reply')),
        Buffer.from(code),
      );
    } finally {
      await unlink(approval);
    }
  },
  20000,
);

shellTest(
  'requires visible text to confirm a no-code capture and saves only the whole copy',
  async () => {
    const { output, run } = await harness();
    const missing = await run(['stale'], '-NoCodeBlock');
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /NO_CODE_BLOCK_REQUIRES_EXPECTED_TEXT/);
    const whole = 'Visible response marker. The response has no block.\r\n';
    const accepted = await run(
      ['stale', 'wrong reply', whole],
      "-NoCodeBlock -ExpectedText 'Visible response marker'",
    );
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.match(accepted.stdout, /REJECT UNRELATED/);
    assert.deepEqual(
      await readFile(join(output, 'whole.clipboard.reply')),
      Buffer.from(whole),
    );
    await assert.rejects(stat(join(output, 'code.clipboard.reply')), {
      code: 'ENOENT',
    });
  },
  20000,
);

shellTest(
  'preserves the first copy on timeout without writing an unrelated whole copy',
  async () => {
    const { output, run } = await harness();
    const result = await run(['stale', '{}', 'unrelated']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CAPTURE_TIMEOUT_WHOLE/);
    assert.deepEqual(
      await readFile(join(output, 'code.clipboard.reply')),
      Buffer.from('{}'),
    );
    await assert.rejects(stat(join(output, 'whole.clipboard.reply')), {
      code: 'ENOENT',
    });
  },
  20000,
);
