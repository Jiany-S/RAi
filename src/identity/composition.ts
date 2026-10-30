import { z } from 'zod';
import type { createDatabase } from '../db/client.js';
import type { Config } from '../security/config.js';
import { createSecretBox } from '../security/secret-box.js';
import { createIdentityStore } from '../db/repositories/identity.js';
import { createIdentityService } from './service.js';
import { createOidcProvider } from './oidc.js';
import { createConnectionStore } from '../db/repositories/connections.js';
import { createConnectionService } from '../connections/service.js';
import { createMcpAuthorization } from '../mcp/oauth.js';
import { createMcpAuthorizationStore } from '../db/repositories/mcp-authorizations.js';

export function composeHosted(
  database: ReturnType<typeof createDatabase>,
  config: Config,
) {
  if (config.RAI_AUTH_MODE !== 'oidc') return undefined;
  const box = createSecretBox(
    config.RAI_ACTIVE_KEY_ID!,
    z
      .record(z.string(), z.string())
      .parse(JSON.parse(config.RAI_ENCRYPTION_KEYS!)),
  );
  const origin = config.RAI_PUBLIC_ORIGIN!;
  return {
    origin,
    trustProxyHops: config.RAI_TRUST_PROXY_HOPS,
    mcp: config.RAI_MCP_ENABLED
      ? createMcpAuthorization({
          issuer: config.RAI_OIDC_ISSUER!,
          resource: origin + '/mcp',
          clientIds: z
            .array(z.string())
            .parse(JSON.parse(config.RAI_MCP_CLIENT_IDS!)),
          store: createMcpAuthorizationStore(database.db),
        })
      : undefined,
    identity: createIdentityService({
      store: createIdentityStore(database.db),
      box,
      origin,
      provider: createOidcProvider({
        issuer: config.RAI_OIDC_ISSUER!,
        clientId: config.RAI_OIDC_CLIENT_ID!,
        clientSecret: config.RAI_OIDC_CLIENT_SECRET!,
        origin,
      }),
    }),
    // Provider adapters land in #43–45. Empty registry never manufactures a successful connection.
    connections: createConnectionService({
      store: createConnectionStore(database.db),
      box,
      origin,
      adapters: {},
    }),
  };
}
