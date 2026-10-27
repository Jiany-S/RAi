import { describe, expect, it, vi } from 'vitest';
import { readSelectedOverleaf } from '../../src/connectors/overleaf-git/git.js';
import type { IsolatedGitHost } from '../../src/connectors/overleaf-git/git.js';
import { OVERLEAF_LIMITS } from '../../src/connectors/overleaf-git/policy.js';

function fixture() {
  const dispose = vi.fn(async () => {});
  const run = vi.fn(async (args: readonly string[]) =>
    Buffer.from(
      args.includes('rev-parse')
        ? 'a'.repeat(40)
        : args.includes('ls-tree')
          ? ''
          : '',
    ),
  );
  const host: IsolatedGitHost = {
    resolveCloudIpv4: async () => ['8.8.8.8'],
    open: async () => ({ directory: '/isolated/repo', dispose, run }),
  };
  const id = '1234567890abcdef12345678';
  const request = {
    url: `https://git.overleaf.com/${id}`,
    projectId: id,
    token: vi.fn(async () => 'fixture-secret'),
    assertAuthorized: vi.fn(async () => {}),
  };
  return { host, request, run, dispose };
}

describe('Overleaf bounded failure and revocation', () => {
  it('cancels a noncooperating authority callback before opening a session', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.request.assertAuthorized.mockImplementation(() => new Promise(() => {}));
    const open = vi.fn(f.host.open);
    const read = readSelectedOverleaf(
      { ...f.request, signal: controller.signal },
      { ...f.host, open },
    );
    controller.abort();
    await expect(read).rejects.toMatchObject({ code: 'cancelled' });
    expect(open).not.toHaveBeenCalled();
    expect(f.request.token).not.toHaveBeenCalled();
  });

  it('cancels a noncooperating token callback and disposes the opened session', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.request.token.mockImplementation(() => {
      controller.abort();
      return new Promise(() => {});
    });
    await expect(
      readSelectedOverleaf({ ...f.request, signal: controller.signal }, f.host),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(f.run).toHaveBeenCalledOnce();
    expect(f.dispose).toHaveBeenCalledOnce();
  });

  it('redacts cleanup failures as well as command failures', async () => {
    const f = fixture();
    f.dispose.mockRejectedValue(new Error('fixture-secret private path'));
    await expect(readSelectedOverleaf(f.request, f.host)).rejects.toMatchObject(
      {
        message: 'Overleaf ingestion: unavailable',
        code: 'unavailable',
      },
    );
  });
  it('rejects excessive tree counts including skipped binary entries', async () => {
    const f = fixture();
    f.run.mockImplementation(async (args) =>
      Buffer.from(
        args.includes('rev-parse')
          ? 'a'.repeat(40)
          : args.includes('ls-tree')
            ? Array.from(
                { length: OVERLEAF_LIMITS.files + 1 },
                (_, i) => `100644 blob ${'b'.repeat(40)} 5\tfile${i}.pdf\0`,
              ).join('')
            : '',
      ),
    );
    await expect(readSelectedOverleaf(f.request, f.host)).rejects.toMatchObject(
      { code: 'limit_exceeded' },
    );
  });
  it('cancels an in-flight read and disposes the process session', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.run.mockImplementation(async () => {
      controller.abort();
      return Buffer.from('');
    });
    await expect(
      readSelectedOverleaf({ ...f.request, signal: controller.signal }, f.host),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(f.dispose).toHaveBeenCalledOnce();
  });
  it('redacts raw remote errors and always disposes sandbox', async () => {
    const f = fixture();
    f.run.mockRejectedValue(new Error('fixture-secret malicious remote body'));
    await expect(readSelectedOverleaf(f.request, f.host)).rejects.toMatchObject(
      { message: 'Overleaf ingestion: unavailable', code: 'unavailable' },
    );
    expect(f.dispose).toHaveBeenCalledOnce();
  });
  it('rejects oversized host output even if host violates its contract', async () => {
    const f = fixture();
    f.run.mockResolvedValue(Buffer.alloc(4097));
    await expect(readSelectedOverleaf(f.request, f.host)).rejects.toMatchObject(
      { code: 'limit_exceeded' },
    );
    expect(f.dispose).toHaveBeenCalledOnce();
  });
  it('stops before network if ownership/selection is revoked', async () => {
    const f = fixture();
    f.request.assertAuthorized.mockRejectedValue(new Error('revoked'));
    const resolveCloudIpv4 = vi.fn(f.host.resolveCloudIpv4);
    await expect(
      readSelectedOverleaf(f.request, { ...f.host, resolveCloudIpv4 }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(resolveCloudIpv4).not.toHaveBeenCalled();
    expect(f.request.token).not.toHaveBeenCalled();
  });
  it('discards in-flight bytes when authority changes', async () => {
    const f = fixture();
    let active = true;
    f.request.assertAuthorized.mockImplementation(async () => {
      if (!active) throw new Error('revoked');
    });
    f.run.mockImplementation(async () => {
      active = false;
      return Buffer.from('');
    });
    await expect(readSelectedOverleaf(f.request, f.host)).rejects.toMatchObject(
      { code: 'unavailable' },
    );
    expect(f.run).toHaveBeenCalledOnce();
    expect(f.dispose).toHaveBeenCalledOnce();
  });
  it('cancels before credentials/network', async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(
      readSelectedOverleaf({ ...f.request, signal: controller.signal }, f.host),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(f.request.token).not.toHaveBeenCalled();
  });
  it('rejects oversized blobs before reading content', async () => {
    const f = fixture();
    f.run.mockImplementation(async (args) =>
      Buffer.from(
        args.includes('rev-parse')
          ? 'a'.repeat(40)
          : args.includes('ls-tree')
            ? `100644 blob ${'b'.repeat(40)} ${OVERLEAF_LIMITS.fileBytes + 1}\tmain.tex\0`
            : '',
      ),
    );
    await expect(readSelectedOverleaf(f.request, f.host)).rejects.toMatchObject(
      { code: 'limit_exceeded' },
    );
    expect(f.run.mock.calls.some(([args]) => args.includes('cat-file'))).toBe(
      false,
    );
  });
  it('fails closed if no isolated host is configured', async () => {
    const f = fixture();
    await expect(
      readSelectedOverleaf(f.request, undefined as unknown as IsolatedGitHost),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(f.request.token).not.toHaveBeenCalled();
  });
});
