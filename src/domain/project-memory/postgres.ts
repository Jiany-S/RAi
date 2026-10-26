import type { Pool, PoolClient } from 'pg';
import { requireActor, type RequestContext } from '../context.js';
import { projectSchema, profileSchema } from '../project-profile/contracts.js';
import {
  MemoryError,
  proposalSchema,
  reviewResultSchema,
  type FactProposal,
  type SelectedDocument,
  type StoredDecision,
} from './contracts.js';
import type { MemoryRepository, MemoryTransaction } from './repository.js';

/** #41/#43 supply this adapter. It must lock current authority in THIS transaction,
 * verify account/owner/selection/epoch and perform no provider network request.
 * Production installation is gated on coordinated migration and shared lock-order review. */
export interface LockedSourceAuthority {
  read(
    client: PoolClient,
    context: RequestContext,
    projectId: string,
    documentId: string,
  ): Promise<SelectedDocument | undefined>;
}
export function createPostgresMemoryRepository(
  pool: Pool,
  authority: LockedSourceAuthority,
): MemoryRepository {
  return {
    async transaction(context, projectId, body) {
      const actor = requireActor(context);
      if (context.signal.aborted) throw new MemoryError('CANCELLED');
      const client = await pool.connect().catch(() => {
        throw new MemoryError('STORAGE_UNAVAILABLE');
      });
      try {
        await client.query('BEGIN');
        const remaining = Math.max(
          1,
          Math.min(
            5000,
            (context.deadlineAt ?? Date.now() + 5000) - Date.now(),
          ),
        );
        await client.query(
          "select set_config('statement_timeout', $1, true), set_config('lock_timeout', $1, true)",
          [String(remaining)],
        );
        const found = await client.query<{
          profile: unknown;
          id: string;
          owner_id: string;
          version: number;
          created_at: Date;
          updated_at: Date;
        }>('SELECT * FROM projects WHERE owner_id=$1 AND id=$2 FOR UPDATE', [
          actor.subject,
          projectId,
        ]);
        const row = found.rows[0];
        if (!row) throw new MemoryError('NOT_FOUND');
        const project = projectSchema.parse({
          ...profileSchema.parse(row.profile),
          id: row.id,
          ownerId: row.owner_id,
          version: row.version,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        });
        function assertProposal(proposal: FactProposal) {
          proposalSchema.parse(proposal);
          if (
            proposal.ownerId !== actor.subject ||
            proposal.projectId !== projectId
          )
            throw new MemoryError('NOT_FOUND');
        }
        const tx: MemoryTransaction = {
          project,
          getDocument: (id) => authority.read(client, context, projectId, id),
          async list() {
            const result = await client.query<{ body: unknown }>(
              'SELECT body FROM memory_proposals WHERE owner_id=$1 AND project_id=$2 ORDER BY id LIMIT 501',
              [actor.subject, projectId],
            );
            if (result.rows.length > 500)
              throw new MemoryError('REVIEW_REQUIRED');
            return result.rows.map((row) => proposalSchema.parse(row.body));
          },
          async get(id) {
            const result = await client.query<{ body: unknown }>(
              'SELECT body FROM memory_proposals WHERE owner_id=$1 AND project_id=$2 AND id=$3',
              [actor.subject, projectId, id],
            );
            return result.rows[0]
              ? proposalSchema.parse(result.rows[0].body)
              : undefined;
          },
          async search(terms) {
            if (!terms.length) return [];
            const result = await client.query<{ body: unknown }>(
              "SELECT body FROM memory_proposals WHERE owner_id=$1 AND project_id=$2 AND body->>'state'='accepted' AND lower(body->>'text') LIKE ANY($3::text[]) ORDER BY id LIMIT 501",
              [actor.subject, projectId, terms.map((term) => `%${term}%`)],
            );
            if (result.rows.length > 500)
              throw new MemoryError('REVIEW_REQUIRED');
            return result.rows.map((row) => proposalSchema.parse(row.body));
          },
          async insert(proposal) {
            assertProposal(proposal);
            const result = await client.query<{ body: unknown }>(
              `INSERT INTO memory_proposals (id,owner_id,project_id,document_id,fingerprint,body)
              VALUES ($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT (owner_id,project_id,document_id,fingerprint)
              DO UPDATE SET fingerprint=EXCLUDED.fingerprint RETURNING body`,
              [
                proposal.id,
                actor.subject,
                projectId,
                proposal.documentId,
                proposal.fingerprint,
                JSON.stringify(proposal),
              ],
            );
            return proposalSchema.parse(result.rows[0]?.body);
          },
          async save(proposal) {
            assertProposal(proposal);
            const result = await client.query(
              'UPDATE memory_proposals SET body=$4::jsonb WHERE owner_id=$1 AND project_id=$2 AND id=$3 AND document_id=$5 AND fingerprint=$6',
              [
                actor.subject,
                projectId,
                proposal.id,
                JSON.stringify(proposal),
                proposal.documentId,
                proposal.fingerprint,
              ],
            );
            if (result.rowCount !== 1) throw new MemoryError('NOT_FOUND');
          },
          async decision(id) {
            const result = await client.query<{
              request_hash: string;
              result: unknown;
            }>(
              'SELECT request_hash,result FROM memory_decisions WHERE owner_id=$1 AND project_id=$2 AND id=$3',
              [actor.subject, projectId, id],
            );
            const stored = result.rows[0];
            return stored
              ? {
                  requestHash: stored.request_hash,
                  result: reviewResultSchema.parse(stored.result),
                }
              : undefined;
          },
          async recordDecision(id, proposalId, decision: StoredDecision) {
            await client.query(
              'INSERT INTO memory_decisions (id,owner_id,project_id,proposal_id,request_hash,result) VALUES ($1,$2,$3,$4,$5,$6::jsonb)',
              [
                id,
                actor.subject,
                projectId,
                proposalId,
                decision.requestHash,
                JSON.stringify(reviewResultSchema.parse(decision.result)),
              ],
            );
          },
          async updateProfile(profile) {
            const result = await client.query<{ version: number }>(
              'UPDATE projects SET profile=$4::jsonb, version=version+1, updated_at=now() WHERE owner_id=$1 AND id=$2 AND version=$3 RETURNING version',
              [
                actor.subject,
                projectId,
                project.version,
                JSON.stringify(profileSchema.parse(profile)),
              ],
            );
            if (!result.rows[0]) throw new MemoryError('VERSION_CONFLICT');
            return result.rows[0].version;
          },
        };
        const result = await body(tx);
        if (
          context.signal.aborted ||
          (context.deadlineAt !== undefined && Date.now() >= context.deadlineAt)
        )
          throw new MemoryError('CANCELLED');
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (error instanceof MemoryError) throw error;
        if (
          context.signal.aborted ||
          (context.deadlineAt !== undefined && Date.now() >= context.deadlineAt)
        )
          throw new MemoryError('CANCELLED');
        throw new MemoryError('STORAGE_UNAVAILABLE');
      } finally {
        client.release();
      }
    },
  };
}
