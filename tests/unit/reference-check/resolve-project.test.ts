import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBibtexProject } from '../../../src/references/project.js';
import { main } from '../../../src/cli/resolve-references.js';

const folders: string[] = [];
async function temporary() {
  const dir = await mkdtemp(join(tmpdir(), 'rai-reference-project-'));
  folders.push(dir);
  return dir;
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of folders.splice(0)) {
    if (
      dirname(resolve(dir)) !== resolve(tmpdir()) ||
      !basename(dir).startsWith('rai-reference-project-')
    )
      throw new Error('UNSAFE_TEST_CLEANUP');
    await rm(dir, { recursive: true, force: true });
  }
});
const bib =
  '@misc{example,title={Long} % literal comment\n # { Title},author={Alice Example},year=2020}';
describe('reference-check/resolve project and CLI', () => {
  it('hashes the original UTF-8 bytes including a BOM and CRLF', async () => {
    const folder = await temporary(),
      source = '\uFEFF' + bib.replace(/\n/g, '\r\n');
    await writeFile(join(folder, 'refs.bib'), source);
    const input = await loadBibtexProject(folder);
    expect(input.files[0]?.sha256).toBe(
      createHash('sha256').update(Buffer.from(source)).digest('hex'),
    );
    expect(input.entries[0]?.reference.title).toBe('Long Title');
  });
  it('reads parsed literal metadata, nested bibliographies and hashes without changing source bytes', async () => {
    const folder = await temporary();
    await mkdir(join(folder, 'nested'));
    await writeFile(join(folder, 'nested', 'refs.bib'), bib);
    const input = await loadBibtexProject(folder);
    expect(input.entries).toMatchObject([
      {
        key: 'example',
        file: 'nested/refs.bib',
        reference: {
          title: 'Long Title',
          authors: ['Alice Example'],
          year: 2020,
        },
      },
    ]);
    expect(input.files[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(await readFile(join(folder, 'nested', 'refs.bib'), 'utf8')).toBe(
      bib,
    );
  });
  it('reports malformed files and duplicate definitions while retaining good first-wins entries', async () => {
    const folder = await temporary();
    await writeFile(join(folder, 'good.bib'), bib + '\n' + bib);
    await writeFile(join(folder, 'bad.bib'), '@misc{bad,title={');
    const input = await loadBibtexProject(folder);
    expect(input.entries).toHaveLength(1);
    expect(input.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['MALFORMED', 'DUPLICATE_ENTRY']),
    );
  });
  it('does not follow nested directory symlinks or read their bibliography', async () => {
    const folder = await temporary(),
      outside = await temporary();
    await writeFile(join(folder, 'refs.bib'), bib);
    await writeFile(
      join(outside, 'secret.bib'),
      '@misc{outside,title={Must not read}}',
    );
    await symlink(
      outside,
      join(folder, 'linked'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const input = await loadBibtexProject(folder);
    expect(input.entries).toHaveLength(1);
    expect(input.warnings).toContainEqual({
      file: 'linked',
      code: 'SYMLINK_SKIPPED',
    });
  });
  it('enforces bibliography byte limits', async () => {
    const folder = await temporary();
    await writeFile(join(folder, 'large.bib'), 'x'.repeat(2097153));
    await expect(loadBibtexProject(folder)).rejects.toThrow(
      'REFERENCE_PROJECT_LIMIT',
    );
  });
  it.each([false, true])(
    'runs the CLI cache-only composition with DBLP=%s without contacting indexes',
    async (withDblp) => {
      const folder = await temporary(),
        project = join(folder, 'paper');
      await mkdir(project);
      await writeFile(join(project, 'refs.bib'), bib);
      const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const output = join(folder, 'report.json');
      expect(
        await main([
          '--project',
          project,
          '--cache-dir',
          join(folder, 'cache'),
          '--output',
          output,
          ...(withDblp ? ['--with-dblp'] : []),
        ]),
      ).toBe(2);
      const report = JSON.parse(await readFile(output, 'utf8')) as {
        counts: { resolverCalls: number; entries: number };
        entries: { indexes: { index: string }[] }[];
      };
      expect(report.counts).toMatchObject({ resolverCalls: 0, entries: 1 });
      expect(report.entries).toHaveLength(1);
      expect(report.entries[0]?.indexes.map((index) => index.index)).toEqual([
        'crossref',
        'openalex',
        'semantic-scholar',
        'arxiv',
        ...(withDblp ? ['dblp'] : []),
      ]);
      expect(stdout.mock.calls[0]?.[0]).not.toContain('Long Title');
      expect(await readFile(join(project, 'refs.bib'), 'utf8')).toBe(bib);
    },
  );
  it('refuses output replacement and emits only static failure text', async () => {
    const folder = await temporary();
    await writeFile(join(folder, 'refs.bib'), bib);
    const output = join(folder, 'existing.json');
    await writeFile(output, 'ORIGINAL');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      await main([
        '--project',
        folder,
        '--cache-dir',
        join(folder, 'cache'),
        '--output',
        output,
      ]),
    ).toBe(1);
    expect(await readFile(output, 'utf8')).toBe('ORIGINAL');
    expect(error).toHaveBeenCalledWith('REFERENCE_RESOLUTION_FAILED');
  });
});
