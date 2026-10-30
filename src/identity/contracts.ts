import { z } from 'zod';
import type { Actor } from '../domain/context.js';

export const validatedIdentity = z.strictObject({
  issuer: z.url().max(2048),
  subject: z.string().min(1).max(512),
});
export type ValidatedIdentity = z.infer<typeof validatedIdentity>;
export interface IdentityProvider {
  begin(input: {
    state: string;
    nonce: string;
    signup: boolean;
  }): Promise<{ url: string; verifier: string }>;
  complete(
    callback: URL,
    checks: { state: string; nonce: string; verifier: string },
  ): Promise<ValidatedIdentity>;
  logoutUrl(): Promise<string | undefined>;
}
export interface SessionRecord {
  subject: string;
  csrfDigest: string;
  expiresAt: Date;
}
export interface IdentityStore {
  saveLogin(
    digest: string,
    stateDigest: string,
    encrypted: string,
    expires: Date,
  ): Promise<void>;
  consumeLogin(
    digest: string,
    stateDigest: string,
    now: Date,
  ): Promise<string | undefined>;
  resolveIdentity(identity: ValidatedIdentity): Promise<Actor>;
  createSession(
    digest: string,
    csrfDigest: string,
    actor: Actor,
    expires: Date,
    idle: Date,
  ): Promise<void>;
  session(
    digest: string,
    now: Date,
    idle: Date,
  ): Promise<SessionRecord | undefined>;
  revokeSession(digest: string): Promise<void>;
}
