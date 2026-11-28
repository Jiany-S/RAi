import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ApplicationError } from '../domain/errors.js';

const part = z.strictObject({
  iv: z.string(),
  tag: z.string(),
  data: z.string(),
});
const envelope = z.strictObject({
  version: z.literal(1),
  keyId: z.string(),
  wrapped: part,
  content: part,
});
type Part = z.infer<typeof part>;
export interface SecretBox {
  seal(context: string, value: unknown): string;
  open(context: string, encrypted: string): unknown;
  rotate(context: string, encrypted: string): string;
}
/** Random data key per record; wrapping keys stay in the operator secret store, never PostgreSQL. */
export function createSecretBox(
  activeKey: string,
  keys: Readonly<Record<string, string>>,
): SecretBox {
  const ring = new Map(
    Object.entries(keys).map(([id, value]) => {
      const key = Buffer.from(value, 'base64');
      if (
        !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
        key.length !== 32 ||
        key.toString('base64') !== value
      )
        throw new ApplicationError('INVALID_INPUT');
      return [id, key] as const;
    }),
  );
  if (!ring.has(activeKey) || ring.size > 4)
    throw new ApplicationError('INVALID_INPUT');
  const encrypt = (key: Buffer, aad: string, data: Buffer): Part => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad));
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
    return {
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: encrypted.toString('base64'),
    };
  };
  const decrypt = (key: Buffer, aad: string, value: Part) => {
    const iv = Buffer.from(value.iv, 'base64');
    const tag = Buffer.from(value.tag, 'base64');
    if (iv.length !== 12 || tag.length !== 16)
      throw new Error('INVALID_ENVELOPE');
    const cipher = createDecipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad));
    cipher.setAuthTag(tag);
    return Buffer.concat([
      cipher.update(Buffer.from(value.data, 'base64')),
      cipher.final(),
    ]);
  };
  const box: SecretBox = {
    seal(context, value) {
      const bytes = Buffer.from(JSON.stringify(value));
      if (!context || bytes.length > 32768)
        throw new ApplicationError('INVALID_INPUT');
      const dataKey = randomBytes(32);
      try {
        return JSON.stringify({
          version: 1,
          keyId: activeKey,
          wrapped: encrypt(ring.get(activeKey)!, context + ':key', dataKey),
          content: encrypt(dataKey, context + ':content', bytes),
        });
      } finally {
        dataKey.fill(0);
      }
    },
    open(context, encrypted) {
      let dataKey: Buffer | undefined;
      try {
        if (encrypted.length > 65536) throw new Error('TOO_LARGE');
        const record = envelope.parse(JSON.parse(encrypted));
        const key = ring.get(record.keyId);
        if (!key) throw new Error('UNKNOWN_KEY');
        dataKey = decrypt(key, context + ':key', record.wrapped);
        return JSON.parse(
          decrypt(dataKey, context + ':content', record.content).toString(
            'utf8',
          ),
        ) as unknown;
      } catch {
        throw new ApplicationError('CREDENTIAL_UNAVAILABLE');
      } finally {
        dataKey?.fill(0);
      }
    },
    rotate(context, encrypted) {
      return box.seal(context, box.open(context, encrypted));
    },
  };
  return box;
}
