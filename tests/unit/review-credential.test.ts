import { expect, it } from 'vitest';
import { loadConfig, ConfigurationError } from '../../src/security/config.js';
import {
  ReviewCredentialError,
  resolveReviewActor,
} from '../../src/security/review-credential.js';
import { alice, aliceToken, bob, bobToken } from '../helpers/platform.js';

const reviewToken = 'r'.repeat(43);
const base = {
  DATABASE_URL: 'postgresql://localhost/rai',
  RAI_AUTH_TOKENS: JSON.stringify([
    { ...alice, token: aliceToken },
    { ...alice, token: reviewToken },
    { ...bob, token: bobToken },
  ]),
};

it('fails clearly when RAI_REVIEW_TOKEN is missing, even if an MCP token is set', () => {
  const config = loadConfig({ ...base, RAI_MCP_TOKEN: aliceToken });
  expect(() => resolveReviewActor(config)).toThrowError(ReviewCredentialError);
  expect(() => resolveReviewActor(config)).toThrowError(
    expect.objectContaining({ code: 'REVIEW_CREDENTIAL_REQUIRED' }),
  );
});

it('fails clearly when the review token equals the MCP token', () => {
  const config = loadConfig({
    ...base,
    RAI_MCP_TOKEN: aliceToken,
    RAI_REVIEW_TOKEN: aliceToken,
  });
  expect(() => resolveReviewActor(config)).toThrowError(
    expect.objectContaining({ code: 'REVIEW_CREDENTIAL_NOT_SEPARATE' }),
  );
});

it('resolves the subject for a valid, separate review token', () => {
  const config = loadConfig({
    ...base,
    RAI_MCP_TOKEN: aliceToken,
    RAI_REVIEW_TOKEN: reviewToken,
  });
  expect(resolveReviewActor(config)).toEqual({ subject: alice.subject });
});

it('does not use the MCP token as a fallback when the review token is unset', () => {
  const config = loadConfig({ ...base, RAI_MCP_TOKEN: bobToken });
  expect(() => resolveReviewActor(config)).toThrowError(
    expect.objectContaining({ code: 'REVIEW_CREDENTIAL_REQUIRED' }),
  );
});

it('never includes a credential value in the error', () => {
  for (const env of [
    { RAI_MCP_TOKEN: aliceToken },
    { RAI_MCP_TOKEN: aliceToken, RAI_REVIEW_TOKEN: aliceToken },
  ]) {
    try {
      resolveReviewActor(loadConfig({ ...base, ...env }));
    } catch (error) {
      const text = JSON.stringify(error) + String(error);
      expect(text).not.toContain(aliceToken);
      expect(text).not.toContain(reviewToken);
    }
  }
});

it('rejects a malformed or unconfigured RAI_REVIEW_TOKEN at startup without echoing it', () => {
  for (const value of ['short', 'z'.repeat(43)]) {
    expect(() => loadConfig({ ...base, RAI_REVIEW_TOKEN: value })).toThrow(
      ConfigurationError,
    );
    try {
      loadConfig({ ...base, RAI_REVIEW_TOKEN: value });
    } catch (error) {
      expect(String(error)).not.toContain(value);
      expect(String(error)).toContain('RAI_REVIEW_TOKEN');
    }
  }
});

it('treats an empty RAI_REVIEW_TOKEN as unset', () => {
  expect(
    loadConfig({ ...base, RAI_REVIEW_TOKEN: '' }).RAI_REVIEW_TOKEN,
  ).toBeUndefined();
});
