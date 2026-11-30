import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { publishAssertionResponse } from '../../evals/agents/assertion-review-publish.js';
import { assertionFileProxyVersion } from '../../evals/agents/assertion-review-file-proxy.js';

it('publishes requested responses once, preserving empty/singleton arrays and literal TeX exactly', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rai-publish-'));
  const options = {
    directory,
    sequence: 1,
    text: JSON.stringify({
      evidence: [],
      parts: [{ evidence: [{ text: '\\cite{x} 😀' }] }],
    }),
    servedModel: 'visible-model',
  };
  await expect(publishAssertionResponse(options)).rejects.toThrow(
    'ASSERTION_PUBLISH_REQUEST_UNAVAILABLE',
  );
  await writeFile(
    join(directory, 'request-0001.json'),
    JSON.stringify({
      version: assertionFileProxyVersion,
      sequence: 1,
      request: {},
    }),
  );
  await publishAssertionResponse(options);
  const first = await readFile(join(directory, 'response-0001.json'), 'utf8');
  expect(JSON.parse(first)).toMatchObject({
    text: options.text,
    usd: null,
    usage: null,
  });
  expect(JSON.parse(JSON.parse(first).text)).toEqual({
    evidence: [],
    parts: [{ evidence: [{ text: '\\cite{x} 😀' }] }],
  });
  await expect(
    publishAssertionResponse({ ...options, text: 'replacement' }),
  ).rejects.toThrow('ASSERTION_PUBLISH_RESPONSE_EXISTS_OR_UNAVAILABLE');
  expect(await readFile(join(directory, 'response-0001.json'), 'utf8')).toBe(
    first,
  );
});

it('retains invalid first action text for the controller to capture, and refuses oversized output', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rai-publish-invalid-'));
  await writeFile(
    join(directory, 'request-0002.json'),
    JSON.stringify({
      version: assertionFileProxyVersion,
      sequence: 2,
      request: {},
    }),
  );
  const options = {
    directory,
    sequence: 2,
    text: '{invalid first action',
    servedModel: 'visible-model',
  };
  await expect(
    publishAssertionResponse({
      ...options,
      maxResponseBytes: 100,
      text: 'x'.repeat(200),
    }),
  ).rejects.toThrow('ASSERTION_PUBLISH_RESPONSE_LIMIT');
  await publishAssertionResponse(options);
  expect(
    JSON.parse(await readFile(join(directory, 'response-0002.json'), 'utf8'))
      .text,
  ).toBe(options.text);
});
