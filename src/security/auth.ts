import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { ApplicationError } from '../domain/errors.js';

export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,256}$/);
export const credentialsSchema = z
  .array(
    z.strictObject({
      subject: z.uuid(),
      token: tokenSchema,
    }),
  )
  .min(1)
  .max(20)
  .refine(
    (values) => new Set(values.map((v) => v.token)).size === values.length,
  );
export type Credential = z.infer<typeof credentialsSchema>[number];
export interface Authenticator {
  authenticate(authorization: unknown): Actor;
}
/** Local per-user credentials, not institutional OAuth. Never accept subject from request input. */
export function createAuthenticator(
  credentials: readonly Credential[],
): Authenticator {
  const entries = credentials.map((c) => ({
    subject: c.subject,
    digest: createHash('sha256').update(c.token).digest(),
  }));
  return {
    authenticate(authorization: unknown): Actor {
      if (
        typeof authorization !== 'string' ||
        !/^Bearer [A-Za-z0-9_-]{32,256}$/.test(authorization)
      ) {
        throw new ApplicationError('UNAUTHORIZED');
      }
      const digest = createHash('sha256')
        .update(authorization.slice(7))
        .digest();
      const match = entries.find((entry) =>
        timingSafeEqual(entry.digest, digest),
      );
      if (!match) throw new ApplicationError('UNAUTHORIZED');
      return { subject: match.subject };
    },
  };
}
