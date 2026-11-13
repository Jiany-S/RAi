import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { z } from 'zod';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import {
  DocumentError,
  parseDocument,
  selectDocumentSchema,
  selectionSchema,
  sourceVersionSchema,
  listDocumentsSchema,
} from './contracts.js';
import type {
  DocumentRepository,
  DocumentSelection,
  SelectDocument,
  SourceVersion,
  StoredDocument,
} from './contracts.js';
import type { ExtractedDocument } from './extract.js';
import { extractedDocumentSchema } from './extract.js';
type SelectionRow = QueryResultRow & {
  id: string;
  owner_id: string;
  project_id: string;
  document_id: string;
  connection_id: string | null;
  provider: string;
  provider_item_id: string;
  epoch: number;
  revision: number;
  enabled: boolean;
};
const selectionFrom = (row: SelectionRow) =>
  parseDocument(selectionSchema, {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    documentId: row.document_id,
    connectionId: row.connection_id,
    provider: row.provider,
    providerItemId: row.provider_item_id,
    epoch: row.epoch,
    revision: row.revision,
    enabled: row.enabled,
  });
const notFound = (): never => {
  throw new DocumentError('NOT_FOUND');
};
const cancelled = (signal: AbortSignal) => {
  if (signal.aborted) throw new DocumentError('CANCELLED');
};

/** Only provider-generated bounded cursors may enter this repository; never arbitrary job metadata. */
function checkpointValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value)
  )
    return value;
  if (
    typeof value === 'string' &&
    value.length <= 1024 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  ) {
    try {
      const data: unknown = JSON.parse(
        Buffer.from(value, 'base64url').toString('utf8'),
      );
      const cursor = z.strictObject({
        v: z.literal(1),
        binding: z.string().regex(/^[a-f0-9]{64}$/),
        revision: z.string().regex(/^\d{1,30}$/),
      });
      if (cursor.safeParse(data).success) return value;
    } catch {
      /* no raw cursor in errors */
    }
  }
  const cursor = z.strictObject({
    revision: z
      .string()
      .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64}|sha256:[a-f0-9]{64})$/),
  });
  const parsed = cursor.safeParse(value);
  if (parsed.success && Buffer.byteLength(JSON.stringify(parsed.data)) <= 16384)
    return parsed.data;
  throw new DocumentError('INVALID_INPUT');
}

export type PostgresDocumentRepository = DocumentRepository & {
  lockCurrentInTransaction(
    client: PoolClient,
    actor: Actor,
    input: { projectId: string; selectionId: string; documentId: string },
    signal: AbortSignal,
  ): Promise<StoredDocument>;
};

export function createPostgresDocumentRepository(
  pool: Pool,
): PostgresDocumentRepository {
  async function transaction<T>(
    signal: AbortSignal,
    run: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    cancelled(signal);
    let client: PoolClient | undefined;
    let committed = false;
    try {
      const acquisition = pool.connect();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abort: (() => void) | undefined;
      try {
        client = await Promise.race([
          acquisition,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new DocumentError('STORAGE_UNAVAILABLE')),
              2000,
            );
            abort = () => reject(new DocumentError('CANCELLED'));
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
          }),
        ]);
      } catch (error) {
        void acquisition.then(
          (late) => late.release(),
          () => {},
        );
        throw error;
      } finally {
        if (timer) clearTimeout(timer);
        if (abort) signal.removeEventListener('abort', abort);
      }
      cancelled(signal);
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout = '2000ms'");
      await client.query("SET LOCAL lock_timeout = '1500ms'");
      const result = await run(client);
      cancelled(signal);
      await client.query('COMMIT');
      committed = true;
      return result;
    } catch (error) {
      if (client && !committed) await client.query('ROLLBACK').catch(() => {});
      cancelled(signal);
      throw error instanceof DocumentError
        ? error
        : new DocumentError('STORAGE_UNAVAILABLE');
    } finally {
      client?.release();
    }
  }
  async function user(client: PoolClient, actor: Actor) {
    const owner = parseDocument(actorSchema, actor).subject;
    const row = await client.query(
      'SELECT status FROM users WHERE id=$1 FOR UPDATE',
      [owner],
    );
    if (!row.rows[0] || row.rows[0].status !== 'active')
      throw new DocumentError('SOURCE_UNAVAILABLE');
    return owner;
  }
  async function connection(
    client: PoolClient,
    owner: string,
    id: string | null,
    provider: string,
    epoch: number,
    allowExpiredToken = false,
  ) {
    if (provider === 'manual_zip') {
      if (id !== null || epoch !== 0)
        throw new DocumentError('AUTHORITY_CHANGED');
      return;
    }
    // Expiry is decided by the database clock inside the locking transaction,
    // so application/database clock skew cannot accept an expired grant.
    const result = await client.query(
      'SELECT provider,status,epoch,expires_at,scopes,expires_at<=clock_timestamp() AS expired FROM research_connections WHERE owner_id=$1 AND id=$2 FOR UPDATE',
      [owner, id],
    );
    const row = result.rows[0];
    if (!row) return notFound();
    if (
      row.provider !== provider ||
      row.status !== 'active' ||
      row.epoch !== epoch ||
      (provider === 'google_drive' &&
        (row.scopes?.length !== 1 ||
          row.scopes[0] !== 'https://www.googleapis.com/auth/drive.file')) ||
      (!allowExpiredToken && row.expired === true)
    )
      throw new DocumentError('AUTHORITY_CHANGED');
  }
  async function owned(
    client: PoolClient,
    actor: Actor,
    selectionId: string,
    expected?: DocumentSelection,
    requireActive = true,
    allowExpiredToken = false,
  ): Promise<DocumentSelection> {
    const owner = parseDocument(actorSchema, actor).subject;
    parseDocument(z.uuid(), selectionId);
    // This lookup discovers lock IDs only. No private content escapes before locked authority checks.
    const found = await client.query<SelectionRow>(
      'SELECT s.*,d.connection_id,d.provider,d.provider_item_id FROM document_selections s JOIN selected_documents d ON d.owner_id=s.owner_id AND d.id=s.document_id WHERE s.owner_id=$1 AND s.id=$2',
      [owner, selectionId],
    );
    if (!found.rows[0]) return notFound();
    const initial = selectionFrom(found.rows[0]);
    // Global order aligns with PR #52 memory review: project -> user -> connection
    // -> selection -> document. The discovery query above returns no source content.
    const project = await client.query(
      'SELECT id FROM projects WHERE owner_id=$1 AND id=$2 FOR UPDATE',
      [owner, initial.projectId],
    );
    if (!project.rows[0]) return notFound();
    await user(client, actor);
    if (requireActive)
      await connection(
        client,
        owner,
        initial.connectionId,
        initial.provider,
        initial.epoch,
        allowExpiredToken,
      );
    const locked = await client.query<SelectionRow>(
      'SELECT s.*,d.connection_id,d.provider,d.provider_item_id FROM document_selections s JOIN selected_documents d ON d.owner_id=s.owner_id AND d.id=s.document_id WHERE s.owner_id=$1 AND s.id=$2 FOR UPDATE OF s',
      [owner, selectionId],
    );
    if (!locked.rows[0]) return notFound();
    const current = selectionFrom(locked.rows[0]);
    if (
      (requireActive && !current.enabled) ||
      current.revision !== initial.revision ||
      current.epoch !== initial.epoch ||
      (expected && JSON.stringify(current) !== JSON.stringify(expected))
    )
      throw new DocumentError('AUTHORITY_CHANGED');
    await client.query(
      'SELECT id FROM selected_documents WHERE owner_id=$1 AND id=$2 FOR UPDATE',
      [owner, current.documentId],
    );
    return current;
  }
  async function stored(
    client: PoolClient,
    selection: DocumentSelection,
  ): Promise<StoredDocument | undefined> {
    const result = await client.query(
      'SELECT d.available,d.current_epoch,v.* FROM selected_documents d JOIN selected_document_versions v ON v.owner_id=d.owner_id AND v.document_id=d.id AND v.remote_revision=d.current_revision WHERE d.owner_id=$1 AND d.id=$2',
      [selection.ownerId, selection.documentId],
    );
    const row = result.rows[0];
    if (!row || !row.available || row.current_epoch !== selection.epoch)
      return undefined;
    const extracted = parseDocument(extractedDocumentSchema, row.extracted);
    if (
      row.content_hash !== extracted.contentHash ||
      row.raw_content_hash !== extracted.rawContentHash
    )
      throw new DocumentError('STORAGE_UNAVAILABLE');
    const source = parseDocument(sourceVersionSchema, {
      revision: row.remote_revision,
      observedAt: new Date(row.observed_at).toISOString(),
      ...(row.modified_at
        ? { modifiedAt: new Date(row.modified_at).toISOString() }
        : {}),
      mode: row.mode,
      providerMediaType: row.provider_media_type,
      ...(row.provider_path ? { providerPath: row.provider_path } : {}),
    });
    return {
      id: selection.documentId,
      ownerId: selection.ownerId,
      projectId: selection.projectId,
      connectionId: selection.connectionId,
      selectionId: selection.id,
      provider: selection.provider,
      providerItemId: selection.providerItemId,
      epoch: selection.epoch,
      revision: source.revision,
      contentHash: extracted.contentHash,
      rawContentHash: extracted.rawContentHash,
      observedAt: source.observedAt,
      ...(source.modifiedAt ? { modifiedAt: source.modifiedAt } : {}),
      mediaType: extracted.mediaType,
      sourceMediaType: extracted.sourceMediaType,
      providerMediaType: source.providerMediaType ?? extracted.sourceMediaType,
      ...(source.providerPath ? { providerPath: source.providerPath } : {}),
      content: extracted.text,
      extractorVersion: extracted.extractorVersion,
      locators: extracted.locators,
      status: extracted.status,
      warnings: extracted.warnings,
      mode: source.mode,
      selected: true,
      available: true,
    };
  }
  return {
    /**
     * PR #52 bridge: caller owns the active transaction, statement/lock deadlines,
     * rollback and commit. This method never acquires a client or ends a transaction.
     * Project-first locks stay held for the caller's subsequent review writes.
     * manual_zip has nullable connectionId; #52 must review its DTO before installing
     * this bridge. Exporting it does not install a production memory integration.
     */
    async lockCurrentInTransaction(client, actor, input, signal) {
      cancelled(signal);
      const owner = parseDocument(actorSchema, actor).subject;
      const ids = parseDocument(
        z.strictObject({
          projectId: z.uuid(),
          selectionId: z.uuid(),
          documentId: z.uuid(),
        }),
        input,
      );
      try {
        // Fail closed if a caller forgot BEGIN: row locks in autocommit would not
        // survive to its review write. Explicit transactions retain one xid.
        const first = await client.query(
          'SELECT pg_current_xact_id()::text AS transaction_id',
        );
        const second = await client.query(
          'SELECT pg_current_xact_id()::text AS transaction_id',
        );
        if (first.rows[0]?.transaction_id !== second.rows[0]?.transaction_id)
          throw new DocumentError('STORAGE_UNAVAILABLE');
        const discovered = await client.query(
          'SELECT project_id,document_id FROM document_selections WHERE owner_id=$1 AND id=$2',
          [owner, ids.selectionId],
        );
        if (
          discovered.rows[0]?.project_id !== ids.projectId ||
          discovered.rows[0]?.document_id !== ids.documentId
        )
          return notFound();
        const selected = await owned(client, actor, ids.selectionId);
        if (
          selected.projectId !== ids.projectId ||
          selected.documentId !== ids.documentId
        )
          return notFound();
        const current = await stored(client, selected);
        cancelled(signal);
        if (!current) throw new DocumentError('SOURCE_UNAVAILABLE');
        return current;
      } catch (error) {
        cancelled(signal);
        throw error instanceof DocumentError
          ? error
          : new DocumentError('STORAGE_UNAVAILABLE');
      }
    },
    async list(actor, input, signal) {
      const data = parseDocument(listDocumentsSchema, input);
      return transaction(signal, async (client) => {
        const owner = parseDocument(actorSchema, actor).subject;
        const project = await client.query(
          'SELECT id FROM projects WHERE owner_id=$1 AND id=$2 FOR UPDATE',
          [owner, data.projectId],
        );
        if (!project.rows[0]) return notFound();
        await user(client, actor);
        const result = await client.query<SelectionRow>(
          'SELECT s.*,d.connection_id,d.provider,d.provider_item_id FROM document_selections s JOIN selected_documents d ON d.owner_id=s.owner_id AND d.id=s.document_id WHERE s.owner_id=$1 AND s.project_id=$2 AND ($3::uuid IS NULL OR s.id>$3::uuid) ORDER BY s.id LIMIT $4',
          [owner, data.projectId, data.after ?? null, data.limit + 1],
        );
        const selections = result.rows.slice(0, data.limit).map(selectionFrom);
        return {
          selections,
          ...(result.rows.length > data.limit
            ? { nextCursor: selections.at(-1)!.id }
            : {}),
        };
      });
    },
    async select(actor, input, signal) {
      const data: SelectDocument = parseDocument(selectDocumentSchema, input);
      return transaction(signal, async (client) => {
        const owner = parseDocument(actorSchema, actor).subject;
        const project = await client.query(
          'SELECT version FROM projects WHERE owner_id=$1 AND id=$2 FOR UPDATE',
          [owner, data.projectId],
        );
        if (!project.rows[0]) return notFound();
        await user(client, actor);
        await connection(
          client,
          owner,
          data.connectionId,
          data.provider,
          data.epoch,
        );
        if (project.rows[0].version !== data.expectedProjectVersion)
          throw new DocumentError('VERSION_CONFLICT');
        const existing = await client.query(
          'SELECT id FROM selected_documents WHERE owner_id=$1 AND provider=$2 AND connection_id IS NOT DISTINCT FROM $3::uuid AND provider_item_id=$4',
          [owner, data.provider, data.connectionId, data.providerItemId],
        );
        let documentId: string;
        if (existing.rows[0]) {
          documentId = existing.rows[0].id as string;
          await client.query(
            'SELECT id FROM document_selections WHERE owner_id=$1 AND project_id=$2 AND document_id=$3 FOR UPDATE',
            [owner, data.projectId, documentId],
          );
          await client.query(
            'SELECT id FROM selected_documents WHERE owner_id=$1 AND id=$2 FOR UPDATE',
            [owner, documentId],
          );
        } else {
          documentId = randomUUID();
          await client.query(
            'INSERT INTO selected_documents(id,owner_id,provider,connection_id,provider_item_id) VALUES($1,$2,$3,$4,$5)',
            [
              documentId,
              owner,
              data.provider,
              data.connectionId,
              data.providerItemId,
            ],
          );
        }
        const selected = await client.query<SelectionRow>(
          'INSERT INTO document_selections(id,owner_id,project_id,document_id,epoch) VALUES($1,$2,$3,$4,$5) ON CONFLICT(owner_id,project_id,document_id) DO UPDATE SET enabled=true,epoch=EXCLUDED.epoch,revision=CASE WHEN NOT document_selections.enabled OR document_selections.epoch<>EXCLUDED.epoch THEN document_selections.revision+1 ELSE document_selections.revision END,checkpoint=CASE WHEN NOT document_selections.enabled OR document_selections.epoch<>EXCLUDED.epoch THEN NULL ELSE document_selections.checkpoint END RETURNING *',
          [randomUUID(), owner, data.projectId, documentId, data.epoch],
        );
        return selectionFrom({
          ...selected.rows[0]!,
          connection_id: data.connectionId,
          provider: data.provider,
          provider_item_id: data.providerItemId,
        });
      });
    },
    loadSelection: (actor, id, signal) =>
      transaction(signal, (client) => owned(client, actor, id)),
    loadSelectionForRefresh: (actor, id, signal) =>
      transaction(signal, (client) =>
        owned(client, actor, id, undefined, true, true),
      ),
    async commit(actor, expected, source, extracted, checkpoint, signal) {
      const selection = parseDocument(selectionSchema, expected),
        version: SourceVersion = parseDocument(sourceVersionSchema, source),
        content: ExtractedDocument = parseDocument(
          extractedDocumentSchema,
          extracted,
        ),
        cursor = checkpointValue(checkpoint);
      if (selection.ownerId !== actor.subject)
        return Promise.reject(new DocumentError('NOT_FOUND'));
      return transaction(signal, async (client) => {
        const current = await owned(client, actor, selection.id, selection);
        if (
          current.provider === 'google_drive' &&
          /^\d+$/.test(version.revision)
        ) {
          // Drive versions are monotonic decimals. The document lock is shared
          // across project selections, so a delayed provider read cannot roll
          // the global current pointer back. Git hashes have no such ordering.
          const latest = await client.query<{
            current_revision: string | null;
          }>(
            'SELECT current_revision FROM selected_documents WHERE owner_id=$1 AND id=$2',
            [actor.subject, current.documentId],
          );
          const revision = latest.rows[0]?.current_revision;
          if (
            revision &&
            /^\d+$/.test(revision) &&
            BigInt(version.revision) < BigInt(revision)
          )
            throw new DocumentError('REVISION_CONFLICT');
        }
        const prior = await client.query(
          'SELECT content_hash,raw_content_hash FROM selected_document_versions WHERE owner_id=$1 AND document_id=$2 AND remote_revision=$3',
          [actor.subject, current.documentId, version.revision],
        );
        if (
          prior.rows[0] &&
          (prior.rows[0].content_hash !== content.contentHash ||
            prior.rows[0].raw_content_hash !== content.rawContentHash)
        )
          throw new DocumentError('REVISION_CONFLICT');
        await client.query(
          'INSERT INTO selected_document_versions(owner_id,document_id,remote_revision,content_hash,raw_content_hash,observed_at,modified_at,mode,extracted,provider_media_type,provider_path) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11) ON CONFLICT(owner_id,document_id,remote_revision) DO NOTHING',
          [
            actor.subject,
            current.documentId,
            version.revision,
            content.contentHash,
            content.rawContentHash,
            version.observedAt,
            version.modifiedAt ?? null,
            version.mode,
            JSON.stringify(content),
            version.providerMediaType ?? content.sourceMediaType,
            version.providerPath ?? null,
          ],
        );
        await client.query(
          'UPDATE selected_documents SET current_revision=$3,current_epoch=$4,available=true WHERE owner_id=$1 AND id=$2',
          [actor.subject, current.documentId, version.revision, current.epoch],
        );
        await client.query(
          'UPDATE document_selections SET checkpoint=$3::jsonb WHERE owner_id=$1 AND id=$2',
          [actor.subject, current.id, JSON.stringify(cursor)],
        );
        // Held locks prevent soft revocation races; expiry also advances with wall time.
        await connection(
          client,
          actor.subject,
          current.connectionId,
          current.provider,
          current.epoch,
        );
        const result = await stored(client, current);
        if (!result) throw new DocumentError('STORAGE_UNAVAILABLE');
        return result;
      });
    },
    read: (actor, id, signal) =>
      transaction(signal, async (client) =>
        stored(client, await owned(client, actor, id)),
      ),
    checkpoint: (actor, id, signal) =>
      transaction(signal, async (client) => {
        const current = await owned(client, actor, id);
        const result = await client.query(
          'SELECT checkpoint FROM document_selections WHERE owner_id=$1 AND id=$2',
          [actor.subject, current.id],
        );
        return checkpointValue(result.rows[0]?.checkpoint);
      }),
    setExtractionUnavailable: (actor, expected, failedRevision, signal) =>
      transaction(signal, async (client) => {
        const parsed = parseDocument(selectionSchema, expected);
        const revision = parseDocument(
          z.string().regex(/^\d{1,30}$/),
          failedRevision,
        );
        if (parsed.ownerId !== actor.subject) return notFound();
        if (parsed.provider !== 'google_drive')
          throw new DocumentError('INVALID_INPUT');
        // This only hides content after a confirmed source change. Token aging
        // during extraction must not leave stale bytes readable after refresh;
        // active grant status, owner, scope, epoch and selection remain required.
        const current = await owned(
          client,
          actor,
          parsed.id,
          parsed,
          true,
          true,
        );
        const latest = await client.query<{ current_revision: string | null }>(
          'SELECT current_revision FROM selected_documents WHERE owner_id=$1 AND id=$2',
          [actor.subject, current.documentId],
        );
        const storedRevision = latest.rows[0]?.current_revision;
        // The document lock also protects selections of this file in other projects.
        // A late failed read must not hide a concurrently committed equal/newer version.
        if (
          storedRevision === null ||
          (storedRevision &&
            /^\d+$/.test(storedRevision) &&
            BigInt(storedRevision) < BigInt(revision))
        ) {
          await client.query(
            'UPDATE selected_documents SET available=false WHERE owner_id=$1 AND id=$2',
            [actor.subject, current.documentId],
          );
          // Fence every already-dispatched read of this canonical document,
          // including initial imports and another project's old download. A fresh sync
          // reloads the new selection revision and may recover the same source.
          await client.query(
            'UPDATE document_selections SET revision=revision+1 WHERE owner_id=$1 AND document_id=$2 AND enabled=true',
            [actor.subject, current.documentId],
          );
        }
        // Keep the last successful checkpoint and every immutable historical version.
      }),
    setUnavailable: (actor, expected, signal) =>
      transaction(signal, async (client) => {
        const parsed = parseDocument(selectionSchema, expected);
        if (parsed.ownerId !== actor.subject) return notFound();
        const current = await owned(client, actor, parsed.id, parsed);
        await client.query(
          'UPDATE selected_documents SET available=false WHERE owner_id=$1 AND id=$2',
          [actor.subject, current.documentId],
        );
        await client.query(
          'UPDATE document_selections SET checkpoint=NULL WHERE owner_id=$1 AND document_id=$2',
          [actor.subject, current.documentId],
        );
      }),
    unselect: (actor, id, signal) =>
      transaction(signal, async (client) => {
        const current = await owned(client, actor, id, undefined, false);
        if (!current.enabled) return;
        await client.query(
          'UPDATE document_selections SET enabled=false,revision=revision+1,checkpoint=NULL WHERE owner_id=$1 AND id=$2',
          [actor.subject, current.id],
        );
      }),
  };
}
