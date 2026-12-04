import { createHash } from 'node:crypto';
import type { Actor } from '../domain/context.js';
import type { CitationProjectService } from '../citation-projects/service.js';
import type { ImportReceipt } from '../citation-projects/contracts.js';
import { createGitHubProjectFetcher, GitHubImportError } from './github.js';
import type { GitHubProject, GitHubProvenance } from './github.js';

/** A short intake-to-review handoff, never a credential cache or persisted provider URL. */
export function createGitHubIntake(options: {
  service: Pick<CitationProjectService, 'importFile'>;
  fetchProject?: ReturnType<typeof createGitHubProjectFetcher>;
  onImport?: (actor: Actor, receipt: ImportReceipt) => void | Promise<void>;
  now?: () => number;
}) {
  const fetchProject = options.fetchProject ?? createGitHubProjectFetcher();
  const now = options.now ?? Date.now;
  const origins = new Map<
    string,
    { projectId: string; at: number; provenance: GitHubProvenance }
  >();
  const key = (actor: Actor, snapshotId: string) =>
    actor.subject + ':' + snapshotId;
  const prune = () => {
    for (const [id, value] of origins)
      if (now() - value.at > 3600000) origins.delete(id);
    while (origins.size > 500) origins.delete(origins.keys().next().value!);
  };
  /** Constructor-trusted prepared bytes only; never expose this port as tool input. */
  const importPrepared = async (
    actor: Actor,
    project: GitHubProject,
    signal: AbortSignal,
    beforePublish?: () => Promise<void>,
  ) => {
    prune();
    if (signal.aborted) throw new GitHubImportError('CANCELLED');
    const idempotencyKey =
      'gh-' +
      createHash('sha256')
        .update(
          JSON.stringify([
            actor.subject,
            project.provenance.repository,
            project.provenance.commit,
            project.provenance.directory,
            project.provenance.normalizedHash,
          ]),
        )
        .digest('hex');
    await beforePublish?.();
    if (signal.aborted) throw new GitHubImportError('CANCELLED');
    const result = await options.service.importFile(
      actor,
      {
        idempotencyKey,
        newProject: true,
        filename: project.filename,
        title: project.title,
        mediaType: 'application/zip',
      },
      project.bytes,
      signal,
    );
    if (result.status !== 'needs_target') {
      origins.set(key(actor, result.snapshot.id), {
        projectId: result.project.id,
        at: now(),
        provenance: structuredClone(project.provenance),
      });
      prune();
      if (
        result.receipt.state === 'received' ||
        result.receipt.state === 'processing'
      ) {
        try {
          void Promise.resolve(
            options.onImport?.(actor, structuredClone(result.receipt)),
          ).catch(() => undefined);
        } catch {
          /* committed intake remains authoritative */
        }
      }
    }
    return result;
  };
  return {
    importPrepared,
    async importRepository(
      actor: Actor,
      input: unknown,
      signal: AbortSignal,
      beforePublish?: () => Promise<void>,
    ) {
      return importPrepared(
        actor,
        await fetchProject(actor, input, signal),
        signal,
        beforePublish,
      );
    },
    getProvenance(actor: Actor, projectId: string, snapshotId: string) {
      prune();
      const value = origins.get(key(actor, snapshotId));
      return value?.projectId === projectId
        ? structuredClone(value.provenance)
        : undefined;
    },
  };
}
export type GitHubIntake = ReturnType<typeof createGitHubIntake>;
