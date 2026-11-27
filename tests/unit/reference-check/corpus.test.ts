import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import {
  OaiError,
  normalizeLicense,
  parseListRecords,
  toCandidate,
  type Candidate,
} from '../../../evals/benchmarks/reference-check/corpus/oai.js';
import {
  harvest,
  validateWindow,
} from '../../../evals/benchmarks/reference-check/corpus/harvest.js';
import {
  HttpError,
  politeClient,
  retryAfterMs,
} from '../../../evals/benchmarks/reference-check/corpus/polite.js';
import {
  bibKeys,
  citedKeys,
  inspectSource,
  isTar,
  safeEntryPath,
  unpackEprint,
} from '../../../evals/benchmarks/reference-check/corpus/eprint.js';
import {
  ShortfallError,
  corpusSchema,
  quotas,
  sampleStratified,
  selectBenchmark,
} from '../../../evals/benchmarks/reference-check/corpus/sample.js';
import {
  eprintUrl,
  storeSource,
  summaryTable,
} from '../../../evals/benchmarks/reference-check/corpus/download.js';

const fixture = (name: string) =>
  readFile(join(import.meta.dirname, 'fixtures', 'oai', name), 'utf8');
const window = { from: '2026-08-01', until: '2026-11-30' };

describe('OAI-PMH pages', () => {
  it('parses a saved arXivRaw page with its resumption token', async () => {
    const page = parseListRecords(await fixture('page-1.xml'));
    expect(page.records).toHaveLength(7);
    expect(page.resumptionToken).toBe(
      'verb%3DListRecords%26metadataPrefix%3DarXivRaw%26from%3D2026-11-10%26set%3Dcs%26skip%3D7',
    );
    const first = page.records[0]!;
    expect(first).toMatchObject({
      id: '2608.01692',
      deleted: false,
      categories: ['cs.LG'],
    });
    expect(first.versions.map((v) => v.version)).toEqual([1, 2, 3, 4]);
  });

  it('reads the last page, a deleted record and an empty token', async () => {
    const page = parseListRecords(await fixture('page-2.xml'));
    expect(page.records.map((r) => [r.id, r.deleted])).toEqual([
      ['2608.10317', false],
      ['2609.99999', true],
    ]);
    expect(page.resumptionToken).toBeNull();
  });

  it('filters by primary category, license and first-version date', async () => {
    const page = parseListRecords(await fixture('page-1.xml'));
    const results = Object.fromEntries(
      page.records.map((record) => [record.id, toCandidate(record, window)]),
    );
    expect(results).toEqual({
      '2608.01692': {
        id: '2608.01692',
        version: 4,
        primaryCategory: 'cs.LG',
        created: '2026-08-03',
        license: 'CC-BY-4.0',
      },
      '2608.06250': expect.objectContaining({
        primaryCategory: 'stat.ML',
        license: 'CC-BY-4.0',
      }),
      '2611.10448': expect.objectContaining({
        license: 'CC0-1.0',
        created: '2026-11-07',
      }),
      '2607.23338': 'created-out-of-window',
      '2608.22566': 'license',
      '2606.00336': 'category',
      '2611.09933': 'license',
    });
  });

  it('treats noRecordsMatch as empty and other protocol errors as failures', () => {
    const error = (code: string) =>
      `<?xml version="1.0"?><OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><error code="${code}">x</error></OAI-PMH>`;
    expect(parseListRecords(error('noRecordsMatch'))).toEqual({
      records: [],
      resumptionToken: null,
    });
    expect(() => parseListRecords(error('badResumptionToken'))).toThrow(
      OaiError,
    );
    expect(() => parseListRecords('<html>busy</html>')).toThrow('NOT_OAI_PMH');
  });

  it('normalises only CC BY 4.0 and CC0 licence URLs', () => {
    expect(
      normalizeLicense('https://creativecommons.org/licenses/by/4.0'),
    ).toBe('CC-BY-4.0');
    expect(
      normalizeLicense('http://creativecommons.org/publicdomain/zero/1.0/'),
    ).toBe('CC0-1.0');
    for (const url of [
      'http://creativecommons.org/licenses/by-sa/4.0/',
      'http://creativecommons.org/licenses/by-nc/4.0/',
      'http://arxiv.org/licenses/nonexclusive-distrib/1.0/',
      null,
    ])
      expect(normalizeLicense(url)).toBeNull();
  });
});

describe('harvest', () => {
  const noRecords =
    '<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><error code="noRecordsMatch"/></OAI-PMH>';
  const fakeOai = async () => {
    const pages = [await fixture('page-1.xml'), await fixture('page-2.xml')];
    const urls: string[] = [];
    const get = async (url: string) => {
      urls.push(url);
      const params = new URL(url).searchParams;
      if (params.get('set') === 'stat') return { body: Buffer.from(noRecords) };
      return {
        body: Buffer.from(
          params.has('resumptionToken') ? pages[1]! : pages[0]!,
        ),
      };
    };
    return { get, urls };
  };

  it('follows resumption tokens across sets and keeps sorted unique candidates', async () => {
    const { get, urls } = await fakeOai();
    const result = await harvest({ ...window, get });
    expect(result.candidates.map((c) => c.id)).toEqual([
      '2608.01692',
      '2608.06250',
      '2608.10317',
      '2611.10448',
    ]);
    expect(result).toMatchObject({ pages: 3, records: 9 });
    expect(result.rejected).toMatchObject({
      deleted: 1,
      license: 2,
      category: 1,
    });
    const first = new URL(urls[0]!).searchParams;
    expect(Object.fromEntries(first)).toEqual({
      verb: 'ListRecords',
      metadataPrefix: 'arXivRaw',
      set: 'cs',
      from: '2026-08-01',
    });
    // The token is sent URL-encoded, never with an `until` that would drop
    // papers revised after the window.
    expect(urls[1]).toContain('resumptionToken=verb%253DListRecords');
    expect(urls.some((url) => url.includes('until='))).toBe(false);
  });

  it('applies the creation window locally', async () => {
    const { get } = await fakeOai();
    const result = await harvest({
      from: '2026-08-01',
      until: '2026-10-31',
      get,
    });
    expect(result.candidates.map((c) => c.id)).not.toContain('2611.10448');
  });

  it('refuses windows before the corpus floor or in the wrong order', () => {
    expect(() => validateWindow('2026-07-31', '2026-10-31')).toThrow(
      'FROM_BEFORE_CORPUS_FLOOR',
    );
    expect(() => validateWindow('2026-10-31', '2026-10-01')).toThrow(
      'UNTIL_BEFORE_FROM',
    );
    expect(() => validateWindow('2026-10', '2026-10-31')).toThrow(
      'DATES_MUST_BE',
    );
  });
});

describe('polite client', () => {
  const clock = () => {
    let time = 0;
    const sleeps: number[] = [];
    return {
      now: () => time,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        time += ms;
      },
      sleeps,
    };
  };

  it('waits three seconds between requests and sends one at a time', async () => {
    const c = clock();
    let inFlight = 0;
    let maxInFlight = 0;
    const starts: number[] = [];
    const client = politeClient({
      ...c,
      fetch: async () => {
        starts.push(c.now());
        maxInFlight = Math.max(maxInFlight, ++inFlight);
        await Promise.resolve();
        inFlight--;
        return new Response('ok');
      },
    });
    await Promise.all([
      client.get('https://a'),
      client.get('https://b'),
      client.get('https://c'),
    ]);
    expect(starts).toEqual([0, 3000, 6000]);
    expect(maxInFlight).toBe(1);
  });

  it('never dispatches early when a timer fires before its deadline', async () => {
    let time = 0;
    const starts: number[] = [];
    const client = politeClient({
      now: () => time,
      // Each sleep ends 1 ms short, like a timer that fires early.
      sleep: async (ms) => {
        time += Math.max(1, ms - 1);
      },
      fetch: async () => {
        starts.push(time);
        return new Response('ok');
      },
    });
    await Promise.all([
      client.get('https://a'),
      client.get('https://b'),
      client.get('https://c'),
    ]);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(3000);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(3000);
    const stuck = politeClient({
      now: () => 0,
      sleep: async () => undefined,
      fetch: async () => new Response('ok'),
    });
    await stuck.get('https://a');
    await expect(stuck.get('https://b')).rejects.toThrow('CLOCK_NOT_ADVANCING');
  });

  it('honours Retry-After on 503 and gives up on 404', async () => {
    const c = clock();
    const statuses = [503, 200];
    const client = politeClient({
      ...c,
      fetch: async () =>
        new Response('x', {
          status: statuses.shift()!,
          headers: { 'retry-after': '20' },
        }),
    });
    await client.get('https://a');
    expect(c.sleeps).toContain(20_000);
    const missing = politeClient({
      ...clock(),
      fetch: async () => new Response('', { status: 404 }),
    });
    await expect(missing.get('https://a')).rejects.toBeInstanceOf(HttpError);
    expect(retryAfterMs('9999', 0)).toBe(600_000);
  });

  it('stops reading a response larger than the cap', async () => {
    const client = politeClient({
      ...clock(),
      maxBytes: 10,
      fetch: async () => new Response('x'.repeat(11)),
    });
    await expect(client.get('https://a')).rejects.toThrow('RESPONSE_TOO_LARGE');
  });
});

// Minimal ustar writer for tests.
function tarEntry(name: string, body: string, type = '0') {
  const data = Buffer.from(body);
  const header = Buffer.alloc(512);
  header.write(name.slice(0, 100), 0);
  header.write('0000644\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
  header.write('00000000000\0', 136);
  header.write('        ', 148);
  header.write(type, 156);
  header.write('ustar\0', 257);
  header.write('00', 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512);
  data.copy(padded);
  return Buffer.concat([header, padded]);
}
const tar = (...entries: Buffer[]) =>
  Buffer.concat([...entries, Buffer.alloc(1024)]);
const pax = (path: string) => {
  const record = (n: number) => `${n} path=${path}\n`;
  let length = record(0).length;
  while (record(length).length !== length) length = record(length).length;
  return record(length);
};

describe('e-print unpacking', () => {
  const bib =
    '@string{nips = "NeurIPS"}\n@article{a1, title={A}}\n@inproceedings{b2,\n title={B}}\n@comment{x}\n';
  const tex =
    '\\documentclass{article}\\begin{document}\\citep[see][p.~3]{a1, b2}% \\cite{ghost}\n\\end{document}';

  it('unpacks a gzipped tar and skips unsafe entries and links', () => {
    const archive = gzipSync(
      tar(
        tarEntry('./main.tex', tex),
        tarEntry('refs.bib', bib),
        tarEntry('../escape.tex', 'x'),
        tarEntry('/etc/passwd', 'x'),
        tarEntry('figs/a:b.png', 'x'),
        tarEntry('link.tex', '', '2'),
        tarEntry('PaxHeader', pax('sections/very-long-name.tex'), 'x'),
        tarEntry('ignored', '\\section{Long}'),
        tarEntry('Main.TEX', 'duplicate by case'),
      ),
    );
    const unpacked = unpackEprint(archive);
    expect(unpacked.kind).toBe('tar');
    expect(unpacked.files.map((f) => f.path)).toEqual([
      'main.tex',
      'refs.bib',
      'sections/very-long-name.tex',
    ]);
    expect(unpacked.skipped).toHaveLength(5);
  });

  it('recognises a single gzipped TeX file and a PDF', () => {
    expect(
      unpackEprint(gzipSync(Buffer.from(tex))).files.map((f) => f.path),
    ).toEqual(['main.tex']);
    expect(unpackEprint(Buffer.from('%PDF-1.7 ...')).kind).toBe('pdf');
    expect(unpackEprint(Buffer.from('random bytes')).kind).toBe('unknown');
  });

  it('detects payloads of 512 bytes or more that are not tar without throwing', () => {
    const longTex = Buffer.from(
      '\\documentclass{article}\n\\begin{document}\n' +
        'A bibliography example with ordinary prose. '.repeat(30) +
        '\n\\end{document}',
    );
    expect(longTex.length).toBeGreaterThan(512);
    for (const payload of [longTex, gzipSync(longTex)]) {
      const unpacked = unpackEprint(payload);
      expect(unpacked.kind).toBe('single-tex');
      expect(unpacked.files[0]!.data.equals(longTex)).toBe(true);
    }
    const longPdf = Buffer.concat([
      Buffer.from('%PDF-1.7\n'),
      Buffer.alloc(2000, 0x41),
    ]);
    expect(unpackEprint(longPdf).kind).toBe('pdf');
    expect(unpackEprint(gzipSync(longPdf)).kind).toBe('pdf');
    const noise = Buffer.alloc(4096, 0x7a);
    expect(isTar(noise)).toBe(false);
    expect(unpackEprint(noise).kind).toBe('unknown');
    expect(unpackEprint(gzipSync(noise)).kind).toBe('unknown');
    // High bit set where the checksum would be: still not a tar, no throw.
    const binary = Buffer.alloc(1024, 0xff);
    expect(isTar(binary)).toBe(false);
    expect(unpackEprint(binary).kind).toBe('unknown');
  });

  it('still rejects a real archive whose first header is corrupt', () => {
    const archive = tar(tarEntry('main.tex', tex));
    archive[0] = archive[0]! ^ 0x01;
    expect(isTar(archive)).toBe(true);
    expect(() => unpackEprint(archive)).toThrow('TAR_BAD_CHECKSUM');
    expect(() => unpackEprint(gzipSync(archive))).toThrow('TAR_BAD_CHECKSUM');
  });

  it('rejects corrupt or oversized archives', () => {
    const good = tar(tarEntry('main.tex', tex));
    const corrupt = tar(tarEntry('main.tex', tex), tarEntry('refs.bib', bib));
    corrupt[1024] = 0x41;
    expect(() => unpackEprint(corrupt)).toThrow('TAR_BAD_CHECKSUM');
    expect(() =>
      unpackEprint(good, {
        maxFiles: 10,
        maxFileBytes: 10,
        maxTotalBytes: 100,
      }),
    ).toThrow('TAR_FILE_TOO_LARGE');
  });

  it('accepts only safe relative paths', () => {
    expect(safeEntryPath('./a/b.tex')).toBe('a/b.tex');
    for (const bad of [
      '',
      '..',
      'a/../b',
      'C:/x',
      'a\\b',
      'con.tex',
      'a./b',
      'x\u0001',
    ])
      expect(safeEntryPath(bad)).toBeNull();
  });

  it('counts entries and cited keys', () => {
    expect(bibKeys(bib)).toEqual(['a1', 'b2']);
    expect([...citedKeys(tex)]).toEqual(['a1', 'b2']);
    expect([...citedKeys('\\citet*{x} \\nocite{*} \\parencite{y}')]).toEqual([
      'x',
      '*',
      'y',
    ]);
    const stats = inspectSource(
      unpackEprint(tar(tarEntry('main.tex', tex), tarEntry('refs.bib', bib))),
    );
    expect(stats).toMatchObject({
      hasTex: true,
      hasBib: true,
      bblOnly: false,
      bibEntries: 2,
      citedEntries: 2,
    });
    expect(
      inspectSource(
        unpackEprint(tar(tarEntry('main.tex', tex), tarEntry('main.bbl', 'x'))),
      ),
    ).toMatchObject({ hasBib: false, bblOnly: true });
  });
});

describe('storing sources', () => {
  const dirs: string[] = [];
  afterAll(async () => {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  });

  it('writes only inside the paper directory and replaces earlier output', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rc-sources-'));
    dirs.push(root);
    const archive = tar(
      tarEntry('main.tex', '\\documentclass{x}'),
      tarEntry('sec/a.tex', 'a'),
    );
    await storeSource(root, '2608.01692', archive);
    const { stats } = await storeSource(root, '2608.01692', archive);
    expect(stats.texFiles).toBe(2);
    expect((await readdir(root)).sort()).toEqual(['2608.01692']);
    expect(
      await readFile(join(root, '2608.01692', 'sec', 'a.tex'), 'utf8'),
    ).toBe('a');
    await expect(storeSource(root, '../x', archive)).rejects.toThrow(
      'UNSAFE_PAPER_DIR',
    );
  });

  it('builds the e-print URL for an exact version', () => {
    expect(eprintUrl('2608.01692', 4)).toBe(
      'https://export.arxiv.org/e-print/2608.01692v4',
    );
  });
});

describe('sampling and selection', () => {
  const categories = ['cs.LG', 'cs.CV', 'cs.CL', 'stat.ML'] as const;
  const candidates: Candidate[] = Array.from({ length: 400 }, (_, i) => ({
    id: `2609.${String(10000 + i)}`,
    version: 1,
    primaryCategory: categories[i % 4]!,
    created: `2026-${String(8 + (i % 4)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
    license: 'CC-BY-4.0',
  }));
  const stats = {
    kind: 'tar' as const,
    texFiles: 1,
    bibFiles: 1,
    hasTex: true,
    hasBib: true,
    bblOnly: false,
    bibEntries: 60,
    citedEntries: 55,
  };

  it('computes category quotas that add up', () => {
    expect(quotas(200)).toEqual({
      'cs.LG': 82,
      'cs.CV': 66,
      'cs.CL': 42,
      'stat.ML': 10,
    });
    expect(quotas(60)).toEqual({
      'cs.LG': 25,
      'cs.CV': 20,
      'cs.CL': 12,
      'stat.ML': 3,
    });
  });

  it('samples deterministically by seed and stratum', () => {
    const a = sampleStratified(candidates, 200, 1);
    expect(a.map((c) => c.id)).toEqual(
      sampleStratified(candidates, 200, 1).map((c) => c.id),
    );
    expect(a.map((c) => c.id)).not.toEqual(
      sampleStratified(candidates, 200, 2).map((c) => c.id),
    );
    expect(a.filter((c) => c.primaryCategory === 'cs.LG')).toHaveLength(82);
    expect(a.filter((c) => c.primaryCategory === 'stat.ML')).toHaveLength(10);
  });

  it('fills a short stratum from the others', () => {
    const fewStat = candidates.filter(
      (c, i) => c.primaryCategory !== 'stat.ML' || i < 12,
    );
    const sample = sampleStratified(fewStat, 200, 1);
    expect(sample).toHaveLength(200);
    expect(sample.filter((c) => c.primaryCategory === 'stat.ML')).toHaveLength(
      3,
    );
  });

  it('holds out the 40 most recent and validates as a corpus', () => {
    const papers = selectBenchmark(
      candidates.slice(0, 120).map((c) => ({ ...c, stats })),
      1,
    );
    const corpus = corpusSchema.parse({
      schemaVersion: 'reference-check-corpus@1',
      seed: 1,
      sampleSize: 200,
      candidatesSha256: '0'.repeat(64),
      rule: 'test',
      papers,
    });
    expect(corpus.papers.filter((p) => p.split === 'held-out')).toHaveLength(
      40,
    );
    expect(() => selectBenchmark([], 1)).toThrow(ShortfallError);
  });

  it('prints the source table for the PR', () => {
    const table = summaryTable([
      { id: '2609.10000', version: 1, status: 'ok', ...stats },
      {
        id: '2609.10001',
        version: 1,
        status: 'ok',
        ...stats,
        hasBib: false,
        bblOnly: true,
        bibEntries: 0,
        citedEntries: 0,
      },
      { id: '2609.10002', version: 1, status: 'failed', error: 'HTTP_404' },
    ]);
    expect(table).toContain('| Sources attempted | 3 |');
    expect(table).toContain('| With `.bib` | 1 (50.0%) |');
    expect(table).toContain('| With `.bbl` only | 1 (50.0%) |');
  });
});

describe('committed corpus', () => {
  it('lists 60 redistributable papers with the planned splits', async () => {
    const corpus = corpusSchema.parse(
      JSON.parse(
        await readFile(
          join(
            import.meta.dirname,
            '../../../evals/benchmarks/reference-check/corpus.json',
          ),
          'utf8',
        ),
      ),
    );
    expect(corpus.papers.every((p) => p.created >= '2026-08-01')).toBe(true);
    expect(
      corpus.papers.every((p) => p.citedEntries >= 20 && p.citedEntries <= 150),
    ).toBe(true);
  });
});
