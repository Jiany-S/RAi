import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import type { JWTPayload } from 'jose';
import { createMcpAuthorization } from '../../src/mcp/oauth.js';
import type { McpAuthorizationStore } from '../../src/mcp/oauth.js';
import { alice, bob } from './platform.js';

/** Synthetic issuer and account store. Signature validation is real; no provider connection. */
export async function mcpOAuthHarness() {
  const keys = await generateKeyPair('RS256');
  const disabled = new Set<string>(),
    revoked = new Set<string>();
  const store: McpAuthorizationStore = {
    async authorize(identity, clientId) {
      const actor =
        identity.subject === 'auth0|alice'
          ? alice
          : identity.subject === 'auth0|bob'
            ? bob
            : undefined;
      return actor &&
        !disabled.has(actor.subject) &&
        !revoked.has(actor.subject + clientId)
        ? actor
        : undefined;
    },
    async list() {
      return [];
    },
    async setEnabled(actor, clientId, enabled) {
      if (enabled) revoked.delete(actor.subject + clientId);
      else revoked.add(actor.subject + clientId);
    },
  };
  const authorization = createMcpAuthorization({
    issuer: 'https://issuer.example/',
    resource: 'https://rai.example/mcp',
    clientIds: ['mcp-test'],
    store,
    key: createLocalJWKSet({
      keys: [
        {
          ...(await exportJWK(keys.publicKey)),
          kid: 'synthetic',
          alg: 'RS256',
        },
      ],
    }),
  });
  const token = async (claims: JWTPayload = {}) => {
    const time = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: 'https://issuer.example/',
      aud: 'https://rai.example/mcp',
      sub: 'auth0|alice',
      azp: 'mcp-test',
      iat: time,
      exp: time + 300,
      scope: 'rai:read rai:write',
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'synthetic' })
      .sign(keys.privateKey);
  };
  return { authorization, token, store, disabled, revoked };
}
