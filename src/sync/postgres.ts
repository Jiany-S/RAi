import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { actorSchema, type Actor } from '../domain/context.js';
import {
  SyncError,
  syncPayloadSchema,
  SYNC_DAILY_BYTES,
  SYNC_JOB_BYTES,
  type SyncPayload,
  type SyncState,
} from './contracts.js';

// Three deliveries, each allowing a bounded stale-cursor restart. Reservation is
// deliberately conservative; it is not a claim of measured network consumption.
export const SYNC_RESERVATION_BYTES = 6 * SYNC_JOB_BYTES;
const terminal = new Set([
  'succeeded',
  'partial',
  'failed',
  'cancelled',
  'paused',
]);
const preferenceInput = z.strictObject({
  selectionId: z.uuid(),
  enabled: z.boolean(),
  intervalSeconds: z.number().int().min(300).max(86400).default(900),
});
type Authority = {
  project_id: string;
  connection_id: string;
  epoch: number;
  revision: number;
  enabled: boolean;
  provider: string;
};
export function createSyncRepository(pool: Pool) {
  async function transaction<T>(
    run: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect().catch(() => {
      throw new SyncError('STORAGE_UNAVAILABLE');
    });
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout='3000ms'");
      await client.query("SET LOCAL lock_timeout='2000ms'");
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error instanceof SyncError
        ? error
        : new SyncError('STORAGE_UNAVAILABLE');
    } finally {
      client.release();
    }
  }
  async function authority(
    client: PoolClient,
    owner: string,
    selection: string,
    requireActive: boolean,
  ): Promise<Authority> {
    const found = await client.query<Authority>(
      'SELECT s.*,d.connection_id,d.provider FROM document_selections s JOIN selected_documents d ON d.owner_id=s.owner_id AND d.id=s.document_id WHERE s.owner_id=$1 AND s.id=$2',
      [owner, selection],
    );
    const initial = found.rows[0];
    if (!initial) throw new SyncError('NOT_FOUND');
    const project = await client.query(
      'SELECT id FROM projects WHERE owner_id=$1 AND id=$2 FOR UPDATE',
      [owner, initial.project_id],
    );
    const user = await client.query(
      'SELECT status FROM users WHERE id=$1 FOR UPDATE',
      [owner],
    );
    const connection = await client.query(
      'SELECT provider,status,epoch,scopes FROM research_connections WHERE owner_id=$1 AND id=$2 FOR UPDATE',
      [owner, initial.connection_id],
    );
    const selected = await client.query<Authority>(
      'SELECT s.*,d.connection_id,d.provider FROM document_selections s JOIN selected_documents d ON d.owner_id=s.owner_id AND d.id=s.document_id WHERE s.owner_id=$1 AND s.id=$2 FOR UPDATE OF s',
      [owner, selection],
    );
    const current = selected.rows[0];
    if (!project.rows[0] || user.rows[0]?.status !== 'active' || !current)
      throw new SyncError('NOT_FOUND');
    if (
      requireActive &&
      (!current.enabled ||
        current.provider !== 'google_drive' ||
        connection.rows[0]?.status !== 'active' ||
        connection.rows[0]?.epoch !== current.epoch ||
        connection.rows[0]?.provider !== 'google_drive' ||
        connection.rows[0]?.scopes?.length !== 1 ||
        connection.rows[0]?.scopes?.[0] !==
          'https://www.googleapis.com/auth/drive.file')
    )
      throw new SyncError('AUTHORITY_CHANGED');
    return current;
  }
  const payload = (row: Record<string, unknown>): SyncPayload =>
    syncPayloadSchema.parse({
      attemptId: row.id,
      ownerId: row.owner_id,
      selectionId: row.selection_id,
      connectionId: row.connection_id,
      epoch: row.epoch,
      preferenceRevision: row.preference_revision,
    });
  const repository = {
    async preference(actor: Actor, raw: unknown) {
      const owner = actorSchema.parse(actor).subject,
        input = preferenceInput.parse(raw);
      return transaction(async (client) => {
        const current = await authority(
          client,
          owner,
          input.selectionId,
          input.enabled,
        );
        if (current.provider !== 'google_drive')
          throw new SyncError('AUTHORITY_CHANGED');
        // Every explicit preference change fences dispatched and in-flight work.
        await client.query(
          'UPDATE document_selections SET revision=revision+1 WHERE owner_id=$1 AND id=$2',
          [owner, input.selectionId],
        );
        await client.query(
          "UPDATE sync_attempts SET state='cancelled',lease_id=NULL,lease_until=NULL,finished_at=clock_timestamp(),error_code='AUTHORITY_CHANGED' WHERE owner_id=$1 AND selection_id=$2 AND state IN ('queued','running','retry')",
          [owner, input.selectionId],
        );
        await client.query(
          `INSERT INTO sync_preferences(owner_id,selection_id,connection_id,epoch,enabled,interval_seconds,state)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(owner_id,selection_id) DO UPDATE SET connection_id=EXCLUDED.connection_id,epoch=EXCLUDED.epoch,enabled=EXCLUDED.enabled,interval_seconds=EXCLUDED.interval_seconds,revision=sync_preferences.revision+1,next_run_at=clock_timestamp(),state=EXCLUDED.state,error_code=NULL`,
          [
            owner,
            input.selectionId,
            current.connection_id,
            current.epoch,
            input.enabled,
            input.intervalSeconds,
            input.enabled ? 'queued' : 'paused',
          ],
        );
      });
    },
    async list(actor: Actor) {
      return (
        await pool.query(
          'SELECT selection_id,connection_id,enabled,state,last_success_at,error_code,next_run_at FROM sync_preferences WHERE owner_id=$1 ORDER BY selection_id LIMIT 101',
          [actorSchema.parse(actor).subject],
        )
      ).rows;
    },
    async dispatch(limit = 10) {
      const due = await pool.query<{
        owner_id: string;
        selection_id: string;
        revision: number;
      }>(
        'SELECT owner_id,selection_id,revision FROM sync_preferences WHERE enabled AND next_run_at<=clock_timestamp() ORDER BY next_run_at LIMIT $1',
        [Math.min(10, Math.max(1, limit))],
      );
      let queued = 0;
      for (const row of due.rows) {
        try {
          queued += await transaction(async (client) => {
            const current = await authority(
              client,
              row.owner_id,
              row.selection_id,
              true,
            );
            // Re-check due-ness on the locked row with the database clock, the
            // same clock that selected it; an app clock behind it skips due work.
            const pref = (
              await client.query(
                'SELECT *,next_run_at<=clock_timestamp() AS due FROM sync_preferences WHERE owner_id=$1 AND selection_id=$2 FOR UPDATE',
                [row.owner_id, row.selection_id],
              )
            ).rows[0];
            if (!pref?.enabled || !pref.due) return 0;
            if (
              pref.epoch !== current.epoch ||
              pref.connection_id !== current.connection_id
            )
              throw new SyncError('AUTHORITY_CHANGED');
            const active = await client.query(
              "SELECT id FROM sync_attempts WHERE owner_id=$1 AND selection_id=$2 AND state IN ('queued','running','retry') LIMIT 1",
              [row.owner_id, row.selection_id],
            );
            if (active.rows[0]) return 0;
            await client.query(
              "INSERT INTO sync_daily_budgets(owner_id,day) VALUES($1,(clock_timestamp() AT TIME ZONE 'UTC')::date) ON CONFLICT DO NOTHING",
              [row.owner_id],
            );
            const budget = await client.query(
              "UPDATE sync_daily_budgets SET jobs=jobs+1,reserved_bytes=reserved_bytes+$2 WHERE owner_id=$1 AND day=(clock_timestamp() AT TIME ZONE 'UTC')::date AND jobs<24 AND reserved_bytes+$2<=$3 RETURNING jobs",
              [row.owner_id, SYNC_RESERVATION_BYTES, SYNC_DAILY_BYTES],
            );
            if (!budget.rows[0]) {
              await client.query(
                "UPDATE sync_preferences SET state='paused',error_code='QUOTA_EXCEEDED',next_run_at=(date_trunc('day',clock_timestamp() AT TIME ZONE 'UTC')+interval '1 day') AT TIME ZONE 'UTC' WHERE owner_id=$1 AND selection_id=$2",
                [row.owner_id, row.selection_id],
              );
              return 0;
            }
            await client.query(
              'INSERT INTO sync_attempts(id,owner_id,selection_id,connection_id,epoch,preference_revision,selection_revision) VALUES($1,$2,$3,$4,$5,$6,$7)',
              [
                randomUUID(),
                row.owner_id,
                row.selection_id,
                current.connection_id,
                current.epoch,
                pref.revision,
                current.revision,
              ],
            );
            await client.query(
              "UPDATE sync_preferences SET state='queued',error_code=NULL,next_run_at=clock_timestamp()+interval_seconds*interval '1 second' WHERE owner_id=$1 AND selection_id=$2",
              [row.owner_id, row.selection_id],
            );
            return 1;
          });
        } catch (error) {
          if (
            !(error instanceof SyncError) ||
            !['AUTHORITY_CHANGED', 'NOT_FOUND'].includes(error.code)
          )
            throw error;
          await pool.query(
            "UPDATE sync_preferences SET enabled=false,revision=revision+1,state='cancelled',error_code='AUTHORITY_CHANGED' WHERE owner_id=$1 AND selection_id=$2 AND revision=$3",
            [row.owner_id, row.selection_id, row.revision],
          );
        }
      }
      return queued;
    },
    async outbox() {
      return (
        await pool.query(
          "SELECT * FROM sync_attempts WHERE sent_at IS NULL AND state='queued' ORDER BY created_at LIMIT 20",
        )
      ).rows.map(payload);
    },
    async sent(input: SyncPayload) {
      const p = syncPayloadSchema.parse(input);
      await pool.query(
        'UPDATE sync_attempts SET sent_at=clock_timestamp() WHERE owner_id=$1 AND id=$2 AND sent_at IS NULL',
        [p.ownerId, p.attemptId],
      );
    },
    async cancel(input: SyncPayload) {
      const p = syncPayloadSchema.parse(input);
      await transaction(async (client) => {
        await authority(client, p.ownerId, p.selectionId, false);
        const row = (
          await client.query(
            'SELECT * FROM sync_attempts WHERE owner_id=$1 AND id=$2 FOR UPDATE',
            [p.ownerId, p.attemptId],
          )
        ).rows[0];
        if (
          !row ||
          JSON.stringify(payload(row)) !== JSON.stringify(p) ||
          terminal.has(row.state)
        )
          return;
        await client.query(
          "UPDATE sync_attempts SET state='cancelled',lease_id=NULL,lease_until=NULL,finished_at=clock_timestamp(),error_code='AUTHORITY_CHANGED' WHERE owner_id=$1 AND id=$2",
          [p.ownerId, p.attemptId],
        );
        await client.query(
          "UPDATE sync_preferences SET enabled=false,revision=revision+1,state='cancelled',error_code='AUTHORITY_CHANGED' WHERE owner_id=$1 AND selection_id=$2 AND revision=$3",
          [p.ownerId, p.selectionId, p.preferenceRevision],
        );
      });
    },
    async claim(input: SyncPayload) {
      const p = syncPayloadSchema.parse(input);
      return transaction(async (client) => {
        const current = await authority(client, p.ownerId, p.selectionId, true);
        const pref = (
          await client.query(
            'SELECT * FROM sync_preferences WHERE owner_id=$1 AND selection_id=$2 FOR UPDATE',
            [p.ownerId, p.selectionId],
          )
        ).rows[0];
        if (
          !pref?.enabled ||
          pref.revision !== p.preferenceRevision ||
          pref.connection_id !== p.connectionId ||
          pref.epoch !== p.epoch ||
          current.epoch !== p.epoch ||
          current.connection_id !== p.connectionId
        )
          throw new SyncError('AUTHORITY_CHANGED');
        // The owner lock serializes lease recovery and cross-selection claims.
        await client.query(
          "UPDATE sync_attempts SET state=CASE WHEN deliveries>=3 THEN 'failed' ELSE 'retry' END,lease_id=NULL,lease_until=NULL,error_code='LEASE_EXPIRED' WHERE owner_id=$1 AND state='running' AND lease_until<=clock_timestamp()",
          [p.ownerId],
        );
        const attempt = (
          await client.query(
            'SELECT * FROM sync_attempts WHERE owner_id=$1 AND id=$2 FOR UPDATE',
            [p.ownerId, p.attemptId],
          )
        ).rows[0];
        if (!attempt || JSON.stringify(payload(attempt)) !== JSON.stringify(p))
          throw new SyncError('NOT_FOUND');
        if (terminal.has(attempt.state)) return undefined;
        if (attempt.selection_revision !== current.revision)
          throw new SyncError('AUTHORITY_CHANGED');
        const running = await client.query(
          "SELECT id FROM sync_attempts WHERE owner_id=$1 AND state='running' LIMIT 1",
          [p.ownerId],
        );
        if (running.rows[0]) throw new SyncError('CONCURRENCY_LIMIT');
        if (attempt.deliveries >= 3) throw new SyncError('QUOTA_EXCEEDED');
        const leaseId = randomUUID();
        await client.query(
          "UPDATE sync_attempts SET state='running',deliveries=deliveries+1,lease_id=$3,lease_until=clock_timestamp()+interval '45 seconds',error_code=NULL WHERE owner_id=$1 AND id=$2",
          [p.ownerId, p.attemptId, leaseId],
        );
        await client.query(
          "UPDATE sync_preferences SET state='running',error_code=NULL WHERE owner_id=$1 AND selection_id=$2",
          [p.ownerId, p.selectionId],
        );
        return { leaseId, selectionRevision: current.revision };
      });
    },
    async finish(
      input: SyncPayload,
      leaseId: string,
      state: SyncState,
      code: string | null = null,
    ) {
      const p = syncPayloadSchema.parse(input);
      if (
        !['succeeded', 'partial', 'retry', 'failed', 'cancelled'].includes(
          state,
        ) ||
        (code !== null && !/^[A-Z_]{1,64}$/.test(code))
      )
        throw new SyncError('STORAGE_UNAVAILABLE');
      return transaction(async (client) => {
        await authority(client, p.ownerId, p.selectionId, false);
        const pref = (
          await client.query(
            'SELECT revision,enabled FROM sync_preferences WHERE owner_id=$1 AND selection_id=$2 FOR UPDATE',
            [p.ownerId, p.selectionId],
          )
        ).rows[0];
        const result = await client.query(
          "UPDATE sync_attempts SET state=CASE WHEN $4='retry' AND deliveries>=3 THEN 'failed' ELSE $4 END,lease_id=NULL,lease_until=NULL,error_code=$5,finished_at=CASE WHEN $4='retry' AND deliveries<3 THEN NULL ELSE clock_timestamp() END WHERE owner_id=$1 AND id=$2 AND state='running' AND lease_id=$3 AND lease_until>clock_timestamp() RETURNING state",
          [p.ownerId, p.attemptId, leaseId, state, code],
        );
        if (!result.rows[0]) return false;
        if (pref?.enabled && pref.revision === p.preferenceRevision)
          await client.query(
            "UPDATE sync_preferences SET state=$3,error_code=$4,last_success_at=CASE WHEN $3='succeeded' THEN clock_timestamp() ELSE last_success_at END WHERE owner_id=$1 AND selection_id=$2",
            [p.ownerId, p.selectionId, result.rows[0].state, code],
          );
        return true;
      });
    },
    async unsettled() {
      return (
        await pool.query(
          "SELECT * FROM sync_attempts WHERE sent_at IS NOT NULL AND state IN ('queued','running','retry') ORDER BY created_at LIMIT 100",
        )
      ).rows.map(payload);
    },
    async queueFailed(input: SyncPayload) {
      const p = syncPayloadSchema.parse(input);
      await transaction(async (client) => {
        await authority(client, p.ownerId, p.selectionId, false);
        const changed = await client.query(
          "UPDATE sync_attempts SET state='failed',lease_id=NULL,lease_until=NULL,finished_at=clock_timestamp(),error_code='RETRIES_EXHAUSTED' WHERE owner_id=$1 AND id=$2 AND state IN ('queued','retry','running') AND (lease_until IS NULL OR lease_until<=clock_timestamp()) RETURNING id",
          [p.ownerId, p.attemptId],
        );
        if (changed.rows[0])
          await client.query(
            "UPDATE sync_preferences SET state='failed',error_code='RETRIES_EXHAUSTED' WHERE owner_id=$1 AND selection_id=$2 AND revision=$3 AND enabled",
            [p.ownerId, p.selectionId, p.preferenceRevision],
          );
      });
    },
  };
  return repository;
}
export type SyncRepository = ReturnType<typeof createSyncRepository>;
