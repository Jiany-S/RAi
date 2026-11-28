import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import type { Actor } from '../domain/context.js';
import { McpAuthorizationError } from './authorization-error.js';
export { McpAuthorizationError } from './authorization-error.js';

/** Shared with the durable revocation fence; changing one changes both. */
export const MCP_CLOCK_TOLERANCE_SECONDS = 5;
export type McpScope = 'rai:read' | 'rai:write';
export interface McpAuthorizationStore {
  authorize(
    identity: { issuer: string; subject: string },
    clientId: string,
    issuedAt: Date,
  ): Promise<Actor | undefined>;
  list(
    actor: Actor,
  ): Promise<{ clientId: string; enabled: boolean; notBefore: string }[]>;
  setEnabled(actor: Actor, clientId: string, enabled: boolean): Promise<void>;
}
export function createMcpAuthorization(options: {
  issuer: string;
  resource: string;
  clientIds: readonly string[];
  store: McpAuthorizationStore;
  key?: JWTVerifyGetKey;
  now?: () => Date;
}) {
  const resource = new URL(options.resource),
    issuer = new URL(options.issuer);
  if (
    resource.protocol !== 'https:' ||
    options.resource !== resource.origin + '/mcp' ||
    issuer.protocol !== 'https:' ||
    options.issuer !== issuer.origin + '/' ||
    options.clientIds.length === 0
  )
    throw Error('INVALID_MCP_CONFIGURATION');
  const metadataUrl =
    resource.origin + '/.well-known/oauth-protected-resource/mcp';
  const challenge = (
    scope: McpScope = 'rai:read',
    error?: 'invalid_token' | 'insufficient_scope',
  ) =>
    `Bearer resource_metadata="${metadataUrl}", scope="${scope}"${error ? `, error="${error}"` : ''}`;
  const key =
    options.key ??
    createRemoteJWKSet(new URL('.well-known/jwks.json', issuer), {
      timeoutDuration: 5000,
      cooldownDuration: 30000,
    });
  const now = options.now ?? (() => new Date());
  return {
    resource: options.resource,
    issuer: options.issuer,
    clientIds: options.clientIds,
    store: options.store,
    challenge,
    metadata: {
      resource: options.resource,
      authorization_servers: [options.issuer],
      scopes_supported: ['rai:read', 'rai:write'],
      bearer_methods_supported: ['header'],
      resource_documentation: resource.origin + '/mcp-info',
    },
    async authenticate(
      header: unknown,
      scope: McpScope = 'rai:read',
    ): Promise<Actor> {
      if (
        typeof header !== 'string' ||
        header.length > 17000 ||
        !/^Bearer [A-Za-z0-9._~-]+$/i.test(header)
      )
        throw new McpAuthorizationError(401, challenge(scope));
      const token = header.slice(7);
      let subject: string, clientId: string, issuedAt: Date, scopes: string[];
      try {
        const currentDate = now();
        const { payload } = await jwtVerify(token, key, {
          issuer: options.issuer,
          audience: options.resource,
          algorithms: ['RS256'],
          requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat'],
          currentDate,
          maxTokenAge: '15 minutes',
          clockTolerance: MCP_CLOCK_TOLERANCE_SECONDS,
        });
        const client = payload.azp ?? payload.client_id;
        if (
          typeof payload.sub !== 'string' ||
          !payload.sub ||
          payload.sub.length > 512 ||
          payload.sub.endsWith('@clients') ||
          payload.gty === 'client-credentials' ||
          payload.nonce !== undefined ||
          typeof client !== 'string' ||
          !options.clientIds.includes(client) ||
          (payload.azp !== undefined &&
            payload.client_id !== undefined &&
            payload.azp !== payload.client_id) ||
          typeof payload.iat !== 'number' ||
          typeof payload.exp !== 'number' ||
          !Number.isInteger(payload.iat) ||
          !Number.isInteger(payload.exp) ||
          payload.exp <= currentDate.getTime() / 1000 ||
          payload.exp - payload.iat > 900 ||
          typeof payload.scope !== 'string' ||
          payload.scope.length > 4096
        )
          throw Error('INVALID_TOKEN');
        subject = payload.sub;
        clientId = client;
        issuedAt = new Date(payload.iat * 1000);
        scopes = payload.scope.split(' ');
      } catch {
        throw new McpAuthorizationError(401, challenge(scope, 'invalid_token'));
      }
      if (!scopes.includes(scope))
        throw new McpAuthorizationError(
          403,
          challenge(scope, 'insufficient_scope'),
        );
      const actor = await options.store.authorize(
        { issuer: options.issuer, subject },
        clientId,
        issuedAt,
      );
      if (!actor)
        throw new McpAuthorizationError(401, challenge(scope, 'invalid_token'));
      return actor;
    },
  };
}
export type McpAuthorization = ReturnType<typeof createMcpAuthorization>;
