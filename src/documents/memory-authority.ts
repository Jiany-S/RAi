import type { LockedSourceAuthority } from '../domain/project-memory/postgres.js';
import {
  MemoryError,
  selectedDocumentSchema,
} from '../domain/project-memory/contracts.js';
import { DocumentError } from './contracts.js';
import type { PostgresDocumentRepository } from './postgres.js';

/** Shares the review transaction and its project-first locks; no provider I/O. */
export function documentMemoryAuthority(
  documents: PostgresDocumentRepository,
): LockedSourceAuthority {
  return {
    async read(client, context, projectId, documentId) {
      const result = await client.query<{ id: string }>(
        'SELECT id FROM document_selections WHERE owner_id=$1 AND project_id=$2 AND document_id=$3',
        [context.actor.subject, projectId, documentId],
      );
      if (!result.rows[0]) return undefined;
      try {
        const doc = await documents.lockCurrentInTransaction(
          client,
          context.actor,
          { projectId, documentId, selectionId: result.rows[0].id },
          context.signal,
        );
        return selectedDocumentSchema.parse({
          id: doc.id,
          ownerId: doc.ownerId,
          projectId: doc.projectId,
          connectionId: doc.connectionId,
          selectionId: doc.selectionId,
          revision: doc.revision,
          epoch: doc.epoch,
          contentHash: doc.contentHash,
          observedAt: doc.observedAt,
          ...(doc.modifiedAt ? { modifiedAt: doc.modifiedAt } : {}),
          mediaType: doc.mediaType,
          content: doc.content,
          selected: doc.selected,
          available: doc.available,
        });
      } catch (error) {
        if (
          error instanceof DocumentError &&
          ['NOT_FOUND', 'SOURCE_UNAVAILABLE', 'AUTHORITY_CHANGED'].includes(
            error.code,
          )
        )
          return undefined;
        throw new MemoryError(
          error instanceof DocumentError && error.code === 'CANCELLED'
            ? 'CANCELLED'
            : 'STORAGE_UNAVAILABLE',
        );
      }
    },
  };
}
