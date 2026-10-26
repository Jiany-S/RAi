import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  credentialSchema,
  grantSchema,
  providerSchema,
  scopesSchema,
} from './contracts.js';
import type {
  ConnectionAdapter,
  ConnectionRecord,
  ConnectionStore,
  Credentials,
  Provider,
} from './contracts.js';
import type { Actor } from '../domain/context.js';
import type { SecretBox } from '../security/secret-box.js';
import { ApplicationError } from '../domain/errors.js';
import { digest, secret } from '../identity/service.js';

export interface RegisteredConnectionAdapter {
  adapter: ConnectionAdapter;
  allowedScopes: ReadonlySet<string>;
  authorizationOrigin: string;
}
const context = (row: ConnectionRecord) =>
  JSON.stringify(['connection', row.ownerId, row.id, row.provider]);
const safe = (row: ConnectionRecord, now: Date) => ({
  id: row.id,
  provider: row.provider,
  accountId: row.accountId,
  scopes: row.scopes,
  status:
    row.status === 'active' && row.expiresAt && row.expiresAt <= now
      ? 'expired'
      : row.status,
  revision: row.revision,
  epoch: row.epoch,
  expiresAt: row.expiresAt?.toISOString() ?? null,
  consentVersion: row.consentVersion,
  consentAt: row.consentAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  localAccessEnabled:
    row.status === 'active' && (!row.expiresAt || row.expiresAt > now),
  providerRevocation: row.revokePending ? 'pending' : 'not_attested',
});
export function createConnectionService(options: {
  store: ConnectionStore;
  box: SecretBox;
  origin: string;
  adapters: Partial<Record<Provider, RegisteredConnectionAdapter>>;
  now?: () => Date;
}) {
  const { store, box, origin, adapters } = options,
    now = options.now ?? (() => new Date());
  const own = async (actor: Actor, id: unknown) => {
    const parsed = z.uuid().safeParse(id);
    if (!parsed.success) throw new ApplicationError('CONNECTION_NOT_FOUND');
    const row = await store.get(actor.subject, parsed.data);
    if (!row) throw new ApplicationError('CONNECTION_NOT_FOUND');
    return row;
  };
  const registered = (provider: Provider) => {
    const result = adapters[provider];
    if (!result) throw new ApplicationError('WORKFLOW_UNAVAILABLE');
    return result;
  };
  const checkScopes = (provider: Provider, scopes: string[]) => {
    const parsed = scopesSchema.parse(scopes),
      config = registered(provider);
    if (parsed.some((s) => !config.allowedScopes.has(s)))
      throw new ApplicationError('FORBIDDEN');
    return parsed;
  };
  const bounded = <T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([
      run(controller.signal),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new ApplicationError('OPERATION_TIMEOUT'));
        }, 10_000);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  const service = {
    async list(actor: Actor, after?: string) {
      if (after) z.uuid().parse(after);
      return (await store.list(actor.subject, after)).map((r) =>
        safe(r, now()),
      );
    },
    async get(actor: Actor, id: unknown) {
      return safe(await own(actor, id), now());
    },
    async begin(actor: Actor, session: string, input: unknown) {
      const data = z
        .strictObject({
          provider: providerSchema,
          consentVersion: z.literal('research-connections-v1'),
          connectionId: z.uuid().optional(),
        })
        .parse(input);
      const config = registered(data.provider);
      let row: ConnectionRecord;
      if (data.connectionId) {
        row = await own(actor, data.connectionId);
        if (row.provider !== data.provider || row.status === 'revoking')
          throw new ApplicationError('CONNECTION_CONFLICT');
      } else {
        row = {
          id: randomUUID(),
          ownerId: actor.subject,
          provider: data.provider,
          accountId: null,
          scopes: [],
          status: 'pending',
          revision: 1,
          epoch: 1,
          encrypted: null,
          expiresAt: null,
          consentVersion: data.consentVersion,
          consentAt: now(),
          leaseId: null,
          leaseUntil: null,
          revokePending: false,
          updatedAt: now(),
        };
        await store.create(row);
      }
      const state = secret(),
        verifier = secret();
      const url = new URL(
        await bounded((signal) =>
          config.adapter.begin({ state, verifier }, signal),
        ),
      );
      if (
        url.origin !== config.authorizationOrigin ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password
      )
        throw new ApplicationError('PROVIDER_UNAVAILABLE');
      await store.saveTransaction({
        digest: digest(state),
        ownerId: actor.subject,
        connectionId: row.id,
        sessionDigest: digest(session),
        revision: row.revision,
        epoch: row.epoch,
        encrypted: box.seal('connection-flow:' + digest(state), {
          state,
          verifier,
        }),
        expiresAt: new Date(now().getTime() + 300_000),
      });
      return { connectionId: row.id, authorizationUrl: url.href };
    },
    async complete(
      actor: Actor,
      session: string,
      provider: Provider,
      callback: URL,
    ) {
      if (
        callback.origin !== origin ||
        callback.pathname !== '/v1/connections/callback/' + provider ||
        callback.searchParams.getAll('state').length !== 1
      )
        throw new ApplicationError('FORBIDDEN');
      const state = z
        .string()
        .regex(/^[A-Za-z0-9_-]{43}$/)
        .parse(callback.searchParams.get('state'));
      const transaction = await store.consumeTransaction(
        actor.subject,
        digest(session),
        digest(state),
        now(),
      );
      if (!transaction) throw new ApplicationError('UNAUTHORIZED');
      const row = await own(actor, transaction.connectionId);
      if (
        row.provider !== provider ||
        row.revision !== transaction.revision ||
        row.epoch !== transaction.epoch
      )
        throw new ApplicationError('CONNECTION_CONFLICT');
      const checks = z
        .strictObject({
          state: z.literal(state),
          verifier: z.string().min(43).max(128),
        })
        .parse(
          box.open('connection-flow:' + digest(state), transaction.encrypted),
        );
      const grant = grantSchema.parse(
        await bounded((signal) =>
          registered(provider).adapter.complete(callback, checks, signal),
        ),
      );
      try {
        checkScopes(provider, grant.scopes);
        if (grant.expiresAt && new Date(grant.expiresAt) <= now())
          throw new ApplicationError('PROVIDER_UNAVAILABLE');
        if (row.accountId && row.accountId !== grant.accountId)
          throw new ApplicationError('CONNECTION_CONFLICT');
        if (
          !(await store.activate(
            actor.subject,
            row.id,
            row.revision,
            row.epoch,
            grant,
            box.seal(context(row), grant.credentials),
            'research-connections-v1',
            now(),
          ))
        ) {
          throw new ApplicationError('CONNECTION_CONFLICT');
        }
      } catch (error) {
        try {
          await bounded((signal) =>
            registered(provider).adapter.revoke(grant.credentials, signal),
          );
        } catch {
          /* no unsanitized provider error */
        }
        throw error instanceof ApplicationError
          ? error
          : new ApplicationError('CONNECTION_CONFLICT');
      }
      return service.get(actor, row.id);
    },
    /** Server-only method. Never mount credentials as REST/MCP output or pass them to models. */
    async credential(
      actor: Actor,
      id: unknown,
    ): Promise<{ credentials: Credentials; epoch: number }> {
      let row = await own(actor, id);
      if (row.status !== 'active' || !row.encrypted)
        throw new ApplicationError('CREDENTIAL_UNAVAILABLE');
      if (
        row.expiresAt &&
        row.expiresAt.getTime() <= now().getTime() + 30_000
      ) {
        const lease = randomUUID();
        if (
          !(await store.claimRefresh(
            actor.subject,
            row.id,
            row.revision,
            row.epoch,
            lease,
            now(),
          ))
        )
          throw new ApplicationError('CONNECTION_CONFLICT');
        try {
          const previous = credentialSchema.parse(
            box.open(context(row), row.encrypted),
          );
          const refreshed = await bounded((signal) =>
            registered(row.provider).adapter.refresh(previous, signal),
          );
          const credentials = credentialSchema.parse({
            ...refreshed.credentials,
            ...(!refreshed.credentials.refreshToken && previous.refreshToken
              ? { refreshToken: previous.refreshToken }
              : {}),
          });
          const scopes = checkScopes(
            row.provider,
            refreshed.scopes ?? row.scopes,
          );
          const expiry = refreshed.expiresAt
            ? new Date(z.iso.datetime().parse(refreshed.expiresAt))
            : null;
          if (expiry && expiry <= now())
            throw new ApplicationError('CREDENTIAL_UNAVAILABLE');
          if (
            !(await store.finishRefresh(
              actor.subject,
              row.id,
              row.revision,
              row.epoch,
              lease,
              {
                encrypted: box.seal(context(row), credentials),
                expiresAt: expiry,
                scopes,
              },
              now(),
            ))
          )
            throw new ApplicationError('CONNECTION_CONFLICT');
        } catch (error) {
          await store.finishRefresh(
            actor.subject,
            row.id,
            row.revision,
            row.epoch,
            lease,
            null,
            now(),
          );
          if (
            error instanceof ApplicationError &&
            error.code === 'CONNECTION_CONFLICT'
          )
            throw error;
          throw new ApplicationError('CREDENTIAL_UNAVAILABLE');
        }
      }
      row = await own(actor, row.id);
      if (
        row.status !== 'active' ||
        !row.encrypted ||
        (row.expiresAt && row.expiresAt <= now())
      )
        throw new ApplicationError('CREDENTIAL_UNAVAILABLE');
      return {
        credentials: credentialSchema.parse(
          box.open(context(row), row.encrypted),
        ),
        epoch: row.epoch,
      };
    },
    async assertEpoch(actor: Actor, id: string, epoch: number) {
      const row = await own(actor, id);
      if (row.status !== 'active' || row.epoch !== epoch)
        throw new ApplicationError('CONNECTION_CONFLICT');
    },
    async disconnect(actor: Actor, id: unknown) {
      const current = await own(actor, id);
      const row = await store.disconnect(actor.subject, current.id, now());
      if (!row) throw new ApplicationError('CONNECTION_NOT_FOUND');
      let providerRevocation:
        'revoked' | 'manual_required' | 'pending' | 'not_attested' =
        row.revokePending ? 'pending' : 'not_attested';
      if (row.status === 'revoking' && row.encrypted) {
        try {
          providerRevocation = await bounded((signal) =>
            registered(row.provider).adapter.revoke(
              credentialSchema.parse(box.open(context(row), row.encrypted!)),
              signal,
            ),
          );
          await store.finishRevoke(
            actor.subject,
            row.id,
            row.revision,
            row.epoch,
            now(),
          );
        } catch {
          /* local access is already disabled; encrypted revoke-only retry material is retained */
        }
      }
      return { ...(await service.get(actor, row.id)), providerRevocation };
    },
    async rotate(actor: Actor, id: unknown) {
      const row = await own(actor, id);
      if (
        !row.encrypted ||
        !(await store.rotate(
          actor.subject,
          row.id,
          row.revision,
          row.epoch,
          box.rotate(context(row), row.encrypted),
        ))
      )
        throw new ApplicationError('CONNECTION_CONFLICT');
      return service.get(actor, row.id);
    },
    async remove(actor: Actor, id: unknown) {
      const row = await own(actor, id);
      if (!(await store.remove(actor.subject, row.id)))
        throw new ApplicationError('CONNECTION_CONFLICT');
      return { deleted: true };
    },
  };
  return service;
}
export type ConnectionService = ReturnType<typeof createConnectionService>;
