import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import type { Actor } from '../domain/context.js';
import type { Config } from './config.js';

export type ReviewCredentialErrorCode =
  | 'REVIEW_CREDENTIAL_REQUIRED'
  | 'REVIEW_CREDENTIAL_NOT_SEPARATE'
  | 'REVIEW_CREDENTIAL_INVALID'
  | 'REVIEW_CREDENTIAL_NOT_ALLOWED';

/** Safe operator-facing failure: names the variable, never a credential value. */
export class ReviewCredentialError extends Error {
  constructor(
    readonly code: ReviewCredentialErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ReviewCredentialError';
  }
}

/**
 * REST and MCP servers never need the human review secret. Refusing to start when it is in their
 * environment keeps it out of any process an agent can reach. The matching SHA-256 and the subject
 * are not secret and may be present. Only the variable name appears in the message.
 */
export function assertNoReviewCredential(
  env: Record<string, string | undefined>,
): void {
  if ((env.RAI_REVIEW_TOKEN ?? '').trim() !== '')
    throw new ReviewCredentialError(
      'REVIEW_CREDENTIAL_NOT_ALLOWED',
      'RAI_REVIEW_TOKEN must not be set for the REST or MCP server. ' +
        'Keep it only in the separate .env.review file; see docs/history/platform/workflow-review.md ' +
        '("Review credential setup and migration").',
    );
}

/** Values from the separate review file, or nothing when it does not exist. Never logged. */
export function readReviewEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const parsed = parseEnv(readFileSync(path, 'utf8'));
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

/**
 * The review command authenticates with the secret RAI_REVIEW_TOKEN from .env.review, verified
 * against RAI_REVIEW_TOKEN_SHA256 (which servers may hold but cannot invert) for RAI_REVIEW_SUBJECT.
 * The token must also differ from every server credential.
 */
export function resolveReviewActor(
  config: Pick<
    Config,
    | 'RAI_AUTH_TOKENS'
    | 'RAI_MCP_TOKEN'
    | 'RAI_REVIEW_TOKEN'
    | 'RAI_REVIEW_TOKEN_SHA256'
    | 'RAI_REVIEW_SUBJECT'
  >,
): Actor {
  const token = config.RAI_REVIEW_TOKEN;
  const expected = config.RAI_REVIEW_TOKEN_SHA256;
  const subject = config.RAI_REVIEW_SUBJECT;
  if (!token || !expected || !subject)
    throw new ReviewCredentialError(
      'REVIEW_CREDENTIAL_REQUIRED',
      'RAI_REVIEW_TOKEN (.env.review), RAI_REVIEW_TOKEN_SHA256 and RAI_REVIEW_SUBJECT (.env) are all ' +
        'required for human review; pnpm auth:init creates them.',
    );
  if (
    token === config.RAI_MCP_TOKEN ||
    (config.RAI_AUTH_TOKENS ?? []).some((entry) => entry.token === token)
  )
    throw new ReviewCredentialError(
      'REVIEW_CREDENTIAL_NOT_SEPARATE',
      'RAI_REVIEW_TOKEN must differ from every server credential in RAI_AUTH_TOKENS and RAI_MCP_TOKEN.',
    );
  const actual = createHash('sha256').update(token).digest();
  const wanted = Buffer.from(expected, 'hex');
  if (wanted.length !== actual.length || !timingSafeEqual(actual, wanted))
    throw new ReviewCredentialError(
      'REVIEW_CREDENTIAL_INVALID',
      'RAI_REVIEW_TOKEN does not match RAI_REVIEW_TOKEN_SHA256.',
    );
  return { subject };
}
