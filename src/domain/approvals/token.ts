import { randomBytes } from 'node:crypto';
import { sha256Hex } from './hash.js';

export const REVIEW_TOKEN_TTL_MS = 15 * 60_000;
export const DRAFT_TTL_MS = 24 * 3_600_000;

/** 32 random bytes as base64url (43 characters). Only the hash is ever stored. */
export function issueToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return sha256Hex(token);
}
