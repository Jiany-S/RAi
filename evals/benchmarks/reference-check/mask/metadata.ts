import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import {
  openAlexHeaders,
  openAlexKey,
  publicMetadataPayload,
} from '../run/auth.js';
import { canonicalQuery } from '../run/cache.js';
import { resolverResponseSchema } from '../run/types.js';
import type { DenyList } from '../run/leak-guard.js';
import { lookupId, type Candidate } from './select.js';

const host = 'api.openalex.org';
const openWork = z.object({
  id: z.string().trim().min(1),
  doi: z.string().trim().min(1).nullable(),
  cited_by_count: z.number().int().nonnegative(),
});
type Work = z.infer<typeof openWork>;

interface Transport {
  fetch: typeof fetch;
  now(): number;
  wait(milliseconds: number): Promise<unknown>;
}

export function createMaskMetadata(
  directory: string,
  offline: boolean,
  transport: Transport = {
    fetch,
    now: Date.now,
    wait: (milliseconds) => setTimeout(milliseconds),
  },
) {
  const key = openAlexKey();
  const resolved = new Map<string, Work | null>();
  const unavailable = new Set<string>();
  const written: string[] = [];
  let nextRequest = -Infinity;
  let requests = 0;
  let retries = 0;
  let hits = 0;
  let cacheErrors = 0;

  async function request(url: string, retryDelay = 0) {
    const wait = Math.max(retryDelay, nextRequest - transport.now());
    if (wait > 0) await transport.wait(Math.ceil(wait));
    nextRequest = transport.now() + 1000;
    requests++;
    try {
      return await transport.fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: openAlexHeaders(key),
      });
    } catch {
      return null;
    }
  }

  async function lookup(url: string, identifier: string): Promise<Work | null> {
    const key = canonicalQuery({ index: 'openalex', url });
    const filename = `mask-metadata-${createHash('sha256').update(key).digest('hex')}.json`;
    const file = join(directory, filename);
    try {
      const raw = JSON.parse(await readFile(file, 'utf8')) as unknown;
      const cached = openWork.nullable().safeParse(raw);
      if (cached.success) {
        hits++;
        return cached.data;
      }
      cacheErrors++;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') cacheErrors++;
    }
    const fail = () => {
      unavailable.add(identifier);
      return null;
    };
    if (offline) return fail();
    let response = await request(url);
    if (response && (response.status === 429 || response.status === 503)) {
      const header = response.headers.get('Retry-After');
      const seconds = header === null ? NaN : Number(header);
      const millis = Number.isFinite(seconds)
        ? seconds * 1000
        : Date.parse(header ?? '') - transport.now();
      const delay = Number.isFinite(millis)
        ? Math.max(0, Math.min(millis, 30_000))
        : 0;
      await response.body?.cancel().catch(() => {});
      retries++;
      response = await request(url, delay);
    }
    if (!response) return fail();
    let work: Work | null = null;
    if (response.ok) {
      const raw = resolverResponseSchema.safeParse({
        status: 'found',
        payload: await response.json().catch(() => null),
      });
      const body = openWork.safeParse(
        raw.success && raw.data.status === 'found'
          ? publicMetadataPayload(raw.data.payload, key)
          : null,
      );
      if (!body.success) return fail();
      work = body.data;
    } else if (response.status !== 404) {
      await response.body?.cancel().catch(() => {});
      return fail();
    } else {
      await response.body?.cancel().catch(() => {});
    }
    try {
      await mkdir(directory, { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(work) + '\n');
      await rename(temporary, file);
      written.push(filename);
    } catch {
      cacheErrors++;
    }
    return work;
  }

  async function openAlexWork(id: string) {
    const doi = id.startsWith('arxiv:')
      ? `10.48550/arxiv.${id.slice(6)}`
      : id.slice(4);
    const identifier = doi.toLowerCase();
    if (!resolved.has(identifier)) {
      const path = doi
        .split('/')
        .map((part) => encodeURIComponent(Buffer.from(part).toString('utf8')))
        .join('/');
      resolved.set(
        identifier,
        await lookup(
          `https://${host}/works/https://doi.org/${path}?select=id,doi,cited_by_count`,
          identifier,
        ),
      );
    }
    return resolved.get(identifier) ?? null;
  }
  return {
    async popularity(candidates: readonly Candidate[]) {
      const counts = new Map<string, number>();
      for (const candidate of candidates) {
        const id = lookupId(candidate.work);
        if (!id || counts.has(id)) continue;
        const work = await openAlexWork(id);
        if (work) counts.set(id, work.cited_by_count);
      }
      return counts;
    },
    async identifiers(deny: DenyList): Promise<DenyList> {
      const id = deny.arxivIds[0];
      const work = id ? await openAlexWork(`arxiv:${id}`) : null;
      return {
        ...deny,
        openAlexId: work?.id ?? null,
        semanticScholarId: null,
        doi: work?.doi ?? deny.doi,
      };
    },
    report: () => ({
      offline,
      requests: { [host]: requests },
      retries,
      hits,
      written,
      unavailable: unavailable.size,
      cacheErrors,
    }),
  };
}
