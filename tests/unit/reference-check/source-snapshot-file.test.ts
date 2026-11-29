import { expect, it } from 'vitest';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSourceSnapshot } from '../../../src/review-ui/source-snapshot-file.js';
import { runCitationReview } from '../../../src/mcp/citation-review-main.js';

it('loads only explicit bounded UTF8 source snapshots and sanitizes file/parser failures', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rai-source-snapshot-'));
  const path = join(directory, 'selected.json');
  try {
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: 'rai-source-snapshot@1',
        documents: [
          {
            sourceId: 'selected-test',
            work: 'doi:10.1234/test',
            authorization: 'operator-selected',
            text: 'An exact selected passage.',
          },
        ],
        records: [],
      }),
    );
    const selected = await loadSourceSnapshot(path);
    expect(selected.mode).toBe('snapshot-replay');
    expect(selected.documents[0]!.text).toBe('An exact selected passage.');
    await writeFile(path, Buffer.from([0xff, 0xfe, 0x00]));
    await expect(loadSourceSnapshot(path)).rejects.toMatchObject({
      message: 'INVALID_SOURCE_SNAPSHOT_FILE',
    });
    await writeFile(path, 'PRIVATE_SNAPSHOT_TEST:not-json');
    await expect(loadSourceSnapshot(path)).rejects.toMatchObject({
      message: 'INVALID_SOURCE_SNAPSHOT_FILE',
    });
    await writeFile(path, Buffer.alloc(4_000_001, 32));
    await expect(loadSourceSnapshot(path)).rejects.toMatchObject({
      message: 'INVALID_SOURCE_SNAPSHOT_FILE',
    });
  } finally {
    await unlink(path);
    await rmdir(directory);
  }
});

it('refuses a snapshot/live fallback or ambiguous source selection before opening a server', async () => {
  await expect(
    runCitationReview(['--source-snapshot=NOT_OPENED', '--live']),
  ).rejects.toThrow('CONFLICTING_ARGUMENTS');
  await expect(
    runCitationReview([
      '--source-snapshot=FIRST_NOT_OPENED',
      '--source-snapshot=SECOND_NOT_OPENED',
    ]),
  ).rejects.toThrow('INVALID_ARGUMENT');
});
