import { describe, expect, it, vi } from 'vitest';
import { readSelectedOverleaf } from '../../src/connectors/overleaf-git/git.js';
import type {
  IsolatedGitHost,
  SelectedGitRead,
} from '../../src/connectors/overleaf-git/git.js';
import { OVERLEAF_LIMITS } from '../../src/connectors/overleaf-git/policy.js';

const id = '1234567890abcdef12345678';
const sha = 'a'.repeat(40);
const blob = 'b'.repeat(40);
const encode = (text: string) => Buffer.from(text);

export function fixture(tree = `100644 blob ${blob} 5\tmain.tex\0`) {
  const calls: {
    args: readonly string[];
    environment: Readonly<Record<string, string>>;
    max: number;
  }[] = [];
  const dispose = vi.fn(async () => {});
  const run = vi.fn(
    async (
      args: readonly string[],
      options: {
        environment: Readonly<Record<string, string>>;
        maxOutputBytes: number;
        signal: AbortSignal;
      },
    ) => {
      calls.push({
        args,
        environment: { ...options.environment },
        max: options.maxOutputBytes,
      });
      if (args.includes('rev-parse')) return encode(`${sha}\n`);
      if (args.includes('ls-tree')) return encode(tree);
      if (args.includes('cat-file')) return encode('hello');
      return encode('');
    },
  );
  const host: IsolatedGitHost = {
    resolveCloudIpv4: vi.fn(async () => ['8.8.8.8']),
    open: vi.fn(async () => ({
      directory: '/isolated/repository',
      run,
      dispose,
    })),
  };
  const request: SelectedGitRead = {
    url: `https://git.overleaf.com/${id}`,
    projectId: id,
    token: vi.fn(async () => 'synthetic-only-token'),
    assertAuthorized: vi.fn(async () => {}),
  };
  return { host, request, run, calls, dispose };
}

describe('selected Overleaf commit reader (offline host)', () => {
  it('reads immutable commit blobs and preserves source metadata', async () => {
    const f = fixture();
    const result = await readSelectedOverleaf(f.request, f.host);
    expect(result).toMatchObject({
      provenance: 'overleaf_git',
      sourceId: id,
      revision: sha,
      files: [
        {
          path: 'main.tex',
          bytes: Uint8Array.from(encode('hello')),
          mediaType: 'text/x-tex',
        },
      ],
    });
    expect(new Date(result.observedAt).toISOString()).toBe(result.observedAt);
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.host.open).toHaveBeenCalledWith(
      expect.objectContaining({
        diskBytes: OVERLEAF_LIMITS.sandboxBytes,
        address: '8.8.8.8',
        deadlineMs: 30_000,
      }),
    );
  });

  it.each(['main', 'master'])(
    'reads a remote whose only branch is %s through its default HEAD',
    async (branch) => {
      const f = fixture();
      const run = f.run.getMockImplementation()!;
      f.run.mockImplementation(async (args, options) => {
        if (args.includes('fetch')) {
          const refspec = args.at(-1)!;
          if (
            refspec !== '+HEAD:refs/rai/selected' &&
            refspec !== `+refs/heads/${branch}:refs/rai/selected`
          )
            throw new Error('remote ref does not exist');
        }
        return run(args, options);
      });

      expect((await readSelectedOverleaf(f.request, f.host)).revision).toBe(
        sha,
      );
      const fetch = f.calls.find((call) => call.args.includes('fetch'))!;
      expect(fetch.args.at(-1)).toBe('+HEAD:refs/rai/selected');
      expect(fetch.args.some((arg) => arg.includes('*'))).toBe(false);
      expect(f.dispose).toHaveBeenCalledOnce();
    },
  );

  it('supplies only fixed safe operations and ephemeral fetch credentials', async () => {
    const f = fixture();
    await readSelectedOverleaf(f.request, f.host);
    for (const call of f.calls) {
      expect(call.args.join(' ')).not.toMatch(
        /synthetic-only-token|checkout|push|submodule update|--recurse-submodules=yes/,
      );
      expect(call.args).toContain('http.followRedirects=false');
      expect(call.args).toContain('credential.helper=');
      expect(call.args).toContain('protocol.allow=never');
      expect(call.args).toContain(
        'http.curloptResolve=git.overleaf.com:443:8.8.8.8',
      );
      expect(call.environment.GIT_CONFIG_NOSYSTEM).toBe('1');
      expect(call.environment.GIT_ALLOW_PROTOCOL).toBe('https');
      expect(call.environment).not.toHaveProperty('PATH');
      if (call.args.includes('fetch')) {
        expect(call.environment.GIT_CONFIG_VALUE_0).toMatch(
          /^Authorization: Basic /,
        );
        expect(call.args).toContain('+HEAD:refs/rai/selected');
      } else expect(call.environment).not.toHaveProperty('GIT_CONFIG_VALUE_0');
    }
  });

  it('skips binary/build inputs without running filters or compiling TeX', async () => {
    const f = fixture(`100644 blob ${blob} 5\timage.pdf\0`);
    expect((await readSelectedOverleaf(f.request, f.host)).files).toEqual([]);
    expect(f.calls.some((c) => c.args.includes('cat-file'))).toBe(false);
  });

  it('returns stable duplicate commit identity for the parent durable deduplicator', async () => {
    const a = fixture();
    const b = fixture();
    expect((await readSelectedOverleaf(a.request, a.host)).revision).toBe(
      (await readSelectedOverleaf(b.request, b.host)).revision,
    );
  });
});
