import { describe, expect, it } from 'vitest';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';
import { OVERLEAF_LIMITS } from '../../src/connectors/overleaf-git/policy.js';

// Synthetic archives generated with Python 3.14 stdlib zipfile; no external data.
const valid =
  'UEsDBBQAAAAIAA6fWl1YCJ1lGQAAABcAAAAIAAAAbWFpbi50ZXiLSclPLs1NzStJzkksLq5OLCrJTM5JrQUAUEsDBBQAAAAIAA6fWl2GphA2BwAAAAUAAAAJAAAAbm90ZXMudHh0y0jNyckHAFBLAwQUAAAACAAOn1pdGkG/FQUAAAADAAAACAAAAHBsb3QucG5nC/BzBwBQSwECFAAUAAAACAAOn1pdWAidZRkAAAAXAAAACAAAAAAAAAAAAAAAgAEAAAAAbWFpbi50ZXhQSwECFAAUAAAACAAOn1pdhqYQNgcAAAAFAAAACQAAAAAAAAAAAAAAgAE/AAAAbm90ZXMudHh0UEsBAhQAFAAAAAgADp9aXRpBvxUFAAAAAwAAAAgAAAAAAAAAAAAAAIABbQAAAHBsb3QucG5nUEsFBgAAAAADAAMAowAAAJgAAAAAAA==';
const fixtures = {
  traversal:
    'UEsDBBQAAAAIAA6fWl2DFtyMAwAAAAEAAAALAAAALi4vbWFpbi50ZXirAABQSwECFAAUAAAACAAOn1pdgxbcjAMAAAABAAAACwAAAAAAAAAAAAAAgAEAAAAALi4vbWFpbi50ZXhQSwUGAAAAAAEAAQA5AAAALAAAAAAA',
  absolute:
    'UEsDBBQAAAAIAA6fWl2DFtyMAwAAAAEAAAAJAAAAL21haW4udGV4qwAAUEsBAhQAFAAAAAgADp9aXYMW3IwDAAAAAQAAAAkAAAAAAAAAAAAAAIABAAAAAC9tYWluLnRleFBLBQYAAAAAAQABADcAAAAqAAAAAAA=',
  duplicate:
    'UEsDBBQAAAAIAA6fWl1DvrfoAwAAAAEAAAAIAAAAbWFpbi50ZXhLBABQSwMEFAAAAAgADp9aXfnvvnEDAAAAAQAAAAgAAABNQUlOLnRleEsCAFBLAQIUABQAAAAIAA6fWl1DvrfoAwAAAAEAAAAIAAAAAAAAAAAAAACAAQAAAABtYWluLnRleFBLAQIUABQAAAAIAA6fWl35775xAwAAAAEAAAAIAAAAAAAAAAAAAACAASkAAABNQUlOLnRleFBLBQYAAAAAAgACAGwAAABSAAAAAAA=',
  binary:
    'UEsDBBQAAAAIAA6fWl1xeOgVBQAAAAMAAAAIAAAAbWFpbi50ZXhLZEgCAFBLAQIUABQAAAAIAA6fWl1xeOgVBQAAAAMAAAAIAAAAAAAAAAAAAACAAQAAAABtYWluLnRleFBLBQYAAAAAAQABADYAAAArAAAAAAA=',
  lfs: 'UEsDBBQAAAAIAA6fWl1IPXrQLQAAACsAAAAIAAAAbWFpbi50ZXgrSy0qzszPU8goKSkottLXT88s0c1JK9ZLzyzJKE3SS87P1S8uSE3WLzPkAgBQSwECFAAUAAAACAAOn1pdSD160C0AAAArAAAACAAAAAAAAAAAAAAAgAEAAAAAbWFpbi50ZXhQSwUGAAAAAAEAAQA2AAAAUwAAAAAA',
  hidden:
    'UEsDBBQAAAAIAA6fWl37OSuCBQAAAAMAAAALAAAALmdpdC9jb25maWdLSkwBAFBLAQIUABQAAAAIAA6fWl37OSuCBQAAAAMAAAALAAAAAAAAAAAAAACAAQAAAAAuZ2l0L2NvbmZpZ1BLBQYAAAAAAQABADkAAAAuAAAAAAA=',
  symlink:
    'UEsDBBQAAAAAAAAAIQD8L29GBgAAAAYAAAAIAAAAbWFpbi50ZXh0YXJnZXRQSwECFAMUAAAAAAAAACEA/C9vRgYAAAAGAAAACAAAAAAAAAAAAAAA/6EAAAAAbWFpbi50ZXhQSwUGAAAAAAEAAQA2AAAALAAAAAAA',
};

function edited(edit: (bytes: Buffer, central: number) => void) {
  const bytes = Buffer.from(valid, 'base64');
  edit(bytes, bytes.indexOf(Buffer.from('504b0102', 'hex')));
  return bytes;
}

describe('manual ZIP project ingestion', () => {
  it('supports ordinary deflated directory entries without extracting them', async () => {
    const bytes = Buffer.from(
      'UEsDBBQAAAAIAG+gWl0AAAAAAgAAAAAAAAAJAAAAY2hhcHRlcnMvAwBQSwMEFAAAAAgAb6BaXYamEDYHAAAABQAAABEAAABjaGFwdGVycy9tYWluLnRleMtIzcnJBwBQSwECFAAUAAAACABvoFpdAAAAAAIAAAAAAAAACQAAAAAAAAAAABAA/UEAAAAAY2hhcHRlcnMvUEsBAhQAFAAAAAgAb6BaXYamEDYHAAAABQAAABEAAAAAAAAAAAAAAIABKQAAAGNoYXB0ZXJzL21haW4udGV4UEsFBgAAAAACAAIAdgAAAF8AAAAAAA==',
      'base64',
    );
    expect(
      (await readManualProjectZip(bytes)).files.map((f) => f.path),
    ).toEqual(['chapters/main.tex']);
  });
  it('reads only text with distinct manual SHA256 provenance and stable revision', async () => {
    const bytes = Buffer.from(valid, 'base64');
    const result = await readManualProjectZip(bytes);
    expect(result.provenance).toBe('manual_zip');
    expect(result.revision).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(result.sourceId).toBe(result.revision);
    expect(result.files.map((f) => f.path)).toEqual(['main.tex', 'notes.txt']);
    expect(new TextDecoder().decode(result.files[1]!.bytes)).toBe('hello');
    expect((await readManualProjectZip(bytes)).revision).toBe(result.revision);
  });
  it.each(Object.entries(fixtures))(
    'rejects %s archive',
    async (_name, base64) => {
      await expect(
        readManualProjectZip(Buffer.from(base64, 'base64')),
      ).rejects.toMatchObject({ code: 'unsafe_source' });
    },
  );
  it('rejects compressed size bombs before inflation', async () => {
    const bytes = edited((b, central) =>
      b.writeUInt32LE(1_000_000, central + 24),
    );
    await expect(readManualProjectZip(bytes)).rejects.toMatchObject({
      code: 'limit_exceeded',
    });
  });
  it('rejects aggregate expansion bombs even in skipped binary files', async () => {
    const bytes = edited((b, central) =>
      b.writeUInt32LE(OVERLEAF_LIMITS.archiveExpandedBytes + 1, central + 24),
    );
    await expect(readManualProjectZip(bytes)).rejects.toMatchObject({
      code: 'limit_exceeded',
    });
  });
  it('rejects encrypted archive entries', async () => {
    const bytes = edited((b, central) => b.writeUInt16LE(1, central + 8));
    await expect(readManualProjectZip(bytes)).rejects.toMatchObject({
      code: 'unsafe_source',
    });
  });
  it('checks selected text CRC instead of accepting silently corrupted content', async () => {
    const bytes = edited((b, central) => b.writeUInt32LE(123, central + 16));
    await expect(readManualProjectZip(bytes)).rejects.toMatchObject({
      code: 'unsafe_source',
    });
  });
  it('rejects entry declared size underflow and truncated/invalid archives', async () => {
    const bytes = edited((b, central) => b.writeUInt32LE(1, central + 24));
    await expect(readManualProjectZip(bytes)).rejects.toMatchObject({
      code: 'unsafe_source',
    });
    await expect(
      readManualProjectZip(Buffer.from(valid, 'base64').subarray(0, 40)),
    ).rejects.toMatchObject({ code: 'unsafe_source' });
    await expect(
      readManualProjectZip(Buffer.from('not a zip')),
    ).rejects.toMatchObject({ code: 'unsafe_source' });
  });
  it('applies upload byte ceiling before parsing', async () => {
    await expect(
      readManualProjectZip(Buffer.alloc(OVERLEAF_LIMITS.archiveBytes + 1)),
    ).rejects.toMatchObject({ code: 'limit_exceeded' });
  });
  it('honors pre-cancelled uploads', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      readManualProjectZip(Buffer.from(valid, 'base64'), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' });
  });
});
