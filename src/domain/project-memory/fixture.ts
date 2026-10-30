import type { Project } from '../project-profile/contracts.js';
import { projectSchema, profileSchema } from '../project-profile/contracts.js';
import { requireActor } from '../context.js';
import {
  MemoryError,
  type FactProposal,
  type SelectedDocument,
  type StoredDecision,
} from './contracts.js';
import type { MemoryRepository, MemoryTransaction } from './repository.js';

/** Explicit synthetic fixture only. Never installed in production composition. */
export function createFixtureMemoryRepository(input: {
  projects: Project[];
  documents: SelectedDocument[];
  beforeCommit?: () => void;
}) {
  let state = {
    projects: new Map(input.projects.map((p) => [p.id, structuredClone(p)])),
    documents: new Map(input.documents.map((d) => [d.id, structuredClone(d)])),
    proposals: new Map<string, FactProposal>(),
    decisions: new Map<string, StoredDecision>(),
  };
  let tail = Promise.resolve();
  async function exclusive<T>(body: () => Promise<T>): Promise<T> {
    const previous = tail;
    let unlock!: () => void;
    tail = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    try {
      return await body();
    } finally {
      unlock();
    }
  }
  const repository: MemoryRepository = {
    async transaction(context, projectId, body) {
      return exclusive(async () => {
        const owner = requireActor(context).subject,
          next = structuredClone(state);
        const project = next.projects.get(projectId);
        if (!project || project.ownerId !== owner)
          throw new MemoryError('NOT_FOUND');
        const matches = (p: FactProposal) =>
          p.ownerId === owner && p.projectId === projectId;
        const key = (id: string) => `${owner}:${projectId}:${id}`;
        const tx: MemoryTransaction = {
          project: structuredClone(project),
          async getDocument(id) {
            const doc = next.documents.get(id);
            return doc?.ownerId === owner && doc.projectId === projectId
              ? structuredClone(doc)
              : undefined;
          },
          async list() {
            return structuredClone(
              [...next.proposals.values()].filter(matches),
            );
          },
          async search(terms) {
            return structuredClone(
              [...next.proposals.values()].filter(
                (p) =>
                  matches(p) &&
                  p.state === 'accepted' &&
                  terms.some((term) => p.text.toLowerCase().includes(term)),
              ),
            );
          },
          async get(id) {
            const p = next.proposals.get(id);
            return p && matches(p) ? structuredClone(p) : undefined;
          },
          async insert(p) {
            if (!matches(p)) throw new MemoryError('NOT_FOUND');
            const prior = [...next.proposals.values()].find(
              (row) =>
                matches(row) &&
                row.documentId === p.documentId &&
                row.fingerprint === p.fingerprint,
            );
            if (!prior) next.proposals.set(p.id, structuredClone(p));
            return structuredClone(prior ?? p);
          },
          async save(p) {
            if (!matches(p) || !next.proposals.has(p.id))
              throw new MemoryError('NOT_FOUND');
            next.proposals.set(p.id, structuredClone(p));
          },
          async decision(id) {
            return structuredClone(next.decisions.get(key(id)));
          },
          async recordDecision(id, _proposalId, decision) {
            if (next.decisions.has(key(id)))
              throw new MemoryError('REVIEW_CONFLICT');
            next.decisions.set(key(id), structuredClone(decision));
          },
          async updateProfile(profile) {
            const current = next.projects.get(projectId)!;
            if (current.version !== project.version)
              throw new MemoryError('VERSION_CONFLICT');
            const updated = projectSchema.parse({
              ...current,
              ...profileSchema.parse(profile),
              version: current.version + 1,
            });
            next.projects.set(projectId, updated);
            return updated.version;
          },
        };
        const result = await body(tx);
        input.beforeCommit?.();
        if (context.signal.aborted) throw new MemoryError('CANCELLED');
        state = next;
        return result;
      });
    },
  };
  return {
    mode: 'fixture' as const,
    async reset() {
      await exclusive(async () => {
        state = {
          projects: new Map(
            input.projects.map((p) => [p.id, structuredClone(p)]),
          ),
          documents: new Map(
            input.documents.map((d) => [d.id, structuredClone(d)]),
          ),
          proposals: new Map(),
          decisions: new Map(),
        };
      });
    },
    repository,
    project(id: string) {
      return structuredClone(state.projects.get(id));
    },
    projects(owner: string) {
      return structuredClone(
        [...state.projects.values()].filter((p) => p.ownerId === owner),
      );
    },
    documents(owner: string, projectId: string) {
      return structuredClone(
        [...state.documents.values()].filter(
          (d) => d.ownerId === owner && d.projectId === projectId,
        ),
      );
    },
    async setProject(project: Project) {
      await exclusive(async () => {
        state.projects.set(
          project.id,
          structuredClone(projectSchema.parse(project)),
        );
      });
    },
    async deleteProject(owner: string, id: string, version: number) {
      await exclusive(async () => {
        const project = state.projects.get(id);
        if (!project || project.ownerId !== owner)
          throw new MemoryError('NOT_FOUND');
        if (project.version !== version)
          throw new MemoryError('VERSION_CONFLICT');
        state.projects.delete(id);
        for (const [key, doc] of state.documents)
          if (doc.ownerId === owner && doc.projectId === id)
            state.documents.delete(key);
        for (const [key, p] of state.proposals)
          if (p.ownerId === owner && p.projectId === id)
            state.proposals.delete(key);
        for (const key of state.decisions.keys())
          if (key.startsWith(`${owner}:${id}:`)) state.decisions.delete(key);
      });
    },
    async setDocument(doc: SelectedDocument) {
      await exclusive(async () => {
        state.documents.set(doc.id, structuredClone(doc));
      });
    },
  };
}
