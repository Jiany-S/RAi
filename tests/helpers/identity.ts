import { randomUUID } from 'node:crypto';
import type {
  IdentityStore,
  IdentityProvider,
} from '../../src/identity/contracts.js';
import type { Actor } from '../../src/domain/context.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { createIdentityService, secret } from '../../src/identity/service.js';

/** Explicit offline double, not evidence of real Auth0 authorization. */
export function identityHarness(origin = 'https://rai.example') {
  let time = new Date(),
    subject = 'auth0|alice';
  const users = new Map<string, Actor>(),
    disabled = new Set<string>();
  const sessions = new Map<
    string,
    { subject: string; csrfDigest: string; expires: Date; idle: Date }
  >();
  const flows = new Map<
    string,
    { state: string; encrypted: string; expires: Date }
  >();
  const provider: IdentityProvider = {
    async begin(input) {
      return {
        url: 'https://id.example/authorize?state=' + input.state,
        verifier: secret(),
      };
    },
    async complete(_url, checks) {
      if (!checks.nonce) throw Error('NO_NONCE');
      return { issuer: 'https://id.example/', subject };
    },
    async logoutUrl() {
      return 'https://id.example/logout';
    },
  };
  const store: IdentityStore = {
    async saveLogin(id, state, encrypted, expires) {
      flows.set(id, { state, encrypted, expires });
    },
    async consumeLogin(id, state, now) {
      const row = flows.get(id);
      if (!row || row.state !== state || row.expires <= now) return undefined;
      flows.delete(id);
      return row.encrypted;
    },
    async resolveIdentity(input) {
      const key = JSON.stringify(input);
      let actor = users.get(key);
      if (!actor) {
        actor = { subject: randomUUID() };
        users.set(key, actor);
      }
      if (disabled.has(actor.subject)) throw Error('DISABLED');
      return actor;
    },
    async createSession(id, csrfDigest, actor, expires, idle) {
      sessions.set(id, { ...actor, csrfDigest, expires, idle });
    },
    async session(id, now, idle) {
      const row = sessions.get(id);
      if (
        !row ||
        row.expires <= now ||
        row.idle <= now ||
        disabled.has(row.subject)
      )
        return undefined;
      row.idle = idle < row.expires ? idle : row.expires;
      return { ...row, expiresAt: row.expires };
    },
    async revokeSession(id) {
      sessions.delete(id);
    },
  };
  const box = createSecretBox('v1', {
    v1: Buffer.alloc(32, 1).toString('base64'),
  });
  const service = createIdentityService({
    provider,
    store,
    box,
    origin,
    now: () => time,
  });
  const login = async () => {
    const flow = await service.begin();
    return service.complete(
      flow.cookie,
      new URL(
        origin +
          '/auth/callback?state=' +
          new URL(flow.url).searchParams.get('state'),
      ),
      undefined,
    );
  };
  return {
    store,
    provider,
    service,
    box,
    login,
    sessions,
    disabled,
    setSubject: (value: string) => {
      subject = value;
    },
    advance: (ms: number) => {
      time = new Date(time.getTime() + ms);
    },
  };
}
