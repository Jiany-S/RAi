import { expect, it } from 'vitest';
import { createUiCapabilities } from '../../src/chatgpt-review/capabilities.js';

const actor = { subject: '00000000-0000-4000-8000-000000000001' };
const other = { subject: '00000000-0000-4000-8000-000000000002' };
const ref = { handle: 'a'.repeat(48), version: 7 };
const first = Buffer.alloc(32, 1).toString('base64');
const second = Buffer.alloc(32, 2).toString('base64');

it('binds signed UI authority to account, handle and exact displayed version', () => {
  const capabilities = createUiCapabilities({
    activeKeyId: 'v1',
    keys: { v1: first },
  });
  const token = capabilities.issue(actor, ref);
  expect(capabilities.verify(actor, ref.handle, token, 7)).toMatchObject({
    subject: actor.subject,
    version: 7,
  });
  for (const invalid of [
    token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a'),
    '',
    'v1.fake.signature',
  ])
    expect(() => capabilities.verify(actor, ref.handle, invalid, 7)).toThrow(
      'UI_CAPABILITY_INVALID',
    );
  expect(() => capabilities.verify(other, ref.handle, token, 7)).toThrow(
    'UI_CAPABILITY_INVALID',
  );
  expect(() => capabilities.verify(actor, 'b'.repeat(48), token, 7)).toThrow(
    'UI_CAPABILITY_INVALID',
  );
  expect(() => capabilities.verify(actor, ref.handle, token, 8)).toThrow(
    'UI_CAPABILITY_INVALID',
  );
  expect(capabilities.verify(actor, ref.handle, token).version).toBe(7);
});

it('survives a normal service restart and bounded key rotation but expires', () => {
  let now = 1000;
  const initial = createUiCapabilities({
    activeKeyId: 'v1',
    keys: { v1: first },
    now: () => now,
    lifetimeMs: 100,
  });
  const token = initial.issue(actor, ref);
  const restarted = createUiCapabilities({
    activeKeyId: 'v1',
    keys: { v1: first },
    now: () => now,
  });
  expect(restarted.verify(actor, ref.handle, token, 7).version).toBe(7);
  const rotated = createUiCapabilities({
    activeKeyId: 'v2',
    keys: { v1: first, v2: second },
    now: () => now,
  });
  expect(rotated.verify(actor, ref.handle, token, 7).version).toBe(7);
  expect(rotated.issue(actor, ref).startsWith('v2.')).toBe(true);
  const removed = createUiCapabilities({
    activeKeyId: 'v2',
    keys: { v2: second },
    now: () => now,
  });
  expect(() => removed.verify(actor, ref.handle, token)).toThrow(
    'UI_CAPABILITY_INVALID',
  );
  now = 1100;
  expect(() => restarted.verify(actor, ref.handle, token)).toThrow(
    'UI_CAPABILITY_EXPIRED',
  );
});
