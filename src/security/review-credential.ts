import type { Actor } from '../domain/context.js';
import { createAuthenticator } from './auth.js';
import type { Config } from './config.js';

/** Safe operator-facing failure: names the variable, never a credential value. */
export class ReviewCredentialError extends Error {
  constructor(
    readonly code:
      'REVIEW_CREDENTIAL_REQUIRED' | 'REVIEW_CREDENTIAL_NOT_SEPARATE',
    message: string,
  ) {
    super(message);
    this.name = 'ReviewCredentialError';
  }
}

/**
 * The review command authenticates only with RAI_REVIEW_TOKEN, which must differ from the token
 * an agent process (MCP or REST client) uses. Config validation already guarantees that the token,
 * when present, maps to a configured subject.
 */
export function resolveReviewActor(
  config: Pick<
    Config,
    'RAI_AUTH_TOKENS' | 'RAI_MCP_TOKEN' | 'RAI_REVIEW_TOKEN'
  >,
): Actor {
  const token = config.RAI_REVIEW_TOKEN;
  if (!token)
    throw new ReviewCredentialError(
      'REVIEW_CREDENTIAL_REQUIRED',
      'RAI_REVIEW_TOKEN is required for human review.',
    );
  if (token === config.RAI_MCP_TOKEN)
    throw new ReviewCredentialError(
      'REVIEW_CREDENTIAL_NOT_SEPARATE',
      'RAI_REVIEW_TOKEN must differ from RAI_MCP_TOKEN.',
    );
  return createAuthenticator(config.RAI_AUTH_TOKENS ?? []).authenticate(
    'Bearer ' + token,
  );
}
