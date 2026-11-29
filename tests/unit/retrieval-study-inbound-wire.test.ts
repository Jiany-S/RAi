import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'vitest';
import { receipt } from '../../evals/retrieval-study/capture.js';
import { checkInbound } from '../../evals/retrieval-study/check-inbound.js';
import { makeInboundProbes } from '../../evals/retrieval-study/make-inbound-probes.js';

const set = 'wire-test-' + randomUUID().slice(0, 8);
const { output, manifest } = await makeInboundProbes(set);

for (const fixture of ['bootstrap', 'batch'] as const) {
  test(
    fixture + ' matches relay wire format and marker positions',
    async () => {
      const expected = manifest[fixture];
      const bytes = await readFile(join(output, expected.file));
      assert.ok(bytes.length >= 40_000);
      assert.equal(bytes.indexOf(10), bytes.length - 1);
      assert.equal(bytes.indexOf(13), -1);
      const line = bytes.toString('utf8');
      assert.equal(line, JSON.stringify(JSON.parse(line)) + '\n');
      assert.deepEqual(receipt(bytes), {
        bytes: expected.bytes,
        sha256: expected.sha256,
      });
      const start = expected.offsets.start / bytes.length;
      const middle = expected.offsets.middle / bytes.length;
      const end = expected.offsets.end / bytes.length;
      assert.ok(start >= 0 && start < 0.15);
      assert.ok(middle > 0.35 && middle < 0.65);
      assert.ok(end > 0.85);
      for (const key of ['start', 'middle', 'end'] as const) {
        const marker = Buffer.from(JSON.stringify(expected.markers[key]));
        assert.equal(bytes.indexOf(marker), expected.offsets[key]);
      }
      const path = join(output, fixture + '.reply');
      await writeFile(path, JSON.stringify(expected.markers), { flag: 'wx' });
      assert.equal((await checkInbound(fixture, path, set)).result, 'PASS');
    },
  );
}
