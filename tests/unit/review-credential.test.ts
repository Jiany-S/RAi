import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { loadConfig, ConfigurationError } from '../../src/security/config.js';
import {
  ReviewCredentialError,
  assertNoReviewCredential,
  resolveReviewActor,
} from '../../src/security/review-credential.js';
import { alice, aliceToken, bob, bobToken } from '../helpers/platform.js';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const reviewToken = 'r'.repeat(43);
const base = {
  DATABASE_URL: 'postgresql://localhost/rai',
  RAI_AUTH_TOKENS: JSON.stringify([
    { ...alice, token: aliceToken },
    { ...bob, token: bobToken },
  ]),
  RAI_MCP_TOKEN: aliceToken,
};
const valid = {
  RAI_REVIEW_TOKEN: reviewToken,
  RAI_REVIEW_TOKEN_SHA256: sha256(reviewToken),
  RAI_REVIEW_SUBJECT: alice.subject,
};
const resolveWith = (extra: Record<string, string>) =>
  resolveReviewActor(loadConfig({ ...base, ...extra }));
const codeOf = (action: () => unknown) => {
  try {
    action();
  } catch (error) {
    return (error as ReviewCredentialError).code;
  }
  return undefined;
};

it('resolves the subject for a valid token that matches its hash', () => {
  expect(resolveWith(valid)).toEqual({ subject: alice.subject });
});

it('rejects a wrong token for the correct hash and subject as REVIEW_CREDENTIAL_INVALID', () => {
  expect(
    codeOf(() => resolveWith({ ...valid, RAI_REVIEW_TOKEN: 'x'.repeat(43) })),
  ).toBe('REVIEW_CREDENTIAL_INVALID');
});

it('rejects a token that does not match a hash for a different token', () => {
  expect(
    codeOf(() =>
      resolveWith({
        ...valid,
        RAI_REVIEW_TOKEN_SHA256: sha256('another-secret'),
      }),
    ),
  ).toBe('REVIEW_CREDENTIAL_INVALID');
});

it('does not authenticate from the subject and a well-formed token alone', () => {
  // The earlier design accepted any 43-character string plus the subject; the hash must now match.
  expect(
    codeOf(() =>
      resolveWith({
        RAI_REVIEW_TOKEN: 'a-well-formed-but-unregistered-token-123',
        RAI_REVIEW_TOKEN_SHA256: sha256(reviewToken),
        RAI_REVIEW_SUBJECT: alice.subject,
      }),
    ),
  ).toBe('REVIEW_CREDENTIAL_INVALID');
});

it.each(['RAI_REVIEW_TOKEN', 'RAI_REVIEW_TOKEN_SHA256', 'RAI_REVIEW_SUBJECT'])(
  'rejects a missing %s as REVIEW_CREDENTIAL_REQUIRED',
  (name) => {
    const partial: Record<string, string> = { ...valid };
    delete partial[name];
    expect(codeOf(() => resolveWith(partial))).toBe(
      'REVIEW_CREDENTIAL_REQUIRED',
    );
  },
);

it('rejects everything missing, even with an MCP token configured', () => {
  expect(codeOf(() => resolveWith({}))).toBe('REVIEW_CREDENTIAL_REQUIRED');
});

it.each([
  ['the MCP token', aliceToken],
  ['another configured server credential', bobToken],
])(
  'rejects a review token equal to %s, even with a matching hash',
  (_name, token) => {
    expect(
      codeOf(() =>
        resolveWith({
          RAI_REVIEW_TOKEN: token,
          RAI_REVIEW_TOKEN_SHA256: sha256(token),
          RAI_REVIEW_SUBJECT: alice.subject,
        }),
      ),
    ).toBe('REVIEW_CREDENTIAL_NOT_SEPARATE');
  },
);

it('rejects an unknown subject and malformed hash or token at load time without echoing them', () => {
  for (const env of [
    { RAI_REVIEW_SUBJECT: '99999999-9999-4999-8999-999999999999' },
    { RAI_REVIEW_SUBJECT: 'not-a-uuid' },
    { RAI_REVIEW_TOKEN_SHA256: 'ABC' },
    { RAI_REVIEW_TOKEN_SHA256: 'A'.repeat(64) },
    { RAI_REVIEW_TOKEN_SHA256: 'a'.repeat(63) },
    { RAI_REVIEW_TOKEN: 'short' },
  ]) {
    expect(() => loadConfig({ ...base, ...env })).toThrow(ConfigurationError);
    try {
      loadConfig({ ...base, ...env });
    } catch (error) {
      for (const value of Object.values(env))
        expect(String(error)).not.toContain(value);
    }
  }
});

it('treats empty review variables as unset', () => {
  const config = loadConfig({
    ...base,
    RAI_REVIEW_TOKEN: '',
    RAI_REVIEW_TOKEN_SHA256: '',
    RAI_REVIEW_SUBJECT: '',
  });
  expect(config.RAI_REVIEW_TOKEN).toBeUndefined();
  expect(config.RAI_REVIEW_TOKEN_SHA256).toBeUndefined();
  expect(config.RAI_REVIEW_SUBJECT).toBeUndefined();
});

it('never includes a credential value in an error', () => {
  const failures: (() => unknown)[] = [
    () => resolveWith({}),
    () => resolveWith({ ...valid, RAI_REVIEW_TOKEN: 'x'.repeat(43) }),
    () =>
      resolveWith({
        RAI_REVIEW_TOKEN: aliceToken,
        RAI_REVIEW_TOKEN_SHA256: sha256(aliceToken),
        RAI_REVIEW_SUBJECT: alice.subject,
      }),
    () => assertNoReviewCredential(valid),
  ];
  for (const failure of failures)
    try {
      failure();
    } catch (error) {
      const text = JSON.stringify(error) + String(error);
      for (const value of [
        aliceToken,
        bobToken,
        reviewToken,
        'x'.repeat(43),
        sha256(reviewToken),
        alice.subject,
      ])
        expect(text).not.toContain(value);
    }
});

it('lets servers hold the hash and the subject, and start without the secret', () => {
  const { RAI_REVIEW_TOKEN: _secret, ...nonSecret } = valid;
  void _secret;
  expect(() => assertNoReviewCredential(base)).not.toThrow();
  expect(() => assertNoReviewCredential(nonSecret)).not.toThrow();
  expect(() =>
    assertNoReviewCredential({ ...nonSecret, RAI_REVIEW_TOKEN: '  ' }),
  ).not.toThrow();
  // The non-secret values load cleanly into a server configuration.
  expect(() => loadConfig({ ...base, ...nonSecret })).not.toThrow();
});

it('refuses server startup when the raw review token is present', () => {
  let caught: unknown;
  try {
    assertNoReviewCredential({ ...base, ...valid });
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ReviewCredentialError);
  expect(caught).toMatchObject({ code: 'REVIEW_CREDENTIAL_NOT_ALLOWED' });
  const message = (caught as Error).message;
  expect(message).toContain('RAI_REVIEW_TOKEN');
  expect(message).toContain('docs/history/platform/workflow-review.md');
  expect(message).not.toContain(reviewToken);
});
