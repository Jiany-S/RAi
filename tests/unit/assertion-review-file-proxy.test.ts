import { mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { createAssertionFileProxy } from '../../evals/agents/assertion-review-file-proxy.js';

async function fixture() {
  const parent = await mkdtemp(join(tmpdir(), 'rai-assertion-proxy-'));
  const directory = join(parent, 'relay');
  const model = await createAssertionFileProxy({ directory, pollMs: 10 });
  const request = {
    instruction: 'Review this development fixture.',
    observation: { text: '🧪 35\\%' },
    actionSchema: { type: 'object' },
    maxOutputTokens: 512,
    signal: AbortSignal.timeout(2000),
  };
  async function publish(bytes: string) {
    for (let attempts = 0; attempts < 100; attempts++) {
      try {
        await readFile(join(directory, 'request-0001.json'));
        break;
      } catch {
        await pause(10);
      }
    }
    const temporary = join(directory, 'response-0001.pending');
    await writeFile(temporary, bytes, { flag: 'wx' });
    await rename(temporary, join(directory, 'response-0001.json'));
  }
  return { directory, model, request, publish };
}

describe('explicit file model proxy relay', () => {
  it('publishes the exact request and retains the first response bytes before parsing', async () => {
    const f = await fixture();
    const bytes =
      JSON.stringify({
        status: 'completed',
        text: '{"action":"finish"}',
        servedModel: 'visible-model',
        servedRevision: null,
        usage: null,
        usd: null,
      }) + '\n';
    const operation = f.model.complete(f.request);
    await f.publish(bytes);
    expect(await operation).toMatchObject({ status: 'completed', usd: null });
    expect(
      await readFile(join(f.directory, 'first-response-0001.bin'), 'utf8'),
    ).toBe(bytes);
    expect(
      JSON.parse(await readFile(join(f.directory, 'request-0001.json'), 'utf8'))
        .request.observation,
    ).toEqual(f.request.observation);
  });

  it('preserves malformed first JSON without waiting for a repaired replacement', async () => {
    const f = await fixture();
    const operation = f.model.complete(f.request);
    const first = '{ first response is malformed 🧪';
    await f.publish(first);
    await expect(operation).rejects.toThrow(
      'ASSERTION_PROXY_RESPONSE_SCHEMA_INVALID',
    );
    expect(
      await readFile(join(f.directory, 'first-response-0001.bin'), 'utf8'),
    ).toBe(first);
  });

  it('stops polling when the controller cancels rather than starting another model', async () => {
    const f = await fixture();
    const controller = new AbortController();
    const operation = f.model.complete({
      ...f.request,
      signal: controller.signal,
    });
    await pause(20);
    controller.abort();
    await expect(operation).rejects.toThrow();
  });
});
