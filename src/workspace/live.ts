import type { Pool } from 'pg';
import type { WorkspaceBackend, ConnectionView } from './backend.js';
import type { Platform } from '../platform.js';
import type { IdentityService } from '../identity/service.js';
import type { ConnectionService } from '../connections/service.js';
import type { MemoryService } from '../domain/project-memory/service.js';
import type { createDocumentService } from '../documents/service.js';
import type { SyncRepository } from '../sync/postgres.js';
import { MemoryError } from '../domain/project-memory/contracts.js';
import { platformWorkspaceWorkflows } from './workflows.js';

/** Cookies remain server-side. No credential, fixture actor, or token is returned. */
export function workspaceCookies(
  header: string | undefined,
  secure: boolean,
): { session: string | undefined; csrf: string | undefined } {
  if (!header || header.length > 8192)
    return { session: undefined, csrf: undefined };
  const names = secure
    ? ['__Host-rai_session', '__Host-rai_csrf']
    : ['rai_local_session', 'rai_local_csrf'];
  const values = new Map<string, string>();
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const key = part.slice(0, at).trim(),
      value = part.slice(at + 1).trim();
    if (names.includes(key)) {
      if (values.has(key)) return { session: undefined, csrf: undefined };
      values.set(key, value);
    }
  }
  return { session: values.get(names[0]!), csrf: values.get(names[1]!) };
}
export function createLiveWorkspace(options: {
  pool: Pool;
  platform: Platform;
  identity: IdentityService;
  connections: ConnectionService;
  memory: MemoryService;
  documents: ReturnType<typeof createDocumentService>;
  sync: SyncRepository;
  origin: string;
  sourceAccess: boolean;
}): WorkspaceBackend {
  const { platform, pool } = options;
  return {
    mode: 'live',
    loginPath: '/auth/login',
    memory: options.memory,
    async session(cookie, signal) {
      signal.throwIfAborted();
      const input = workspaceCookies(
        cookie,
        options.origin.startsWith('https:'),
      );
      return options.identity.sessionView(input.session, input.csrf);
    },
    async logout(cookie, signal) {
      signal.throwIfAborted();
      const input = workspaceCookies(
        cookie,
        options.origin.startsWith('https:'),
      );
      return options.identity.logout({
        ...input,
        method: 'POST',
        origin: options.origin,
      });
    },
    async projects(ctx) {
      return (await platform.list(ctx, { limit: 100 })).projects;
    },
    project: (ctx, projectId) => platform.get(ctx, { projectId }),
    createProject: (ctx, profile) => platform.create(ctx, profile),
    updateProject: (ctx, projectId, expectedVersion, profile) =>
      platform.update(ctx, { projectId }, { ...profile, expectedVersion }),
    async deleteProject(ctx, projectId, expectedVersion) {
      ctx.signal.throwIfAborted();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL statement_timeout='3000ms'");
        await client.query("SET LOCAL lock_timeout='2000ms'");
        const project = (
          await client.query(
            'SELECT version FROM projects WHERE owner_id=$1 AND id=$2 FOR UPDATE',
            [ctx.actor.subject, projectId],
          )
        ).rows[0];
        if (!project) throw new MemoryError('NOT_FOUND');
        if (project.version !== expectedVersion)
          throw new MemoryError('VERSION_CONFLICT');
        await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [
          ctx.actor.subject,
        ]);
        const documents = (
          await client.query<{ document_id: string }>(
            'SELECT document_id FROM document_selections WHERE owner_id=$1 AND project_id=$2 ORDER BY document_id',
            [ctx.actor.subject, projectId],
          )
        ).rows.map((row) => row.document_id);
        // Draft proofs cascade from drafts; source selections, memory, jobs and
        // Scout records cascade from this owned project. Shared documents remain.
        await client.query(
          'DELETE FROM reply_drafts WHERE owner_id=$1 AND project_id=$2',
          [ctx.actor.subject, projectId],
        );
        ctx.signal.throwIfAborted();
        await client.query('DELETE FROM projects WHERE owner_id=$1 AND id=$2', [
          ctx.actor.subject,
          projectId,
        ]);
        // Preserve a shared document only while another owned project selects it.
        const orphaned = (
          await client.query<{ id: string }>(
            'SELECT id FROM selected_documents d WHERE owner_id=$1 AND id=ANY($2::uuid[]) AND NOT EXISTS(SELECT 1 FROM document_selections s WHERE s.owner_id=d.owner_id AND s.document_id=d.id) ORDER BY id FOR UPDATE',
            [ctx.actor.subject, documents],
          )
        ).rows.map((row) => row.id);
        await client.query(
          'UPDATE selected_documents SET current_revision=NULL,available=false WHERE owner_id=$1 AND id=ANY($2::uuid[])',
          [ctx.actor.subject, orphaned],
        );
        await client.query(
          'DELETE FROM selected_document_versions WHERE owner_id=$1 AND document_id=ANY($2::uuid[])',
          [ctx.actor.subject, orphaned],
        );
        await client.query(
          'DELETE FROM selected_documents WHERE owner_id=$1 AND id=ANY($2::uuid[])',
          [ctx.actor.subject, orphaned],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error instanceof MemoryError
          ? error
          : new MemoryError('STORAGE_UNAVAILABLE');
      } finally {
        client.release();
      }
    },
    async connections(ctx) {
      const [connections, preferences] = await Promise.all([
        options.connections.list(ctx.actor),
        options.sync.list(ctx.actor),
      ]);
      return connections.map((row) => {
        const prefs = preferences.filter((p) => p.connection_id === row.id),
          active =
            prefs.find((p) => p.state === 'running') ??
            prefs.find((p) => p.enabled) ??
            prefs[0];
        const state =
          active?.state === 'retry' ? 'queued' : (active?.state ?? 'paused');
        const success =
          prefs
            .map((p) =>
              p.last_success_at
                ? new Date(p.last_success_at).toISOString()
                : null,
            )
            .filter((s): s is string => Boolean(s))
            .sort()
            .at(-1) ?? null;
        return {
          id: row.id,
          epoch: row.epoch,
          provider:
            row.provider === 'google_drive'
              ? 'google-drive'
              : row.provider === 'microsoft365'
                ? 'onedrive'
                : 'overleaf',
          status: row.status,
          scopes: row.scopes,
          syncEnabled: prefs.some((p) => p.enabled),
          jobState: state as ConnectionView['jobState'],
          lastSuccessAt: success,
          errorCode: active?.error_code ?? null,
        };
      });
    },
    async connection(ctx, id, action) {
      if (action === 'disconnect') {
        await options.connections.disconnect(ctx.actor, id);
        return;
      }
      if (action === 'reconnect') throw new MemoryError('SOURCE_UNAVAILABLE');
      if (!options.sourceAccess) throw new MemoryError('SOURCE_UNAVAILABLE');
      await options.connections.get(ctx.actor, id);
      const rows = await pool.query<{ id: string }>(
        `SELECT s.id FROM document_selections s JOIN selected_documents d ON d.owner_id=s.owner_id AND d.id=s.document_id WHERE s.owner_id=$1 AND d.connection_id=$2 AND s.enabled ORDER BY s.project_id,s.id LIMIT 101`,
        [ctx.actor.subject, id],
      );
      if (!rows.rows.length || rows.rows.length > 100)
        throw new MemoryError('SOURCE_UNAVAILABLE');
      for (const row of rows.rows) {
        ctx.signal.throwIfAborted();
        await options.sync.preference(ctx.actor, {
          selectionId: row.id,
          enabled: action !== 'pause_sync',
        });
      }
    },
    async documents(ctx, projectId) {
      const page = await options.documents.list(
        ctx.actor,
        { projectId, limit: 100 },
        { signal: ctx.signal, deadlineAt: ctx.deadlineAt ?? Date.now() + 5000 },
      );
      const output = [];
      for (const selection of page.selections) {
        let doc;
        if (selection.enabled)
          try {
            doc = await options.documents.read(ctx.actor, selection.id, {
              signal: ctx.signal,
              deadlineAt: ctx.deadlineAt ?? Date.now() + 5000,
            });
          } catch {
            /* unavailable selections still remain visible */
          }
        output.push({
          id: selection.documentId,
          connectionId: selection.connectionId,
          title:
            doc?.providerPath ??
            (selection.provider === 'manual_zip'
              ? 'Uploaded project document'
              : 'Selected research document'),
          revision: doc?.revision ?? 'pending',
          selected: selection.enabled,
          available: Boolean(doc?.available),
        });
      }
      return output;
    },
    async select(ctx, projectId, documentId, selected) {
      if (!options.sourceAccess) throw new MemoryError('SOURCE_UNAVAILABLE');
      const project = await platform.get(ctx, { projectId });
      const page = await options.documents.list(
        ctx.actor,
        { projectId, limit: 100 },
        { signal: ctx.signal, deadlineAt: ctx.deadlineAt ?? Date.now() + 5000 },
      );
      const selection = page.selections.find(
        (s) => s.documentId === documentId,
      );
      if (!selection) throw new MemoryError('NOT_FOUND');
      if (!selected)
        await options.documents.unselect(ctx.actor, selection.id, {
          signal: ctx.signal,
          deadlineAt: ctx.deadlineAt ?? Date.now() + 5000,
        });
      else if (selection.provider === 'google_drive' && selection.connectionId)
        await options.documents.selectGoogle(
          ctx.actor,
          {
            projectId,
            expectedProjectVersion: project.version,
            connectionId: selection.connectionId,
            expectedEpoch: selection.epoch,
            candidateFileId: selection.providerItemId,
          },
          {
            signal: ctx.signal,
            deadlineAt: ctx.deadlineAt ?? Date.now() + 15000,
          },
        );
      else throw new MemoryError('SOURCE_UNAVAILABLE');
    },
    ...platformWorkspaceWorkflows(platform),
  };
}
