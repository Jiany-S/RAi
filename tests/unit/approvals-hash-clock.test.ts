import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { systemClock } from '../../src/domain/approvals/clock.js';
import { sha256Hex } from '../../src/domain/approvals/hash.js';
import { workflowOutputs } from '../../src/workflows/contracts.js';

it('hashes the known SHA-256 vector for the empty and "abc" strings', () => {
  expect(sha256Hex('')).toBe(
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  expect(sha256Hex('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

it('equals the digest platform.ts computes and satisfies the contract regex', () => {
  const text = 'Dear colleague, ünïcödé ✓';
  expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'));
  expect(sha256Hex(text)).toMatch(/^[a-f0-9]{64}$/);
  expect(
    workflowOutputs.draftReply.shape.contentHash.safeParse(sha256Hex(text))
      .success,
  ).toBe(true);
});

it('is stable and sensitive to every change', () => {
  expect(sha256Hex('a')).toBe(sha256Hex('a'));
  expect(sha256Hex('a')).not.toBe(sha256Hex('a '));
});

it('systemClock returns the current time as a Date', () => {
  const before = Date.now();
  const now = systemClock();
  expect(now).toBeInstanceOf(Date);
  expect(now.getTime()).toBeGreaterThanOrEqual(before);
  expect(now.getTime()).toBeLessThanOrEqual(Date.now());
});
