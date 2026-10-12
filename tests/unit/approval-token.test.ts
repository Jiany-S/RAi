import { expect, it } from 'vitest';
import {
  DRAFT_TTL_MS,
  REVIEW_TOKEN_TTL_MS,
  hashToken,
  issueToken,
} from '../../src/domain/approvals/token.js';
import { sha256Hex } from '../../src/domain/approvals/hash.js';
import { workflowInputs } from '../../src/workflows/contracts.js';

it('issues 43-character base64url tokens that satisfy the contract regex', () => {
  const { token } = issueToken();
  expect(token).toHaveLength(43);
  expect(token).toMatch(/^[A-Za-z0-9_-]{32,256}$/);
  const input = workflowInputs.reviewDraft.shape.humanReviewToken;
  expect(input.safeParse(token).success).toBe(true);
});

it('returns the SHA-256 hex of the token and never the token as its hash', () => {
  const { token, tokenHash } = issueToken();
  expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
  expect(tokenHash).toBe(sha256Hex(token));
  expect(tokenHash).not.toContain(token);
});

it('hashes stably', () => {
  expect(hashToken('a'.repeat(43))).toBe(hashToken('a'.repeat(43)));
  expect(hashToken('a'.repeat(43))).not.toBe(hashToken('b'.repeat(43)));
});

it('does not repeat over many calls', () => {
  const tokens = new Set<string>();
  const hashes = new Set<string>();
  for (let i = 0; i < 5000; i++) {
    const issued = issueToken();
    tokens.add(issued.token);
    hashes.add(issued.tokenHash);
  }
  expect(tokens.size).toBe(5000);
  expect(hashes.size).toBe(5000);
});

it('uses the approved TTLs', () => {
  expect(REVIEW_TOKEN_TTL_MS).toBe(900_000);
  expect(DRAFT_TTL_MS).toBe(86_400_000);
});
