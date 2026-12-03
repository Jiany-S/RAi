import type { Pool, PoolClient } from 'pg';
import { chatStateSchema, parseChatState } from './state.js';
import type { ChatReviewState, ChatReviewStore } from './state.js';
import { ChatReviewError } from './workflow-contracts.js';

/** Durable owner/current-source fenced state. No raw PDF/ZIP bytes are duplicated here. */
export function createPostgresChatReviewStore(pool: Pool): ChatReviewStore {
  async function write(
    state: ChatReviewState,
    expected: number | null,
    signal: AbortSignal,
  ) {
    const s = chatStateSchema.parse(state),
      artifact = JSON.stringify(s);
    if (Buffer.byteLength(artifact) > 3_800_000)
      throw new ChatReviewError('REVIEW_LIMIT');
    let client: PoolClient | undefined;
    try {
      if (signal.aborted) throw new ChatReviewError('CANCELLED');
      client = await pool.connect();
      await client.query('begin');
      await client.query(
        "set local statement_timeout='1500ms'; set local lock_timeout='750ms'",
      );
      const query = async <T extends Record<string, unknown>>(
        sql: string,
        args: unknown[],
      ) => {
        if (signal.aborted) throw new ChatReviewError('CANCELLED');
        return client!.query<T>(sql, args);
      };
      const owner = await query<{ status: string }>(
        'select status from users where id=$1 for update',
        [s.ownerId],
      );
      if (owner.rows[0]?.status !== 'active')
        throw new ChatReviewError('REVIEW_STALE');
      const project = await query<{
        active_snapshot_id: string;
        source_generation: number;
      }>(
        'select active_snapshot_id,source_generation from citation_projects where owner_id=$1 and id=$2 and deleted_at is null for update',
        [s.ownerId, s.projectId],
      );
      const p = project.rows[0];
      if (
        !p ||
        p.active_snapshot_id !== s.snapshotId ||
        p.source_generation !== s.sourceGeneration
      )
        throw new ChatReviewError('REVIEW_STALE');
      const source = await query<{ raw_hash: string; derived_hash: string }>(
        "select a.raw_hash,s.derived_hash from citation_document_snapshots s join citation_assets a on a.id=s.asset_id and a.owner_id=s.owner_id and a.project_id=s.project_id where s.owner_id=$1 and s.project_id=$2 and s.id=$3 and s.state in ('ready','partial') and a.data is not null",
        [s.ownerId, s.projectId, s.snapshotId],
      );
      if (
        source.rows[0]?.raw_hash !== s.rawHash ||
        source.rows[0]?.derived_hash !== s.derivedHash
      )
        throw new ChatReviewError('REVIEW_STALE');
      const existing = await query<{ version: number }>(
        'select version from citation_chat_reviews where owner_id=$1 and handle=$2 for update',
        [s.ownerId, s.handle],
      );
      if (
        expected === null
          ? existing.rows.length > 0
          : existing.rows[0]?.version !== expected || s.version !== expected + 1
      )
        throw new ChatReviewError('REVIEW_VERSION_CONFLICT');
      const quota = await query<{ bytes: string; project_count: string }>(
        'select coalesce(sum(octet_length(artifact::text)),0)::text as bytes,count(*) filter(where project_id=$3)::text as project_count from citation_chat_reviews where owner_id=$1 and handle<>$2',
        [s.ownerId, s.handle, s.projectId],
      );
      if (
        Number(quota.rows[0]?.bytes ?? 0) + Buffer.byteLength(artifact) >
          64 * 1024 * 1024 ||
        Number(quota.rows[0]?.project_count ?? 0) >= 20
      )
        throw new ChatReviewError('REVIEW_LIMIT');
      if (expected === null)
        await query(
          'insert into citation_chat_reviews(handle,owner_id,project_id,snapshot_id,source_generation,raw_hash,derived_hash,version,artifact,saved_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)',
          [
            s.handle,
            s.ownerId,
            s.projectId,
            s.snapshotId,
            s.sourceGeneration,
            s.rawHash,
            s.derivedHash,
            s.version,
            artifact,
            s.savedAt,
          ],
        );
      else {
        const update = await query(
          'update citation_chat_reviews set version=$3,artifact=$4::jsonb,saved_at=$5 where owner_id=$1 and handle=$2 and version=$6',
          [s.ownerId, s.handle, s.version, artifact, s.savedAt, expected],
        );
        if (update.rowCount !== 1)
          throw new ChatReviewError('REVIEW_VERSION_CONFLICT');
      }
      if (signal.aborted) throw new ChatReviewError('CANCELLED');
      await client.query('commit');
    } catch (error) {
      if (client) await client.query('rollback').catch(() => undefined);
      if (error instanceof ChatReviewError) throw error;
      throw new ChatReviewError('REVIEW_STORAGE_UNAVAILABLE');
    } finally {
      client?.release();
    }
  }
  return {
    create: (s, signal) => write(s, null, signal),
    save: (s, version, signal) => write(s, version, signal),
    async load(owner, handle, signal) {
      if (signal.aborted) throw new ChatReviewError('CANCELLED');
      try {
        const row = await pool.query<{ artifact: unknown }>(
          "select r.artifact from citation_chat_reviews r join users u on u.id=r.owner_id and u.status='active' join citation_projects p on p.id=r.project_id and p.owner_id=r.owner_id and p.deleted_at is null where r.owner_id=$1 and r.handle=$2",
          [owner, handle],
        );
        if (signal.aborted) throw new ChatReviewError('CANCELLED');
        return row.rows[0] ? parseChatState(row.rows[0].artifact) : undefined;
      } catch (error) {
        if (error instanceof ChatReviewError) throw error;
        throw new ChatReviewError('REVIEW_STORAGE_UNAVAILABLE');
      }
    },
  };
}
