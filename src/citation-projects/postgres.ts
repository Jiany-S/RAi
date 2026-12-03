import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, gte, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { createDatabase } from '../db/client.js';
import { users } from '../db/schema/identity.js';
import {
  citationAssets as assets,
  citationDocumentSnapshots as snapshots,
  citationImportKeys as keys,
  citationImportOperations as imports,
  citationProjects as projects,
  citationReviewCheckpoints,
  citationSupportingPapers,
} from '../db/schema/citation-projects.js';
import {
  CitationProjectError,
  DEFAULT_CITATION_PROJECT_LIMITS,
  MAX_UPLOAD_BYTES,
  PROCESSING_LEASE_MS,
  citationProjectSchema,
  documentSnapshotSchema,
  importReceiptSchema,
  processingOutcomeSchema,
  snapshotMetadataSchema,
} from './contracts.js';
import type {
  CitationProjectLimits,
  ImportReceipt,
  IntakeResult,
  SnapshotMetadata,
} from './contracts.js';
import type { CitationProjectStore, PreparedImport } from './repository.js';
import { paperMetadata, paperDto } from './supporting-papers-postgres.js';

type Database = ReturnType<typeof createDatabase>['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export const MAX_IMPORT_KEY_ALIASES = 64;
const metadata = {
  id: snapshots.id,
  projectId: snapshots.projectId,
  documentId: snapshots.documentId,
  importId: imports.id,
  role: assets.role,
  rawHash: assets.rawHash,
  byteLength: assets.byteLength,
  mediaType: assets.mediaType,
  filename: snapshots.filename,
  state: snapshots.state,
  createdAt: snapshots.createdAt,
  derivedHash: snapshots.derivedHash,
  extractorVersion: snapshots.extractorVersion,
  limitations: snapshots.limitations,
};
const owned = (owner: string, id?: string) =>
  and(
    eq(projects.ownerId, owner),
    isNull(projects.deletedAt),
    id ? eq(projects.id, id) : undefined,
  );
const check = (signal: AbortSignal) => {
  if (signal.aborted) throw new CitationProjectError('CANCELLED');
};
const project = (row: typeof projects.$inferSelect) =>
  citationProjectSchema.parse({
    id: row.id,
    ownerId: row.ownerId,
    documentId: row.documentId,
    title: row.title,
    version: row.version,
    activeSnapshotId: row.activeSnapshotId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
const receipt = (row: typeof imports.$inferSelect): ImportReceipt =>
  importReceiptSchema.parse({
    id: row.id,
    projectId: row.projectId,
    documentId: row.documentId,
    snapshotId: row.snapshotId,
    state: row.state,
    errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
const snapshot = (
  row: Record<string, unknown> & { createdAt: Date },
): SnapshotMetadata =>
  snapshotMetadataSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
  });
function snapshotQuery(
  tx: Transaction,
  owner: string,
  projectId: string,
  snapshotId?: string,
) {
  return tx
    .select(metadata)
    .from(snapshots)
    .innerJoin(
      assets,
      and(
        eq(assets.ownerId, snapshots.ownerId),
        eq(assets.projectId, snapshots.projectId),
        eq(assets.id, snapshots.assetId),
      ),
    )
    .innerJoin(
      imports,
      and(
        eq(imports.ownerId, snapshots.ownerId),
        eq(imports.projectId, snapshots.projectId),
        eq(imports.snapshotId, snapshots.id),
      ),
    )
    .innerJoin(
      projects,
      and(
        eq(projects.ownerId, snapshots.ownerId),
        eq(projects.id, snapshots.projectId),
      ),
    )
    .where(
      and(
        owned(owner, projectId),
        snapshotId ? eq(snapshots.id, snapshotId) : undefined,
      ),
    );
}

/** PG admission is serialized per owner across processes; no raw content is logged. */
export function createPostgresCitationProjectRepository(
  db: Database,
  options: {
    limits?: Partial<CitationProjectLimits>;
    lockTimeoutMs?: number;
    statementTimeoutMs?: number;
    maxAliasesPerImport?: number;
    /** Static injection points for transactional rollback/race tests; never document-controlled. */
    checkpoint?: (phase: 'asset-staged' | 'associated') => void | Promise<void>;
  } = {},
): CitationProjectStore {
  const limits = { ...DEFAULT_CITATION_PROJECT_LIMITS, ...options.limits };
  for (const key of Object.keys(
    DEFAULT_CITATION_PROJECT_LIMITS,
  ) as (keyof CitationProjectLimits)[])
    if (
      !Number.isInteger(limits[key]) ||
      limits[key] < 1 ||
      limits[key] > DEFAULT_CITATION_PROJECT_LIMITS[key]
    )
      throw new CitationProjectError('INVALID_INPUT');
  const lockMs = options.lockTimeoutMs ?? 1000,
    statementMs = options.statementTimeoutMs ?? 5000;
  const aliases = options.maxAliasesPerImport ?? MAX_IMPORT_KEY_ALIASES;
  if (
    !Number.isInteger(lockMs) ||
    lockMs < 10 ||
    lockMs > 5000 ||
    !Number.isInteger(statementMs) ||
    statementMs < lockMs ||
    statementMs > 30_000 ||
    !Number.isInteger(aliases) ||
    aliases < 1 ||
    aliases > MAX_IMPORT_KEY_ALIASES
  )
    throw new CitationProjectError('INVALID_INPUT');
  async function transaction<T>(
    owner: string,
    signal: AbortSignal,
    run: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    if (!z.uuid().safeParse(owner).success)
      throw new CitationProjectError('UNAUTHORIZED');
    check(signal);
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(
          sql`select set_config('lock_timeout',${String(lockMs)},true),set_config('statement_timeout',${String(statementMs)},true)`,
        );
        const lock = createHash('sha256')
          .update('rai-citation-owner:' + owner)
          .digest()
          .readBigInt64BE(0)
          .toString();
        await tx.execute(sql`select pg_advisory_xact_lock(${lock}::bigint)`);
        check(signal);
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, owner), eq(users.status, 'active')))
          .limit(1)
          .for('share');
        if (!user) throw new CitationProjectError('UNAUTHORIZED');
        const value = await run(tx);
        check(signal);
        return value;
      });
    } catch (error) {
      if (error instanceof CitationProjectError) throw error;
      if (signal.aborted) throw new CitationProjectError('CANCELLED');
      throw new CitationProjectError('STORAGE_UNAVAILABLE');
    }
  }
  async function now(tx: Transaction) {
    const result = await tx.execute(
      sql`select (extract(epoch from clock_timestamp()) * 1000)::double precision as milliseconds`,
    );
    const value = result.rows[0]?.milliseconds;
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw new CitationProjectError('STORAGE_UNAVAILABLE');
    return new Date(value);
  }
  async function operation(tx: Transaction, owner: string, id: string) {
    const [row] = await tx
      .select({ operation: imports, project: projects })
      .from(imports)
      .innerJoin(
        projects,
        and(
          eq(projects.ownerId, imports.ownerId),
          eq(projects.id, imports.projectId),
        ),
      )
      .where(and(owned(owner), eq(imports.id, id)))
      .limit(1);
    return row;
  }
  async function result(
    tx: Transaction,
    owner: string,
    id: string,
    status: 'created' | 'attached' | 'reused',
  ): Promise<IntakeResult> {
    const row = await operation(tx, owner, id);
    if (!row) throw new CitationProjectError('NOT_FOUND');
    const [version] = await snapshotQuery(
      tx,
      owner,
      row.project.id,
      row.operation.snapshotId,
    ).limit(1);
    if (!version) throw new CitationProjectError('STORAGE_UNAVAILABLE');
    return {
      status,
      project: project(row.project),
      snapshot: snapshot(version),
      receipt: receipt(row.operation),
    };
  }
  async function admitKey(
    tx: Transaction,
    owner: string,
    upload: PreparedImport,
    importId: string,
    time: Date,
  ) {
    const [rate] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(keys)
      .where(
        and(
          eq(keys.ownerId, owner),
          gte(keys.createdAt, new Date(time.getTime() - 3600_000)),
        ),
      );
    const [count] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(keys)
      .where(and(eq(keys.ownerId, owner), eq(keys.importId, importId)));
    if (
      (rate?.count ?? 0) >= limits.maxImportsPerHour ||
      (count?.count ?? 0) >= aliases
    )
      throw new CitationProjectError('QUOTA_EXCEEDED');
    await tx.insert(keys).values({
      ownerId: owner,
      key: upload.idempotencyKey,
      requestHash: upload.requestHash,
      importId,
      createdAt: time,
    });
  }
  async function listRows(tx: Transaction, owner: string) {
    return tx
      .select()
      .from(projects)
      .where(owned(owner))
      .orderBy(asc(projects.id))
      .limit(limits.maxProjects + 1);
  }
  return {
    async importFile(owner, input, signal) {
      // Snapshot injected bytes before any await so later caller mutation cannot
      // detach a stored asset from its server-validated digest.
      const upload = { ...input, bytes: Buffer.from(input.bytes) };
      if (upload.bytes.length > MAX_UPLOAD_BYTES)
        throw new CitationProjectError('UPLOAD_TOO_LARGE');
      if (
        !upload.bytes.length ||
        upload.bytes.length !== upload.byteLength ||
        upload.role !== 'draft' ||
        createHash('sha256').update(upload.bytes).digest('hex') !==
          upload.rawHash ||
        !/^[a-f0-9]{64}$/.test(upload.requestHash)
      )
        throw new CitationProjectError('INVALID_INPUT');
      return transaction<IntakeResult>(owner, signal, async (tx) => {
        const catalog = await listRows(tx, owner);
        const target = upload.projectId
          ? catalog.find((p) => p.id === upload.projectId)
          : undefined;
        if (upload.projectId && !target)
          throw new CitationProjectError('NOT_FOUND');
        const [prior] = await tx
          .select()
          .from(keys)
          .where(
            and(eq(keys.ownerId, owner), eq(keys.key, upload.idempotencyKey)),
          )
          .limit(1);
        if (prior) {
          if (prior.requestHash !== upload.requestHash)
            throw new CitationProjectError('IDEMPOTENCY_CONFLICT');
          return result(tx, owner, prior.importId, 'reused');
        }
        const exact = upload.newProject
          ? []
          : await tx
              .select({
                projectId: projects.id,
                importId: imports.id,
                mediaType: assets.mediaType,
              })
              .from(assets)
              .innerJoin(
                projects,
                and(
                  eq(projects.ownerId, assets.ownerId),
                  eq(projects.id, assets.projectId),
                ),
              )
              .innerJoin(
                snapshots,
                and(
                  eq(snapshots.ownerId, assets.ownerId),
                  eq(snapshots.projectId, assets.projectId),
                  eq(snapshots.assetId, assets.id),
                ),
              )
              .innerJoin(
                imports,
                and(
                  eq(imports.ownerId, snapshots.ownerId),
                  eq(imports.projectId, snapshots.projectId),
                  eq(imports.snapshotId, snapshots.id),
                ),
              )
              .where(
                and(
                  owned(owner, upload.projectId),
                  eq(assets.role, 'draft'),
                  eq(assets.rawHash, upload.rawHash),
                ),
              )
              .limit(limits.maxProjects + 1);
        if (exact.length > 1)
          return {
            status: 'needs_target',
            reason: 'multiple_exact_matches',
            projects: catalog
              .filter((p) => exact.some((e) => e.projectId === p.id))
              .map(project),
          };
        const time = await now(tx);
        if (exact[0]) {
          if (exact[0].mediaType !== upload.mediaType)
            throw new CitationProjectError('INVALID_INPUT');
          await admitKey(tx, owner, upload, exact[0].importId, time);
          return result(tx, owner, exact[0].importId, 'reused');
        }
        if (!target && !upload.newProject && catalog.length)
          return {
            status: 'needs_target',
            reason: 'target_required',
            projects: catalog.map(project),
          };
        if (
          target &&
          upload.expectedVersion !== undefined &&
          target.version !== upload.expectedVersion
        )
          throw new CitationProjectError('VERSION_CONFLICT');
        const [versions] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(snapshots)
          .where(
            and(
              eq(snapshots.ownerId, owner),
              target ? eq(snapshots.projectId, target.id) : sql`false`,
            ),
          );
        const [retained] = await tx
          .select({
            bytes: sql<string>`coalesce(sum(octet_length(${assets.data})),0)::text`,
          })
          .from(assets)
          .where(eq(assets.ownerId, owner));
        const [pending] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(imports)
          .innerJoin(
            projects,
            and(
              eq(projects.ownerId, imports.ownerId),
              eq(projects.id, imports.projectId),
            ),
          )
          .where(
            and(
              owned(owner),
              inArray(imports.state, ['received', 'processing']),
            ),
          );
        const [paperUsage] = await tx
          .select({
            bytes: sql<string>`coalesce(sum(octet_length(${citationSupportingPapers.data})),0)::text`,
          })
          .from(citationSupportingPapers)
          .where(eq(citationSupportingPapers.ownerId, owner));
        if (
          (!target && catalog.length >= limits.maxProjects) ||
          (versions?.count ?? 0) >= limits.maxSnapshotsPerProject ||
          Number(retained?.bytes ?? 0) +
            Number(paperUsage?.bytes ?? 0) +
            upload.byteLength >
            limits.maxRetainedBytes ||
          (pending?.count ?? 0) >= limits.maxPendingImports
        )
          throw new CitationProjectError('QUOTA_EXCEEDED');
        let selected = target;
        if (!selected) {
          const [created] = await tx
            .insert(projects)
            .values({
              id: randomUUID(),
              ownerId: owner,
              documentId: randomUUID(),
              title: upload.title,
              createdAt: time,
              updatedAt: time,
            })
            .returning();
          if (!created) throw new CitationProjectError('STORAGE_UNAVAILABLE');
          selected = created;
        }
        const assetId = randomUUID(),
          snapshotId = randomUUID(),
          importId = randomUUID();
        await tx.insert(assets).values({
          id: assetId,
          ownerId: owner,
          projectId: selected.id,
          documentId: selected.documentId,
          role: 'draft',
          rawHash: upload.rawHash,
          byteLength: upload.byteLength,
          mediaType: upload.mediaType,
          data: upload.bytes,
          createdAt: time,
        });
        await options.checkpoint?.('asset-staged');
        check(signal);
        await tx.insert(snapshots).values({
          id: snapshotId,
          ownerId: owner,
          projectId: selected.id,
          documentId: selected.documentId,
          assetId,
          sequence: (versions?.count ?? 0) + 1,
          filename: upload.filename,
          createdAt: time,
        });
        await tx.insert(imports).values({
          id: importId,
          ownerId: owner,
          projectId: selected.id,
          documentId: selected.documentId,
          snapshotId,
          createdAt: time,
          updatedAt: time,
        });
        await tx
          .update(projects)
          .set({
            activeSnapshotId: snapshotId,
            version: target ? selected.version + 1 : selected.version,
            updatedAt: time,
          })
          .where(owned(owner, selected.id));
        await admitKey(tx, owner, upload, importId, time);
        await options.checkpoint?.('associated');
        check(signal);
        return result(tx, owner, importId, target ? 'attached' : 'created');
      });
    },
    list(owner, input, signal) {
      return transaction(owner, signal, async (tx) => {
        const rows = await tx
          .select()
          .from(projects)
          .where(
            and(
              owned(owner),
              input.after ? gt(projects.id, input.after) : undefined,
            ),
          )
          .orderBy(asc(projects.id))
          .limit(input.limit + 1);
        const page = rows.slice(0, input.limit).map(project);
        return {
          projects: page,
          ...(rows.length > input.limit ? { nextCursor: page.at(-1)!.id } : {}),
        };
      });
    },
    get(owner, id, signal) {
      return transaction(owner, signal, async (tx) => {
        const [row] = await tx
          .select()
          .from(projects)
          .where(owned(owner, id))
          .limit(1);
        if (!row) return undefined;
        const versions = await snapshotQuery(tx, owner, id)
          .orderBy(desc(snapshots.sequence))
          .limit(limits.maxSnapshotsPerProject);
        return { project: project(row), snapshots: versions.map(snapshot) };
      });
    },
    rename(owner, input, signal) {
      return transaction(owner, signal, async (tx) => {
        const [row] = await tx
          .select()
          .from(projects)
          .where(owned(owner, input.projectId))
          .limit(1);
        if (!row) return undefined;
        if (row.version !== input.expectedVersion)
          throw new CitationProjectError('VERSION_CONFLICT');
        const [changed] = await tx
          .update(projects)
          .set({
            title: input.title,
            version: row.version + 1,
            updatedAt: await now(tx),
          })
          .where(owned(owner, row.id))
          .returning();
        return changed ? project(changed) : undefined;
      });
    },
    delete(owner, input, signal) {
      return transaction(owner, signal, async (tx) => {
        const [row] = await tx
          .select()
          .from(projects)
          .where(owned(owner, input.projectId))
          .limit(1);
        if (!row) return false;
        if (row.version !== input.expectedVersion)
          throw new CitationProjectError('VERSION_CONFLICT');
        const time = await now(tx),
          scope = and(
            eq(snapshots.ownerId, owner),
            eq(snapshots.projectId, row.id),
          );
        await tx
          .delete(citationReviewCheckpoints)
          .where(
            and(
              eq(citationReviewCheckpoints.ownerId, owner),
              eq(citationReviewCheckpoints.projectId, row.id),
            ),
          );
        await tx
          .update(assets)
          .set({ data: null })
          .where(and(eq(assets.ownerId, owner), eq(assets.projectId, row.id)));
        await tx
          // Projections and supplied identities also contain private source content.
          // The deleted project itself is the tombstone blocking late publication.
          .delete(citationSupportingPapers)
          .where(
            and(
              eq(citationSupportingPapers.ownerId, owner),
              eq(citationSupportingPapers.projectId, row.id),
            ),
          );
        await tx
          .update(snapshots)
          .set({
            filename: '[deleted]',
            state: 'failed',
            extraction: null,
            derivedHash: null,
            extractorVersion: null,
            limitations: [],
          })
          .where(scope);
        await tx
          .update(imports)
          .set({
            state: 'failed',
            errorCode: 'CANCELLED',
            claimToken: null,
            leaseUntil: null,
            updatedAt: time,
          })
          .where(
            and(eq(imports.ownerId, owner), eq(imports.projectId, row.id)),
          );
        await tx
          .update(projects)
          .set({
            title: '[deleted]',
            activeSnapshotId: null,
            deletedAt: time,
            updatedAt: time,
            version: row.version + 1,
          })
          .where(owned(owner, row.id));
        return true;
      });
    },
    getImport(owner, id, signal) {
      return transaction(owner, signal, async (tx) => {
        const row = await operation(tx, owner, id);
        return row ? receipt(row.operation) : undefined;
      });
    },
    getSnapshot(owner, projectId, id, signal) {
      return transaction(owner, signal, async (tx) => {
        const [row] = await snapshotQuery(tx, owner, projectId, id).limit(1);
        if (!row) return undefined;
        const [content] = await tx
          .select({ extraction: snapshots.extraction })
          .from(snapshots)
          .where(
            and(
              eq(snapshots.ownerId, owner),
              eq(snapshots.projectId, projectId),
              eq(snapshots.id, id),
            ),
          )
          .limit(1);
        return documentSnapshotSchema.parse({
          ...snapshot(row),
          extraction: content?.extraction ?? null,
        });
      });
    },
    getCurrentReviewSnapshot(owner, projectId, id, includeArchive, signal) {
      return transaction(owner, signal, async (tx) => {
        const [head] = await tx
          .select()
          .from(projects)
          .where(
            and(owned(owner, projectId), eq(projects.activeSnapshotId, id)),
          )
          .limit(1)
          .for('share');
        if (!head) return undefined;
        const [version] = await snapshotQuery(tx, owner, projectId, id).limit(
          1,
        );
        if (!version) return undefined;
        const [content] = await tx
          .select({
            extraction: snapshots.extraction,
            data: includeArchive ? assets.data : sql<Buffer | null>`null`,
          })
          .from(snapshots)
          .innerJoin(
            assets,
            and(
              eq(assets.ownerId, snapshots.ownerId),
              eq(assets.projectId, snapshots.projectId),
              eq(assets.id, snapshots.assetId),
            ),
          )
          .where(
            and(
              eq(snapshots.ownerId, owner),
              eq(snapshots.projectId, projectId),
              eq(snapshots.id, id),
            ),
          )
          .limit(1);
        const value = documentSnapshotSchema.parse({
          ...snapshot(version),
          extraction: content?.extraction ?? null,
        });
        if (
          includeArchive &&
          (!content?.data ||
            content.data.byteLength !== value.byteLength ||
            createHash('sha256').update(content.data).digest('hex') !==
              value.rawHash)
        )
          throw new CitationProjectError('STORAGE_UNAVAILABLE');
        return {
          project: project(head),
          snapshot: value,
          archive: includeArchive ? Uint8Array.from(content!.data!) : null,
          sourceGeneration: head.sourceGeneration,
          ...(includeArchive
            ? {
                supportingPapers: (
                  await tx
                    .select(paperMetadata)
                    .from(citationSupportingPapers)
                    .where(
                      and(
                        eq(citationSupportingPapers.ownerId, owner),
                        eq(citationSupportingPapers.projectId, projectId),
                        isNull(citationSupportingPapers.removedAt),
                      ),
                    )
                ).map(paperDto),
              }
            : {}),
        };
      });
    },
    claimProcessing(owner, id, signal) {
      return transaction(owner, signal, async (tx) => {
        const row = await operation(tx, owner, id);
        if (!row) return undefined;
        const time = await now(tx),
          op = row.operation;
        if (
          op.state !== 'received' &&
          !(op.state === 'processing' && op.leaseUntil && op.leaseUntil <= time)
        )
          return undefined;
        const [version] = await snapshotQuery(
          tx,
          owner,
          row.project.id,
          op.snapshotId,
        ).limit(1);
        const [asset] = await tx
          .select({ data: assets.data })
          .from(assets)
          .innerJoin(
            snapshots,
            and(
              eq(snapshots.ownerId, assets.ownerId),
              eq(snapshots.projectId, assets.projectId),
              eq(snapshots.assetId, assets.id),
            ),
          )
          .where(
            and(
              eq(snapshots.ownerId, owner),
              eq(snapshots.projectId, row.project.id),
              eq(snapshots.id, op.snapshotId),
            ),
          )
          .limit(1);
        if (
          !version ||
          !asset?.data ||
          createHash('sha256').update(asset.data).digest('hex') !==
            version.rawHash
        )
          throw new CitationProjectError('STORAGE_UNAVAILABLE');
        const token = randomUUID(),
          expires = new Date(time.getTime() + PROCESSING_LEASE_MS);
        const [updated] = await tx
          .update(imports)
          .set({
            state: 'processing',
            claimToken: token,
            leaseUntil: expires,
            updatedAt: time,
          })
          .where(and(eq(imports.ownerId, owner), eq(imports.id, id)))
          .returning();
        await tx
          .update(snapshots)
          .set({ state: 'processing' })
          .where(
            and(
              eq(snapshots.ownerId, owner),
              eq(snapshots.projectId, row.project.id),
              eq(snapshots.id, op.snapshotId),
            ),
          );
        if (!updated) throw new CitationProjectError('STORAGE_UNAVAILABLE');
        return {
          claimToken: token,
          leaseExpiresAt: expires.toISOString(),
          receipt: receipt(updated),
          snapshot: snapshot({ ...version, state: 'processing' }),
          bytes: Buffer.from(asset.data),
        };
      });
    },
    finishProcessing(owner, id, token, raw, signal) {
      const outcome = processingOutcomeSchema.safeParse(raw);
      if (!outcome.success) throw new CitationProjectError('INVALID_INPUT');
      return transaction(owner, signal, async (tx) => {
        const row = await operation(tx, owner, id);
        if (!row) throw new CitationProjectError('NOT_FOUND');
        const time = await now(tx),
          op = row.operation;
        if (
          op.state !== 'processing' ||
          op.claimToken !== token ||
          !op.leaseUntil ||
          op.leaseUntil <= time
        )
          throw new CitationProjectError('PROCESSING_CONFLICT');
        const [version] = await snapshotQuery(
          tx,
          owner,
          row.project.id,
          op.snapshotId,
        ).limit(1);
        if (!version) throw new CitationProjectError('STORAGE_UNAVAILABLE');
        const value = outcome.data,
          extraction = 'extraction' in value ? value.extraction : null;
        if (
          extraction &&
          (extraction.rawHash !== version.rawHash ||
            extraction.format !==
              (version.mediaType === 'application/pdf' ? 'pdf' : 'source_zip'))
        )
          throw new CitationProjectError('INVALID_INPUT');
        await tx
          .update(snapshots)
          .set({
            state: value.state,
            extraction,
            derivedHash: extraction?.derivedHash ?? null,
            extractorVersion: extraction?.extractorVersion ?? null,
            limitations:
              extraction?.limitations ??
              ('limitations' in value ? value.limitations : []),
          })
          .where(
            and(
              eq(snapshots.ownerId, owner),
              eq(snapshots.projectId, row.project.id),
              eq(snapshots.id, op.snapshotId),
            ),
          );
        const [updated] = await tx
          .update(imports)
          .set({
            state: value.state,
            errorCode: 'errorCode' in value ? value.errorCode : null,
            claimToken: null,
            leaseUntil: null,
            updatedAt: time,
          })
          .where(and(eq(imports.ownerId, owner), eq(imports.id, id)))
          .returning();
        if (!updated) throw new CitationProjectError('STORAGE_UNAVAILABLE');
        return receipt(updated);
      });
    },
  };
}
