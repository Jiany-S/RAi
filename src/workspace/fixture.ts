import Fastify from 'fastify';
import { randomUUID, randomBytes } from 'node:crypto';
import type {
  Project,
  ProjectProfile,
} from '../domain/project-profile/contracts.js';
import { profileSchema } from '../domain/project-profile/contracts.js';
import {
  MemoryError,
  parseMemory,
  type SelectedDocument,
} from '../domain/project-memory/contracts.js';
import { createFixtureMemoryRepository } from '../domain/project-memory/fixture.js';
import { createMemoryService } from '../domain/project-memory/service.js';
import { hashMemory } from '../domain/project-memory/extract.js';
import {
  presentationSchema,
  feedbackSchema,
  hashRecord,
} from '../scout/contracts.js';
import { z } from 'zod';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PaperProvider } from '../connectors/papers.js';
import { createRadarWorkflow } from '../workflows/research-radar/workflow.js';
import type {
  ConnectionView,
  WorkspaceBackend,
  WorkspaceSession,
} from './backend.js';
import { registerWorkspaceRoutes } from './routes.js';

const users = {
  alice: '10000000-0000-4000-8000-000000000001',
  bob: '10000000-0000-4000-8000-000000000002',
} as const;
export interface LiveRadarOptions {
  /** The only outside request this mode makes: a read-only public paper search. */
  provider: PaperProvider;
  /** Where the last successful live result is kept so a failed search can show a recorded one. */
  cachePath?: string;
}
/** Loopback-only fixture harness; never imported by main/composition or used as auth fallback. */
export function createWorkspaceFixture(
  origin: string,
  assetsRoot?: URL,
  options: { liveRadar?: LiveRadarOptions } = {},
) {
  if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
    throw new Error('FIXTURE_LOOPBACK_REQUIRED');
  const now = () => new Date().toISOString();
  const liveProfile = options.liveRadar !== undefined;
  const seed = (ownerId: string, name: string): Project => ({
    id: randomUUID(),
    ownerId,
    version: 1,
    createdAt: now(),
    updatedAt: now(),
    title:
      liveProfile && name === 'Alice'
        ? 'RAG faithfulness study'
        : name + ' microscopy study',
    aims: [
      {
        text:
          liveProfile && name === 'Alice'
            ? 'Measure how faithful retrieval-augmented answers are to their sources'
            : 'Understand cell morphology',
        source: {
          kind: 'fixture',
          reference: 'synthetic:aim',
          recordedAt: now(),
        },
      },
    ],
    methods: [
      {
        text: liveProfile && name === 'Alice' ? 'evaluation' : 'Microscopy',
        source: {
          kind: 'fixture',
          reference: 'synthetic:method',
          recordedAt: now(),
        },
      },
    ],
    keywords: (liveProfile && name === 'Alice'
      ? ['RAG faithfulness', 'citation faithfulness', 'attribution']
      : ['cells']
    ).map((text) => ({
      text,
      source: {
        kind: 'fixture' as const,
        reference: 'synthetic:keyword',
        recordedAt: now(),
      },
    })),
    context: [],
  });
  const projects = [seed(users.alice, 'Alice'), seed(users.bob, 'Bob')];
  const connections = new Map<string, ConnectionView[]>();
  for (const owner of Object.values(users))
    connections.set(
      owner,
      ['google-drive', 'overleaf'].map((provider) => ({
        id: randomUUID(),
        provider: provider as ConnectionView['provider'],
        status: 'reconnect_required',
        scopes: [],
        syncEnabled: false,
        jobState: 'paused',
        lastSuccessAt: null,
        errorCode: null,
      })),
    );
  const initialConnections = structuredClone(connections);
  function source(project: Project): SelectedDocument {
    const content =
      '# Aims\n- Map microscopy changes\n# Methods\n- Compare segmentation methods\n# Keywords\n- microscopy\n# Context\n- <img src=x onerror=alert(1)> is untrusted source text';
    return {
      id: randomUUID(),
      ownerId: project.ownerId,
      projectId: project.id,
      connectionId: connections.get(project.ownerId)![0]!.id,
      selectionId: randomUUID(),
      revision: 'fixture-r1',
      epoch: 1,
      contentHash: hashMemory(content),
      observedAt: now(),
      mediaType: 'text/markdown',
      content,
      selected: false,
      available: false,
    };
  }
  const fixture = createFixtureMemoryRepository({
    projects,
    documents: projects.map(source),
  });
  const memory = createMemoryService(fixture.repository);
  const sessions = new Map<string, WorkspaceSession>();
  const token = (cookie: string | undefined) =>
    cookie
      ?.split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith('rai_fixture='))
      ?.slice('rai_fixture='.length);
  const runs = new Map<
    string,
    { owner: string; projectId: string; version: number; hash: string }
  >();
  const exposures = new Map<string, string>(),
    events = new Map<string, string>();
  const liveRadar = options.liveRadar;
  const radar = liveRadar
    ? createRadarWorkflow({
        live: liveRadar.provider,
        offline: {
          mode: 'offline',
          search: () => Promise.reject(new MemoryError('INVALID_INPUT')),
        },
      })
    : undefined;
  const backend: WorkspaceBackend = {
    mode: 'fixture',
    liveRadar: liveRadar !== undefined,
    loginPath: null,
    memory,
    async session(cookie) {
      return sessions.get(token(cookie) ?? '');
    },
    async logout(cookie) {
      sessions.delete(token(cookie) ?? '');
      return {};
    },
    async projects(ctx) {
      return fixture.projects(ctx.actor.subject);
    },
    async project(ctx, id) {
      const p = fixture.project(id);
      if (!p || p.ownerId !== ctx.actor.subject)
        throw new MemoryError('NOT_FOUND');
      return p;
    },
    async createProject(ctx, input: ProjectProfile) {
      const p = {
        ...parseMemory(profileSchema, input),
        id: randomUUID(),
        ownerId: ctx.actor.subject,
        version: 1,
        createdAt: now(),
        updatedAt: now(),
      };
      await fixture.setProject(p);
      await fixture.setDocument(source(p));
      return p;
    },
    async updateProject(ctx, id, version, input) {
      return fixture.repository.transaction(ctx, id, async (tx) => {
        if (tx.project.version !== version)
          throw new MemoryError('VERSION_CONFLICT');
        await tx.updateProfile(input);
        return { ...tx.project, ...input, version: version + 1 };
      });
    },
    async deleteProject(ctx, id, version) {
      await fixture.deleteProject(ctx.actor.subject, id, version);
    },
    async connections(ctx) {
      return structuredClone(connections.get(ctx.actor.subject) ?? []);
    },
    async connection(ctx, id, action) {
      const connection = connections
        .get(ctx.actor.subject)
        ?.find((c) => c.id === id);
      if (!connection) throw new MemoryError('NOT_FOUND');
      const revoke = action === 'disconnect' && connection.status !== 'revoked';
      if (action === 'reconnect') {
        connection.status = 'active';
        connection.scopes = ['synthetic:selected-read'];
        connection.errorCode = null;
      } else if (action === 'disconnect') {
        connection.status = 'revoked';
        connection.syncEnabled = false;
        connection.jobState = 'cancelled';
      } else {
        if (connection.status !== 'active')
          throw new MemoryError('SOURCE_UNAVAILABLE');
        if (action === 'enable_sync') {
          connection.syncEnabled = true;
          connection.jobState = 'queued';
        } else if (action === 'pause_sync') {
          connection.syncEnabled = false;
          connection.jobState = 'paused';
        } else {
          if (
            !connection.syncEnabled ||
            !['failed', 'partial'].includes(connection.jobState)
          )
            throw new MemoryError('INVALID_INPUT');
          connection.jobState = 'succeeded';
          connection.lastSuccessAt = now();
          connection.errorCode = null;
        }
      }
      for (const p of fixture.projects(ctx.actor.subject))
        for (const d of fixture.documents(ctx.actor.subject, p.id))
          if (d.connectionId === id)
            await fixture.setDocument({
              ...d,
              available: connection.status === 'active',
              selected: action === 'disconnect' ? false : d.selected,
              epoch: d.epoch + (revoke ? 1 : 0),
            });
    },
    async documents(ctx, id) {
      await backend.project(ctx, id);
      return fixture.documents(ctx.actor.subject, id).map((d) => ({
        id: d.id,
        connectionId: d.connectionId,
        title: 'Synthetic research notes',
        revision: d.revision,
        selected: d.selected,
        available: d.available,
      }));
    },
    async select(ctx, projectId, id, selected) {
      await backend.project(ctx, projectId);
      const doc = fixture
        .documents(ctx.actor.subject, projectId)
        .find((d) => d.id === id);
      if (!doc || !doc.available) throw new MemoryError('SOURCE_UNAVAILABLE');
      await fixture.setDocument({
        ...doc,
        selected,
        epoch: doc.epoch + (selected === doc.selected ? 0 : 1),
      });
    },
    async run(ctx, id, kind, input) {
      const p = await backend.project(ctx, id);
      if (p.version !== input.expectedProjectVersion)
        throw new MemoryError('VERSION_CONFLICT');
      if (kind === 'inbox' && (!input.eml || !input.authorized))
        throw new MemoryError('INVALID_INPUT');
      if (kind === 'radar' && radar && liveRadar) {
        const recorded = () => {
          try {
            const saved = JSON.parse(
              readFileSync(liveRadar.cachePath ?? '', 'utf8'),
            ) as { recordedAt: string; output: Record<string, unknown> };
            return saved;
          } catch {
            return undefined;
          }
        };
        try {
          const output = await radar(ctx, p, {
            projectId: id,
            mode: 'live',
            limit: 5,
          });
          const result = {
            ...output,
            durable: false,
            status: output.retrieval?.status ?? 'complete',
            summary:
              'Real papers retrieved live from OpenAlex and ranked by a keyword baseline. The user and project profile are synthetic.',
          };
          if (liveRadar.cachePath) {
            mkdirSync(dirname(liveRadar.cachePath), { recursive: true });
            writeFileSync(
              liveRadar.cachePath,
              JSON.stringify({ recordedAt: now(), output: result }),
            );
          }
          return result;
        } catch (error) {
          const saved = recorded();
          if (!saved) throw error;
          return {
            ...saved.output,
            mode: 'recorded',
            summary:
              'The live search failed, so this is the last successful live result, recorded at ' +
              saved.recordedAt +
              '.',
          };
        }
      }
      if (kind !== 'scout')
        return {
          mode: 'synthetic_fixture',
          durable: false,
          status: kind === 'inbox' ? 'pending_review' : 'completed',
          projectVersion: p.version,
          summary:
            kind === 'inbox'
              ? 'Synthetic internal draft. No human review or delivery occurred.'
              : 'Synthetic paper-ranking UI example. No live retrieval occurred.',
        };
      const runId = randomUUID(),
        contentHash = hashMemory('synthetic-recommendation:' + runId);
      runs.set(runId, {
        owner: ctx.actor.subject,
        projectId: id,
        version: p.version,
        hash: contentHash,
      });
      return {
        mode: 'synthetic_fixture',
        executionMode: 'synthetic_fixture',
        durable: false,
        status: 'completed',
        runId,
        projectId: id,
        projectVersion: p.version,
        contentHash,
        recommendations: [
          {
            id: 'R-1',
            researcherId: 'synthetic-researcher',
            fit: 'complementary',
            uncertainty: [
              'Fictional UI example; not research quality evidence',
            ],
          },
        ],
        verifiedOutcomes: 0,
      };
    },
    async scoutEvent(ctx, kind, input) {
      const event =
        kind === 'present'
          ? parseMemory(presentationSchema, input)
          : parseMemory(feedbackSchema, input);
      const run = runs.get(event.runId);
      if (
        !run ||
        run.owner !== ctx.actor.subject ||
        run.projectId !== event.projectId
      )
        throw new MemoryError('NOT_FOUND');
      const p = await backend.project(ctx, event.projectId);
      if (
        p.version !== event.expectedProjectVersion ||
        p.version !== run.version
      )
        throw new MemoryError('VERSION_CONFLICT');
      if (event.provenance !== 'synthetic_fixture')
        throw new MemoryError('INVALID_INPUT');
      if ('contentHash' in event) {
        if (
          event.contentHash !== run.hash ||
          event.recommendationIds.some((id) => id !== 'R-1')
        )
          throw new MemoryError('REVIEW_CONFLICT');
      } else if (
        exposures.get(event.exposureId) !== event.runId ||
        event.recommendationId !== 'R-1'
      )
        throw new MemoryError('REVIEW_CONFLICT');
      const key = ctx.actor.subject + ':' + event.eventId,
        hash = hashRecord({ kind, ...event });
      if (events.has(key) && events.get(key) !== hash)
        throw new MemoryError('REVIEW_CONFLICT');
      events.set(key, hash);
      if (kind === 'present') exposures.set(event.eventId, event.runId);
      return {
        eventId: event.eventId,
        recorded: true,
        mode: 'synthetic_fixture',
        durable: false,
        verifiedOutcomes: 0,
      };
    },
  };
  const app = Fastify({
    logger: false,
    bodyLimit: 524288,
    forceCloseConnections: true,
  });
  // Explicit disposable fixture only. Never registered by main or live composition.
  if (process.env.NODE_ENV === 'test')
    app.post('/fixture/reset', async (request, reply) => {
      if (request.headers.origin !== origin)
        return reply.code(403).send({ code: 'FORBIDDEN' });
      if (!z.strictObject({}).safeParse(request.body).success)
        return reply.code(400).send({ code: 'INVALID_INPUT' });
      await fixture.reset();
      connections.clear();
      for (const [owner, rows] of initialConnections)
        connections.set(owner, structuredClone(rows));
      sessions.clear();
      runs.clear();
      exposures.clear();
      events.clear();
      return { mode: 'fixture', reset: true };
    });
  app.post('/fixture/session', async (request, reply) => {
    if (request.headers.origin !== origin)
      return reply.code(403).send({ code: 'FORBIDDEN' });
    const result = z
      .strictObject({ user: z.enum(['alice', 'bob']) })
      .safeParse(request.body);
    if (!result.success) return reply.code(400).send({ code: 'INVALID_INPUT' });
    const id = randomBytes(32).toString('base64url'),
      session = {
        actor: { subject: users[result.data.user] },
        csrfToken: randomBytes(32).toString('base64url'),
        name:
          'Synthetic ' +
          result.data.user[0]!.toUpperCase() +
          result.data.user.slice(1),
        expiresAt: new Date(Date.now() + 1800000).toISOString(),
      };
    sessions.set(id, session);
    reply.header(
      'set-cookie',
      `rai_fixture=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800`,
    );
    return { mode: 'fixture' };
  });
  registerWorkspaceRoutes(app, backend, origin, assetsRoot);
  return { app, backend, fixture, sessions };
}
