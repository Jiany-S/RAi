import { describe, expect, it, vi } from 'vitest';
import { readSelectedOverleaf } from '../../src/connectors/overleaf-git/git.js';
import {
  publicIpv4,
  safePath,
  selectedProject,
  validateText,
} from '../../src/connectors/overleaf-git/policy.js';
import type { IsolatedGitHost } from '../../src/connectors/overleaf-git/git.js';

const id = '1234567890abcdef12345678';
const request = () => ({
  url: `https://git.overleaf.com/${id}`,
  projectId: id,
  token: vi.fn(async () => 'fixture-token'),
  assertAuthorized: vi.fn(async () => {}),
});
const host = (tree: string): IsolatedGitHost => ({
  resolveCloudIpv4: async () => ['8.8.8.8'],
  open: async () => ({
    directory: '/isolated/repo',
    dispose: async () => {},
    run: async (args) =>
      Buffer.from(
        args.includes('rev-parse')
          ? 'a'.repeat(40)
          : args.includes('ls-tree')
            ? tree
            : args.includes('cat-file')
              ? 'hello'
              : '',
      ),
  }),
});

describe('Overleaf endpoint and content boundaries', () => {
  it.each([
    'http://git.overleaf.com/',
    'https://git@గit.overleaf.com/',
    'https://git:token@git.overleaf.com/',
    'https://git.overleaf.com:443/',
    'https://git.overleaf.com.evil.test/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'file:///repo/',
    'ssh://git.overleaf.com/',
    'ext::sh -c x',
    '--upload-pack=evil',
    'https://git.overleaf.com/%2e%2e/',
  ])('rejects URL before credentials/network: %s', async (prefix) => {
    const r = { ...request(), url: prefix + id };
    const resolveCloudIpv4 = vi.fn(async () => ['8.8.8.8']);
    await expect(
      readSelectedOverleaf(r, { ...host(''), resolveCloudIpv4 }),
    ).rejects.toMatchObject({ code: 'invalid_selection' });
    expect(resolveCloudIpv4).not.toHaveBeenCalled();
    expect(r.token).not.toHaveBeenCalled();
  });
  it('rejects unselected project even with a valid URL', () => {
    expect(() =>
      selectedProject(`https://git.overleaf.com/${id}`, 'b'.repeat(24)),
    ).toThrow();
  });
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '169.254.169.254',
    '100.64.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '192.0.2.1',
    '198.18.1.1',
    '203.0.113.1',
    '224.1.2.3',
    '255.255.255.255',
    '::1',
    '::ffff:8.8.8.8',
    'invalid',
  ])('rejects non-public IPv4 %s', (ip) => {
    expect(publicIpv4(ip)).toBe(false);
  });
  it('rejects a mixed public/private DNS answer before sandbox creation', async () => {
    const r = request();
    const open = vi.fn(host('').open);
    await expect(
      readSelectedOverleaf(r, {
        resolveCloudIpv4: async () => ['8.8.8.8', '127.0.0.1'],
        open,
      }),
    ).rejects.toMatchObject({ code: 'unsafe_source' });
    expect(open).not.toHaveBeenCalled();
    expect(r.token).not.toHaveBeenCalled();
  });
  it.each([
    '../x.tex',
    '/x.tex',
    'a\\x.tex',
    '.git/config',
    'a/./x.tex',
    'a//x.tex',
    'x.tex\n',
    'C:/x.tex',
    'a/%2e%2e/x.tex',
    'x.tex ',
  ])('rejects unsafe path %s', (path) => {
    expect(safePath(path)).toBe(false);
  });
  it.each([
    `120000 blob ${'b'.repeat(40)} 5\tmain.tex\0`,
    `160000 commit ${'b'.repeat(40)} -\tsubmodule\0`,
    `100644 blob ${'b'.repeat(40)} 5\t.git/config\0`,
    `100644 blob ${'b'.repeat(40)} 5\t../main.tex\0`,
    `100644 blob ${'b'.repeat(40)} 5\tmain.tex\0` +
      `100644 blob ${'b'.repeat(40)} 5\tMAIN.tex\0`,
  ])('rejects symlink/submodule/config/path/collision tree', async (tree) => {
    await expect(
      readSelectedOverleaf(request(), host(tree)),
    ).rejects.toMatchObject({ code: 'unsafe_source' });
  });
  it.each([
    Buffer.from([255]),
    Buffer.from('x\0y'),
    Buffer.from('version https://git-lfs.github.com/spec/v1\n'),
  ])('rejects non-text and LFS pointers', (bytes) => {
    expect(() => validateText(bytes)).toThrow();
  });
});
