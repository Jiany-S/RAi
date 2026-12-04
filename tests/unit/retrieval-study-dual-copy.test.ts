import {
  mkdtemp,
  mkdir,
  readFile,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { receipt } from '../../evals/retrieval-study/capture.js';
import {
  captureDualCopy,
  classifyDualCopy,
  DUAL_COPY_ROUTE,
  verifyDualCopyCapture,
} from '../../evals/retrieval-study/dual-copy-capture.js';

const fence = '```';
const inner = String.raw`{"value":"quote: \" TeX: \\alpha, literal: ${fence}, accent: é 💡"}`;
const block = (text: string, opening = fence + 'json', closing = fence) =>
  opening + '\n' + text + '\n' + closing;

const syntheticApprovals: string[] = [];
afterEach(async () => {
  await Promise.all(syntheticApprovals.splice(0).map((path) => unlink(path)));
});

async function fixture(
  whole: string | Buffer,
  code: string | Buffer,
  route = DUAL_COPY_ROUTE,
) {
  const scratch = join('results', 'dual-copy-tests');
  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(join(scratch, 'case-'));
  const args = {
    approvalPath: join(directory, 'approval.json'),
    wholePath: join(directory, 'whole.input'),
    codePath: join(directory, 'code.input'),
    outDir: join(directory, 'capture'),
  };
  await writeFile(
    args.approvalPath,
    JSON.stringify({ route, approved: true, record: 'synthetic-decision' }),
  );
  syntheticApprovals.push(args.approvalPath);
  await writeFile(args.wholePath, whole);
  await writeFile(args.codePath, code);
  return args;
}

describe('dual-copy capture prototype', () => {
  it.each([
    [
      'outside text before fence',
      'intro\n' + block(inner),
      inner,
      'INVALID_FENCE',
    ],
    [
      'outside text after fence',
      block(inner) + '\nextra',
      inner,
      'INVALID_FENCE',
    ],
    ['added blank line outside', '\n' + block(inner), inner, 'INVALID_FENCE'],
    ['added blank line at end', block(inner) + '\n\n', inner, 'INVALID_FENCE'],
    [
      'added blank line inside one copy',
      block(inner + '\n'),
      inner,
      'COPY_MISMATCH',
    ],
    [
      'mismatched shorter closer',
      block(inner, fence + fence[0]),
      inner,
      'INVALID_FENCE',
    ],
    [
      'mismatched longer closer',
      block(inner, fence, fence + fence[0]),
      inner,
      'INVALID_FENCE',
    ],
    [
      'outside text around a plain block',
      'intro\n' + block(inner, fence) + '\noutro',
      inner,
      'INVALID_FENCE',
    ],
    [
      'inner line begins with the outer width',
      block(inner + '\n' + fence + 'suffix'),
      inner + '\n' + fence + 'suffix',
      'INVALID_FENCE',
    ],
    [
      'multiple blocks',
      block(inner) + '\n' + block(inner),
      inner,
      'INVALID_FENCE',
    ],
    [
      'inner closing fence on its own line',
      block(inner + '\n' + fence),
      inner,
      'INVALID_FENCE',
    ],
    [
      'changed escapes',
      block(inner),
      inner.replace('\\\\alpha', '\\alpha'),
      'COPY_MISMATCH',
    ],
    ['changed Unicode', block(inner), inner.normalize('NFC'), 'COPY_MISMATCH'],
    ['different copies', block(inner), '{}', 'COPY_MISMATCH'],
    ['invalid UTF-8', Buffer.from([255]), Buffer.from([255]), 'INVALID_UTF8'],
  ])('retains evidence and rejects %s', async (_name, whole, code, reason) => {
    const args = await fixture(whole, code);
    const result = await captureDualCopy(args);
    expect(result).toMatchObject({
      status: reason === 'INVALID_FENCE' ? 'format-failure' : 'capture-failure',
      reason,
    });
    expect(await readFile(join(args.outDir, 'whole.reply'))).toEqual(
      Buffer.from(whole),
    );
    expect(await readFile(join(args.outDir, 'code.reply'))).toEqual(
      Buffer.from(code),
    );
    expect(
      JSON.parse(await readFile(join(args.outDir, 'capture.json'), 'utf8')),
    ).toMatchObject({
      status: result.status,
      whole: receipt(Buffer.from(whole)),
      code: receipt(Buffer.from(code)),
    });
  });

  it('accepts identical inner bytes containing backticks, TeX escapes and Unicode', async () => {
    const args = await fixture(block(inner), inner);
    expect(await captureDualCopy(args)).toMatchObject({
      status: 'accepted',
      inputFile: 'code.reply',
    });
    expect(await readFile(join(args.outDir, 'code.reply'))).toEqual(
      Buffer.from(inner),
    );
  });

  it.each([
    [
      'plain three-backtick fence',
      block(inner, fence),
      inner,
      { status: 'accepted' },
    ],
    [
      'four-backtick fence around a JSON object followed by literal triple backticks',
      block(inner + '\n' + fence, fence + fence[0], fence + fence[0]),
      inner + '\n' + fence,
      { status: 'format-failure', reason: 'INVALID_RESPONSE_JSON' },
    ],
  ])(
    'classifies %s and retains both exact copies',
    async (_name, whole, code, outcome) => {
      const args = await fixture(whole, code);
      expect(await captureDualCopy(args)).toMatchObject(outcome);
      expect(await readFile(join(args.outDir, 'whole.reply'))).toEqual(
        Buffer.from(whole),
      );
      expect(await readFile(join(args.outDir, 'code.reply'))).toEqual(
        Buffer.from(code),
      );
    },
  );

  it('requires a recorded approval naming this exact route', async () => {
    const args = await fixture(block(inner), inner, 'other-route');
    expect(await captureDualCopy(args)).toEqual({ status: 'disabled' });
    await expect(stat(args.outDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('is disabled when the approval record is missing', async () => {
    const args = await fixture(block(inner), inner);
    expect(
      await captureDualCopy({
        ...args,
        approvalPath: args.approvalPath + '.missing',
      }),
    ).toEqual({ status: 'disabled' });
    await expect(stat(args.outDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does not overwrite an earlier capture', async () => {
    const args = await fixture(block(inner), inner);
    await captureDualCopy(args);
    await writeFile(args.codePath, '{}');
    await expect(captureDualCopy(args)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(await readFile(join(args.outDir, 'code.reply'))).toEqual(
      Buffer.from(inner),
    );
  });
});

describe('whole-message code-copy proposal', () => {
  it.each([
    [
      'outside prose before the block',
      'intro\n' + block(inner),
      inner,
      'INVALID_RESPONSE_JSON',
    ],
    [
      'outside prose after the block',
      block(inner) + '\noutro',
      inner,
      'INVALID_RESPONSE_JSON',
    ],
    [
      'multiple blocks',
      block(inner) + '\n' + block(inner),
      inner,
      'INVALID_RESPONSE_JSON',
    ],
    [
      'nonmatching fence widths',
      block(inner, fence + fence[0]),
      inner,
      'INVALID_RESPONSE_JSON',
    ],
    ['surrounding whitespace', '\n' + block(inner) + '\n', inner, 'other-json'],
    ['BOM before a triple fence', '\ufeff' + block(inner), inner, 'other-json'],
    ['bare JSON without a block', inner, undefined, 'other-json'],
    [
      'prose without a block',
      'A plain reply.',
      undefined,
      'INVALID_RESPONSE_JSON',
    ],
  ])(
    'retains %s as an invalid reply and reports the unmodified parser result',
    async (_label, whole, code, relayParse) => {
      const args = await fixture(whole, code ?? '');
      const result = await captureDualCopy(
        code === undefined ? { ...args, codePath: undefined } : args,
      );
      expect(result).toMatchObject({
        status: 'format-failure',
        inputFile: 'whole.reply',
        relayParse,
      });
      expect(await readFile(join(args.outDir, 'whole.reply'))).toEqual(
        Buffer.from(whole),
      );
      if (code === undefined) {
        await expect(
          stat(join(args.outDir, 'code.reply')),
        ).rejects.toMatchObject({ code: 'ENOENT' });
      }
    },
  );

  it('records an unavailable code copy as capture failure when the whole copy is exactly one block', async () => {
    const args = await fixture(block(inner), inner);
    expect(
      await captureDualCopy({ ...args, codePath: undefined }),
    ).toMatchObject({
      status: 'capture-failure',
      reason: 'MISSING_CODE_COPY',
    });
  });

  it('retains a readable whole copy when attempting and failing to read the code copy', async () => {
    const args = await fixture(block(inner), inner);
    expect(
      await captureDualCopy({ ...args, codePath: args.codePath + '.missing' }),
    ).toMatchObject({
      status: 'capture-failure',
      reason: 'COPY_IO_FAILURE',
    });
    expect(await readFile(join(args.outDir, 'whole.reply'))).toEqual(
      Buffer.from(block(inner)),
    );
  });

  it.each([
    [
      'raw response bytes',
      Buffer.alloc(2_000_001, 32),
      Buffer.alloc(0),
      'RESPONSE_LIMIT',
    ],
    [
      'encoded feeder bytes',
      '\\'.repeat(1_100_000),
      undefined,
      'CAPTURE_LINE_LIMIT',
    ],
    ['code copy encoding', block(inner), Buffer.from([0xff]), 'INVALID_UTF8'],
  ])(
    'records exceeded limits or bad encoding for %s',
    async (_label, whole, code, reason) => {
      const args = await fixture(whole, code ?? '');
      expect(
        await captureDualCopy(
          code === undefined ? { ...args, codePath: undefined } : args,
        ),
      ).toMatchObject({
        status: 'capture-failure',
        reason,
      });
    },
  );

  it('permits mixed boundary line endings and retains interior CRLF without normalizing', async () => {
    const payload = inner + '\r\n\t';
    const args = await fixture(
      fence + 'json\r\n' + payload + '\n' + fence,
      payload,
    );
    expect(await captureDualCopy(args)).toMatchObject({ status: 'accepted' });
    expect(await readFile(join(args.outDir, 'code.reply'))).toEqual(
      Buffer.from(payload),
    );
  });
});

it('a capture verifier rejects byte changes, spoofed dispositions and an unrecorded second copy', async () => {
  const args = await fixture(block(inner), inner);
  await captureDualCopy(args);
  const receiptPath = join(args.outDir, 'capture.json');
  const initial = await readFile(receiptPath);
  const verify = () =>
    verifyDualCopyCapture(args.outDir, { record: 'synthetic-decision' });
  expect((await verify()).record.status).toBe('accepted');
  await expect(
    verifyDualCopyCapture(args.outDir, { record: 'other-decision' }),
  ).rejects.toThrow('DUAL_COPY_RECORD_INVALID');
  await writeFile(join(args.outDir, 'code.reply'), '{}');
  await expect(verify()).rejects.toThrow('DUAL_COPY_RECORD_INVALID');
  await writeFile(join(args.outDir, 'code.reply'), inner);
  const modified = JSON.parse(initial.toString());
  await writeFile(
    receiptPath,
    JSON.stringify({
      ...modified,
      status: 'format-failure',
      inputFile: 'whole.reply',
      reason: 'INVALID_FENCE',
      relayParse: 'other-json',
    }),
  );
  await expect(verify()).rejects.toThrow('DUAL_COPY_RECORD_INVALID');

  const bare = await fixture(inner, '');
  await captureDualCopy({ ...bare, codePath: undefined });
  expect((await verifyDualCopyCapture(bare.outDir)).record.status).toBe(
    'format-failure',
  );
  await writeFile(join(bare.outDir, 'code.reply'), '');
  await expect(verifyDualCopyCapture(bare.outDir)).rejects.toThrow(
    'DUAL_COPY_RECORD_INVALID',
  );
});

it('the proposed exception leaves fenced, unequal and missing copies outside bare acceptance', () => {
  const bare = Buffer.from('{"kind":"final-review"}');
  expect(
    classifyDualCopy(bare, Buffer.concat([bare, Buffer.from('\n')]), true),
  ).toMatchObject({ status: 'format-failure' });
  expect(classifyDualCopy(bare, undefined, true)).toMatchObject({
    status: 'format-failure',
  });
  const paddedFence = Buffer.from(block(bare.toString()) + '\n');
  expect(classifyDualCopy(paddedFence, paddedFence, true)).toMatchObject({
    status: 'format-failure',
    relayParse: 'final-review',
  });
});

describe('strict outer framing in both copy modes', () => {
  const payload = '{"kind":"final-review"}';
  const exact = block(payload);

  it.each([
    { name: 'leading blank line', text: '\n' + exact, valid: false },
    { name: 'trailing blank lines', text: exact + '\n\n', valid: false },
    { name: 'UTF-8 BOM', text: '\uFEFF' + exact, valid: false },
    { name: 'exact frame', text: exact, valid: true },
  ])('retains the original bytes with $name', async ({ text, valid }) => {
    const whole = Buffer.from(text);
    for (const wholePair of [false, true]) {
      const second = wholePair ? whole : Buffer.from(payload);
      const { codePath, ...args } = await fixture(whole, second);
      await captureDualCopy({
        ...args,
        ...(wholePair ? { secondWholePath: codePath } : { codePath }),
      });
      const { record, selected } = await verifyDualCopyCapture(args.outDir);
      const secondName = wholePair ? 'second-whole.reply' : 'code.reply';
      const inputFile = valid && !wholePair ? 'code.reply' : 'whole.reply';
      expect(record).toMatchObject(
        valid
          ? { status: 'accepted', inputFile }
          : { status: 'format-failure', reason: 'INVALID_FENCE', inputFile },
      );
      expect(record).not.toHaveProperty('allowIdenticalBareJson');
      expect(await readFile(join(args.outDir, 'whole.reply'))).toEqual(whole);
      expect(await readFile(join(args.outDir, secondName))).toEqual(second);
      expect(selected?.bytes).toEqual(
        inputFile === 'whole.reply' ? whole : second,
      );
    }
  });
});
