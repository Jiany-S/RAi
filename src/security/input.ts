import { z } from 'zod';

export interface UntrustedInput {
  readonly trust: 'untrusted';
  readonly text: string;
  readonly source: string;
}

/** Validation establishes shape, not authority. External content stays untrusted. */
export function externalText(text: string, source: string): UntrustedInput {
  return Object.freeze({
    trust: 'untrusted' as const,
    text: z.string().max(100_000).parse(text),
    source: z.string().min(1).max(256).parse(source),
  });
}

export interface TrustedInput<T> {
  readonly trust: 'trusted';
  readonly value: T;
}

/** Only call for application-controlled settings, after authenticating human intent.
 * Never use this to promote an email, abstract, document, or model output.
 * External text is data: it cannot set policy, expand tools, or authorize actions.
 * These types are a developer convention, not a complete injection defense.
 */
export function trustedSetting<T>(value: T): TrustedInput<T> {
  return Object.freeze({ trust: 'trusted' as const, value });
}
