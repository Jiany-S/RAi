import { randomUUID } from 'node:crypto';
import type {
  Project,
  ProjectProfile,
} from '../../src/domain/project-profile/contracts.js';
import type { ProjectRepository } from '../../src/domain/project-profile/repository.js';
import type { Actor, RequestContext } from '../../src/domain/context.js';
import { createProjectService } from '../../src/domain/project-profile/service.js';
import { createPlatform } from '../../src/platform.js';
import type { WorkflowBindings } from '../../src/workflows/contracts.js';
import type { OperationRecord } from '../../src/observability/metrics.js';
import { createRunContext } from '../../src/observability/context.js';

export const alice: Actor = { subject: '10000000-0000-4000-8000-000000000001' };
export const bob: Actor = { subject: '10000000-0000-4000-8000-000000000002' };
export const aliceToken = 'a'.repeat(43);
export const bobToken = 'b'.repeat(43);
export const profile: ProjectProfile = {
  title: 'Synthetic microscopy project',
  aims: [
    {
      text: 'Segment cells',
      source: {
        kind: 'fixture',
        reference: 'synthetic:aims',
        recordedAt: '2026-10-10T00:00:00Z',
      },
    },
  ],
  methods: [
    {
      text: 'Computer vision',
      source: {
        kind: 'fixture',
        reference: 'synthetic:methods',
        recordedAt: '2026-10-10T00:00:00Z',
      },
    },
  ],
  keywords: [
    {
      text: 'microscopy',
      source: {
        kind: 'fixture',
        reference: 'synthetic:keywords',
        recordedAt: '2026-10-10T00:00:00Z',
      },
    },
  ],
  context: [],
};
export function context(actor = alice): RequestContext {
  return { ...createRunContext(), actor, signal: new AbortController().signal };
}
/** Explicit test double. Production storage is always PostgreSQL. */
export function memoryRepository(): ProjectRepository {
  const rows = new Map<string, Project>();
  const own = (owner: string, id: string) => {
    const row = rows.get(id);
    return row?.ownerId === owner ? structuredClone(row) : undefined;
  };
  return {
    async create(ownerId, input) {
      const row: Project = {
        ...structuredClone(input),
        id: randomUUID(),
        ownerId,
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      rows.set(row.id, row);
      return structuredClone(row);
    },
    async get(owner, id) {
      return own(owner, id);
    },
    async list(owner, query) {
      return [...rows.values()]
        .filter(
          (row) =>
            row.ownerId === owner && (!query.after || row.id > query.after),
        )
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, query.limit)
        .map((row) => structuredClone(row));
    },
    async update(owner, id, expected, input) {
      const row = own(owner, id);
      if (!row || row.version !== expected) return undefined;
      const updated = {
        ...row,
        ...structuredClone(input),
        version: expected + 1,
        updatedAt: new Date().toISOString(),
      };
      rows.set(id, updated);
      return structuredClone(updated);
    },
  };
}
export function harness(workflows: WorkflowBindings = {}, timeoutMs = 500) {
  const records: OperationRecord[] = [];
  const repository = memoryRepository();
  const projects = createProjectService(repository);
  const platform = createPlatform(projects, {
    workflows,
    timeoutMs,
    metrics: { record: (record) => records.push(record) },
  });
  return { platform, projects, records, repository };
}
