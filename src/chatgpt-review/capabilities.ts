import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';

const claimsSchema = z.strictObject({
  audience: z.literal('rai-chatgpt-review-ui@1'),
  subject: z.uuid(),
  handle: z.string().regex(/^[a-f0-9]{48}$/u),
  version: z.int().nonnegative(),
  expiresAt: z.int().positive(),
});
export type UiCapabilityClaims = z.infer<typeof claimsSchema>;
export class UiCapabilityError extends Error {
  constructor(
    readonly code: 'UI_CAPABILITY_INVALID' | 'UI_CAPABILITY_EXPIRED',
  ) {
    super(code);
  }
}
export interface UiCapabilities {
  issue(actor: Actor, ref: { handle: string; version: number }): string;
  verify(
    actor: Actor,
    handle: string,
    capability: string,
    expectedVersion?: number,
  ): UiCapabilityClaims;
}

/** Stable signing keys are domain-separated from the application's encryption key ring. */
export function createUiCapabilities(options: {
  activeKeyId: string;
  keys: Readonly<Record<string, string>>;
  now?: () => number;
  lifetimeMs?: number;
}): UiCapabilities {
  const now = options.now ?? Date.now;
  const lifetimeMs = options.lifetimeMs ?? 20 * 60_000;
  const keys = new Map<string, Buffer>();
  if (
    !Number.isSafeInteger(lifetimeMs) ||
    lifetimeMs < 1 ||
    lifetimeMs > 30 * 60_000 ||
    Object.keys(options.keys).length > 4
  )
    throw Error('INVALID_UI_CAPABILITY_CONFIGURATION');
  for (const [id, encoded] of Object.entries(options.keys)) {
    const bytes = Buffer.from(encoded, 'base64');
    if (
      !/^[A-Za-z0-9_-]{1,64}$/u.test(id) ||
      bytes.byteLength !== 32 ||
      bytes.toString('base64') !== encoded
    )
      throw Error('INVALID_UI_CAPABILITY_CONFIGURATION');
    keys.set(
      id,
      createHmac('sha256', bytes)
        .update('RAi ChatGPT UI capability signing key @1')
        .digest(),
    );
  }
  if (!keys.has(options.activeKeyId))
    throw Error('INVALID_UI_CAPABILITY_CONFIGURATION');
  const signature = (id: string, body: string) =>
    createHmac('sha256', keys.get(id)!)
      .update(id + '.' + body)
      .digest();
  return {
    issue(actor, ref) {
      const claims = claimsSchema.parse({
        audience: 'rai-chatgpt-review-ui@1',
        subject: actor.subject,
        handle: ref.handle,
        version: ref.version,
        expiresAt: now() + lifetimeMs,
      });
      const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
      return (
        options.activeKeyId +
        '.' +
        body +
        '.' +
        signature(options.activeKeyId, body).toString('base64url')
      );
    },
    verify(actor, handle, capability, expectedVersion) {
      const invalid = () => {
        throw new UiCapabilityError('UI_CAPABILITY_INVALID');
      };
      if (typeof capability !== 'string' || capability.length > 2048)
        return invalid();
      const parts = capability.split('.');
      if (parts.length !== 3) return invalid();
      const [id, body, mac] = parts;
      if (
        !id ||
        !body ||
        !mac ||
        !keys.has(id) ||
        !/^[A-Za-z0-9_-]+$/u.test(body) ||
        !/^[A-Za-z0-9_-]+$/u.test(mac)
      )
        return invalid();
      const provided = Buffer.from(mac, 'base64url');
      const expected = signature(id, body);
      if (
        provided.byteLength !== expected.byteLength ||
        provided.toString('base64url') !== mac ||
        !timingSafeEqual(provided, expected)
      )
        return invalid();
      let value: unknown;
      try {
        const bytes = Buffer.from(body, 'base64url');
        if (bytes.toString('base64url') !== body) return invalid();
        value = JSON.parse(bytes.toString('utf8'));
      } catch {
        return invalid();
      }
      const claims = claimsSchema.safeParse(value);
      if (
        !claims.success ||
        claims.data.subject !== actor.subject ||
        claims.data.handle !== handle ||
        (expectedVersion !== undefined &&
          claims.data.version !== expectedVersion)
      )
        return invalid();
      if (claims.data.expiresAt <= now())
        throw new UiCapabilityError('UI_CAPABILITY_EXPIRED');
      return claims.data;
    },
  };
}
