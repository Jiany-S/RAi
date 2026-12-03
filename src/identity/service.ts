import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { IdentityProvider, IdentityStore } from './contracts.js';
import { validatedIdentity } from './contracts.js';
import type { SecretBox } from '../security/secret-box.js';
import { ApplicationError } from '../domain/errors.js';
import { projectLoginReturnPath } from './project-return.js';

export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
const handle = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const transaction = z.strictObject({
  state: handle,
  nonce: handle,
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  returnTo: projectLoginReturnPath.optional(),
});
export interface BrowserCredentials {
  session: unknown;
  csrf?: unknown;
  origin?: unknown;
  method: string;
}
export function createIdentityService(options: {
  store: IdentityStore;
  provider: IdentityProvider;
  box: SecretBox;
  origin: string;
  now?: () => Date;
}) {
  const { store, provider, box, origin } = options;
  const now = options.now ?? (() => new Date());
  const later = (ms: number) => new Date(now().getTime() + ms);
  return {
    sessionCookieName: origin.startsWith('https:')
      ? '__Host-rai_session'
      : 'rai_local_session',
    async begin(signup = false, returnTo?: string) {
      const cookie = secret(),
        state = secret(),
        nonce = secret();
      const { url, verifier } = await provider.begin({ state, nonce, signup });
      await store.saveLogin(
        digest(cookie),
        digest(state),
        box.seal('login:' + digest(cookie), {
          state,
          nonce,
          verifier,
          ...(returnTo === undefined
            ? {}
            : { returnTo: projectLoginReturnPath.parse(returnTo) }),
        }),
        later(300_000),
      );
      return { cookie, url };
    },
    async complete(cookie: unknown, callback: URL, previous: unknown) {
      try {
        const token = handle.parse(cookie),
          state = handle.parse(callback.searchParams.get('state'));
        const encrypted = await store.consumeLogin(
          digest(token),
          digest(state),
          now(),
        );
        if (!encrypted) throw new ApplicationError('UNAUTHORIZED');
        const { returnTo, ...checks } = transaction.parse(
          box.open('login:' + digest(token), encrypted),
        );
        const identity = validatedIdentity.parse(
          await provider.complete(callback, checks),
        );
        const actor = await store.resolveIdentity(identity);
        const session = secret(),
          csrf = secret();
        await store.createSession(
          digest(session),
          digest(csrf),
          actor,
          later(8 * 3600_000),
          later(30 * 60_000),
        );
        // A new login replaces the current browser session; callback replay is already consumed.
        if (typeof previous === 'string' && handle.safeParse(previous).success)
          await store.revokeSession(digest(previous));
        return { actor, session, csrf, returnTo };
      } catch {
        throw new ApplicationError('UNAUTHORIZED');
      }
    },
    async authenticate(input: BrowserCredentials) {
      const token = handle.safeParse(input.session);
      if (!token.success) throw new ApplicationError('UNAUTHORIZED');
      const session = await store.session(
        digest(token.data),
        now(),
        later(30 * 60_000),
      );
      if (!session) throw new ApplicationError('UNAUTHORIZED');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(input.method)) {
        const csrf = handle.safeParse(input.csrf);
        if (
          input.origin !== origin ||
          !csrf.success ||
          !timingSafeEqual(
            Buffer.from(digest(csrf.data)),
            Buffer.from(session.csrfDigest),
          )
        )
          throw new ApplicationError('FORBIDDEN');
      }
      return { subject: session.subject };
    },
    async sessionView(sessionInput: unknown, csrfInput: unknown) {
      const token = handle.safeParse(sessionInput),
        csrf = handle.safeParse(csrfInput);
      if (!token.success || !csrf.success) return undefined;
      const session = await store.session(
        digest(token.data),
        now(),
        later(30 * 60_000),
      );
      if (
        !session ||
        !timingSafeEqual(
          Buffer.from(digest(csrf.data)),
          Buffer.from(session.csrfDigest),
        )
      )
        return undefined;
      return {
        actor: { subject: session.subject },
        csrfToken: csrf.data,
        name: 'Researcher',
        expiresAt: session.expiresAt.toISOString(),
      };
    },
    async logout(input: BrowserCredentials) {
      await this.authenticate({ ...input, method: 'POST' });
      await store.revokeSession(digest(input.session as string));
      let redirect: string | undefined;
      try {
        redirect = await provider.logoutUrl();
      } catch {
        /* local session is already revoked */
      }
      return { redirect };
    },
  };
}
export type IdentityService = ReturnType<typeof createIdentityService>;
