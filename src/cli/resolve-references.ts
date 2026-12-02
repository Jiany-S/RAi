import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { ReferenceResolver } from '../connectors/resolver.js';
import { createCrossrefResolver } from '../connectors/crossref/index.js';
import { createOpenAlexResolver } from '../connectors/openalex/resolver.js';
import { createSemanticScholarResolver } from '../connectors/semantic-scholar/resolver.js';
import { createArxivResolver } from '../connectors/arxiv/index.js';
import { createDblpResolver } from '../connectors/dblp/index.js';
import { loadBibtexProject } from '../references/project.js';
import { createDiskResolutionCache } from '../references/resolution-cache.js';
import { resolveReferences } from '../references/resolve.js';

export async function main(args = process.argv.slice(2)): Promise<number> {
  try {
    const { values } = parseArgs({
      args,
      options: {
        project: { type: 'string' },
        output: { type: 'string' },
        'cache-dir': {
          type: 'string',
          default: '.tools/reference-check/cache',
        },
        live: { type: 'boolean', default: false },
        'cache-only': { type: 'boolean', default: false },
        refresh: { type: 'boolean', default: false },
        'timeout-ms': { type: 'string', default: '300000' },
        concurrency: { type: 'string', default: '4' },
        'with-dblp': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
      strict: true,
      allowPositionals: false,
    });
    if (values.help) {
      console.log(
        'resolve-references --project <folder> [--live | --cache-only] [--refresh] [--with-dblp] [--cache-dir <folder>] [--output <new-file>] [--timeout-ms <ms>] [--concurrency <1-16>]',
      );
      console.log(
        'Default: cache only. --live transmits bibliography metadata to four public indexes (five with --with-dblp); no full manuscript, model or TeX execution.',
      );
      return 0;
    }
    if (
      !values.project ||
      (values.live && values['cache-only']) ||
      (values.refresh && !values.live)
    )
      throw new Error('INVALID_RESOLUTION_OPTIONS');
    const timeoutMs = Number(values['timeout-ms']),
      concurrency = Number(values.concurrency);
    const input = await loadBibtexProject(values.project);
    const openalex = values.live
      ? createOpenAlexResolver({
          budgetDirectory: join(
            resolve(values['cache-dir']),
            '..',
            'openalex-budget',
          ),
        })
      : undefined;
    const cacheOnlyResolver: ReferenceResolver = {
      lookupById: async () => {
        throw new Error('CACHE_ONLY_DISPATCH');
      },
      lookupByEntry: async () => {
        throw new Error('CACHE_ONLY_DISPATCH');
      },
    };
    const stop = new AbortController();
    const interrupt = () => stop.abort();
    process.once('SIGINT', interrupt);
    let result;
    try {
      result = await resolveReferences(
        input.entries,
        {
          cache: createDiskResolutionCache(values['cache-dir']),
          resolvers: {
            crossref: values.live
              ? createCrossrefResolver()
              : cacheOnlyResolver,
            openalex: openalex ?? cacheOnlyResolver,
            'semantic-scholar': values.live
              ? createSemanticScholarResolver()
              : cacheOnlyResolver,
            arxiv: values.live ? createArxivResolver() : cacheOnlyResolver,
            ...(values['with-dblp']
              ? { dblp: values.live ? createDblpResolver() : cacheOnlyResolver }
              : {}),
          },
        },
        {
          cacheOnly: !values.live,
          refresh: values.refresh,
          timeoutMs,
          concurrency,
          signal: stop.signal,
        },
      );
    } finally {
      process.removeListener('SIGINT', interrupt);
    }
    if (input.warnings.length) result.status = 'partial';
    const output = resolve(
      values.output ??
        join(
          '.tools/reference-check/runs',
          'resolution-' + randomUUID() + '.json',
        ),
    );
    await mkdir(dirname(output), { recursive: true });
    await writeFile(
      output,
      JSON.stringify(
        {
          ...result,
          mode: values.live ? 'live' : 'cache-only',
          inputFiles: input.files,
          inputWarnings: input.warnings,
          openalexBudget: openalex?.budget() ?? null,
        },
        null,
        2,
      ) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      JSON.stringify({
        status: result.status,
        output,
        counts: result.counts,
        inputWarnings: input.warnings.length,
      }),
    );
    return result.status === 'complete' ? 0 : 2;
  } catch {
    console.error('REFERENCE_RESOLUTION_FAILED');
    return 1;
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = await main();
