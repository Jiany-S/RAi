import { expect, it } from 'vitest';
import { createSecretBox } from '../../src/security/secret-box.js';
it('binds encrypted credentials to owner/connection/provider and detects tampering', () => {
  const box = createSecretBox('v1', {
    v1: Buffer.alloc(32, 1).toString('base64'),
  });
  const value = box.seal('owner-a:connection-a:google', {
    refreshToken: 'synthetic-private-token',
  });
  expect(value).not.toContain('synthetic-private-token');
  expect(box.open('owner-a:connection-a:google', value)).toEqual({
    refreshToken: 'synthetic-private-token',
  });
  expect(() => box.open('owner-b:connection-a:google', value)).toThrow(
    'CREDENTIAL_UNAVAILABLE',
  );
  const broken = JSON.parse(value) as { content: { data: string } };
  broken.content.data = 'AA==';
  expect(() =>
    box.open('owner-a:connection-a:google', JSON.stringify(broken)),
  ).toThrow('CREDENTIAL_UNAVAILABLE');
});
it('rotates wrapping keys and refuses removed keys or malformed keys', () => {
  const v1 = Buffer.alloc(32, 1).toString('base64'),
    v2 = Buffer.alloc(32, 2).toString('base64');
  const old = createSecretBox('v1', { v1 }),
    both = createSecretBox('v2', { v1, v2 }),
    latest = createSecretBox('v2', { v2 });
  const value = old.seal('owned', { accessToken: 'synthetic' }),
    rotated = both.rotate('owned', value);
  expect(latest.open('owned', rotated)).toEqual({ accessToken: 'synthetic' });
  expect(() => latest.open('owned', value)).toThrow('CREDENTIAL_UNAVAILABLE');
  expect(() => createSecretBox('v1', { v1: 'short' })).toThrow('INVALID_INPUT');
});
