import type {
  AuthorWorks,
  Researcher,
  Evidence,
} from '../../src/workflows/collaborator-scout/contracts.js';
import { createHash } from 'node:crypto';
import type { Project } from '../../src/domain/project-profile/contracts.js';
import { ApplicationError } from '../../src/domain/errors.js';
import {
  AttemptRefused,
  type ScoutTools,
  type ToolContext,
} from '../../src/workflows/collaborator-scout/tools.js';
import type { HttpGate } from '../../src/workflows/collaborator-scout/tools.js';
import { alice } from './platform.js';
import { paper } from './radar.js';

export const asOf = '2026-10-21';
export const source = {
  kind: 'fixture',
  reference: 'synthetic:scout-test',
  recordedAt: '2026-10-21T00:00:00Z',
} as const;
const fact = (text: string) => ({ text, source });

/** Synthetic project; the sentinels in aims, context and title must never reach a public query. */
export function scoutProject(overrides: Partial<Project> = {}): Project {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    ownerId: alice.subject,
    version: 1,
    createdAt: '2026-10-10T00:00:00Z',
    updatedAt: '2026-10-10T00:00:00Z',
    title: 'Sentinel title zebraquartz',
    aims: [
      fact('quantify uncertainty of segmentation masks aimsentinelwombat'),
    ],
    methods: [fact('deep learning'), fact('image analysis')],
    keywords: [
      fact('cell segmentation'),
      fact('microscopy'),
      fact('low contrast'),
    ],
    context: [fact('private context contextsentinelquokka')],
    ...overrides,
  };
}

export function researcher(
  id: string,
  name: string,
  overrides: Partial<Researcher> = {},
): Researcher {
  return {
    id,
    displayName: { trust: 'untrusted', text: name, source: 'test' },
    sources: [source],
    identity: { status: 'unverified', evidenceIds: [] },
    affiliations: [],
    expertise: [],
    ...overrides,
  };
}

export function authorWorks(
  authorId: string,
  works: {
    id: string;
    title: string;
    abstract?: string;
    date?: string;
    authorIds?: string[];
    authorOrcids?: Record<string, string>;
  }[],
  overrides: Partial<AuthorWorks> = {},
): AuthorWorks {
  return {
    authorId,
    mode: 'offline',
    works: works.map((w) => ({
      paper: paper(w.id, w.title, w.abstract),
      authorIds: w.authorIds ?? [authorId],
      ...(w.date ? { publicationDate: w.date } : {}),
      authorOrcids:
        w.authorOrcids ??
        Object.fromEntries(
          (w.authorIds ?? [authorId]).map((id) => [
            id,
            `0000-0000-9000-${(id.match(/A([0-9]+)$/)?.[1] ?? '1').slice(-4).padStart(4, '0')}`,
          ]),
        ),
    })),
    retrieval: { status: 'complete', warnings: [] },
    attempts: { http: 1, retries: 0, pages: 1 },
    ...overrides,
  };
}

// ---- Fake provider -------------------------------------------------------------------------

export interface FakeFault {
  tool: 'searchAuthors' | 'getAuthor' | 'listAuthorWorks';
  authorId?: string;
  /** Number of HTTP attempts that fail before one succeeds, or every attempt. */
  failures: number | 'always';
  code?: 'PROVIDER_UNAVAILABLE' | 'RATE_LIMITED' | 'OUTPUT_INVALID';
  /** The tool never settles and ignores the abort signal. */
  hang?: boolean;
}
export interface FakeProviderOptions {
  search: Researcher[];
  details?: Record<string, Researcher>;
  works: Record<string, AuthorWorks>;
  faults?: FakeFault[];
  /** Internal provider retries after a failed request, each reserved through the gate. */
  retries?: number;
}

/** A recording provider that reserves an attempt through the gate before every outbound request. */
export function fakeTools(options: FakeProviderOptions) {
  function references(researchers: readonly Researcher[]): Evidence[] {
    return [
      ...new Map(
        researchers.flatMap((researcher) =>
          [
            ...researcher.identity.evidenceIds,
            ...researcher.affiliations.map((item) => item.evidenceId),
            ...researcher.expertise.flatMap((item) => item.evidenceIds),
          ].map((id): [string, Evidence] => {
            const claim = `Synthetic fetched reference ${id}.`;
            return [
              id,
              {
                id,
                kind: 'retrieved_claim',
                claim: { trust: 'untrusted', text: claim, source: 'test' },
                authorIds: [researcher.id],
                workIds: [],
                source,
                observedAt: source.recordedAt,
                contentHash: createHash('sha256').update(claim).digest('hex'),
              },
            ];
          }),
        ),
      ).values(),
    ];
  }
  const calls: {
    tool: string;
    authorId?: string;
    query?: string;
    since?: string;
    limit?: number;
  }[] = [];
  const failuresLeft = new Map<FakeFault, number>();
  for (const fault of options.faults ?? [])
    failuresLeft.set(
      fault,
      fault.failures === 'always' ? Infinity : fault.failures,
    );

  async function request<T>(
    tool: FakeFault['tool'],
    authorId: string | undefined,
    gate: HttpGate,
    ok: () => T,
  ): Promise<T> {
    const fault = (options.faults ?? []).find(
      (f) =>
        f.tool === tool &&
        (f.authorId === undefined || f.authorId === authorId),
    );
    const max = 1 + (options.retries ?? 0);
    for (let attempt = 0; attempt < max; attempt++) {
      const ticket = gate.reserve(attempt === 0 ? 'request' : 'retry');
      if (!ticket) throw new AttemptRefused();
      if (fault?.hang) return new Promise<T>(() => {});
      const left = fault ? (failuresLeft.get(fault) ?? 0) : 0;
      if (fault && left > 0) {
        failuresLeft.set(fault, left - 1);
        gate.settle(ticket, { outcome: 'failure' });
        if (attempt === max - 1)
          throw new ApplicationError(fault.code ?? 'PROVIDER_UNAVAILABLE');
        continue;
      }
      gate.settle(ticket, { outcome: 'success' });
      return ok();
    }
    throw new ApplicationError('PROVIDER_UNAVAILABLE');
  }

  const tools: ScoutTools = {
    searchAuthors(_ctx: ToolContext, input) {
      calls.push({
        tool: 'searchAuthors',
        query: input.query,
        limit: input.limit,
      });
      return request('searchAuthors', undefined, input.gate, () => ({
        authors: options.search.slice(0, input.limit),
        evidence: references(options.search.slice(0, input.limit)),
        retrieval: { status: 'complete' as const, warnings: [] },
      }));
    },
    getAuthor(_ctx: ToolContext, input) {
      calls.push({ tool: 'getAuthor', authorId: input.authorId });
      return request('getAuthor', input.authorId, input.gate, () => {
        const author =
          options.details?.[input.authorId] ??
          options.search.find((a) => a.id === input.authorId)!;
        return {
          author,
          evidence: references([author]),
          retrieval: { status: 'complete' as const, warnings: [] },
        };
      });
    },
    listAuthorWorks(_ctx: ToolContext, input) {
      calls.push({
        tool: 'listAuthorWorks',
        authorId: input.authorId,
        since: input.since,
        limit: input.limit,
      });
      return request(
        'listAuthorWorks',
        input.authorId,
        input.gate,
        () => options.works[input.authorId] ?? authorWorks(input.authorId, []),
      );
    },
  };
  return { tools, calls };
}
