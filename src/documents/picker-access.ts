import { z } from 'zod';
import type { ConnectionService } from '../connections/service.js';
import { DRIVE_FILE_SCOPE } from '../connectors/google-drive/index.js';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import { DocumentError, parseDocument } from './contracts.js';

type PickerConnections = Pick<
  ConnectionService,
  'get' | 'credential' | 'assertEpoch'
>;
type Connection = Awaited<ReturnType<PickerConnections['get']>>;
const inputSchema = z.strictObject({
  connectionId: z.uuid(),
  expectedEpoch: z.number().int().positive().safe(),
});
const tokenSchema = z
  .string()
  .min(1)
  .max(8192)
  .refine((value) => value.trim().length > 0);
const maximumRemainingMs = 3_600_000;
const clockMarginMs = 5_000;

/** Explicit browser exception for Google Picker; never return the credential object. */
export async function getGooglePickerAccess(
  connections: PickerConnections,
  actorInput: Actor,
  raw: unknown,
  signal: AbortSignal,
  now: () => number = Date.now,
): Promise<{ accessToken: string; expiresAt: string }> {
  const actor = parseDocument(actorSchema, actorInput);
  const { connectionId, expectedEpoch } = parseDocument(inputSchema, raw);
  const check = () => {
    if (signal.aborted) throw new DocumentError('CANCELLED');
  };
  const authority = (row: Connection, allowExpired = false) => {
    if (row.epoch !== expectedEpoch)
      throw new DocumentError('AUTHORITY_CHANGED');
    const computedExpired =
      allowExpired &&
      row.status === 'expired' &&
      !row.localAccessEnabled &&
      row.expiresAt !== null &&
      Number.isFinite(Date.parse(row.expiresAt)) &&
      Date.parse(row.expiresAt) <= now();
    if (
      row.provider !== 'google_drive' ||
      (!(row.status === 'active' && row.localAccessEnabled) &&
        !computedExpired) ||
      row.scopes.length !== 1 ||
      row.scopes[0] !== DRIVE_FILE_SCOPE
    )
      throw new DocumentError('SOURCE_UNAVAILABLE');
  };
  const expiry = (row: Connection): string => {
    const parsed = z.iso.datetime().safeParse(row.expiresAt);
    if (!parsed.success) throw new DocumentError('SOURCE_UNAVAILABLE');
    const remaining = Date.parse(parsed.data) - now();
    if (remaining <= 0 || remaining > maximumRemainingMs + clockMarginMs)
      throw new DocumentError('SOURCE_UNAVAILABLE');
    // Report the provider's actual expiry, never an invented browser-only lifetime.
    return parsed.data;
  };
  const credential = async () => {
    check();
    const grant = await connections.credential(actor, connectionId);
    check();
    if (grant.epoch !== expectedEpoch)
      throw new DocumentError('AUTHORITY_CHANGED');
    const token = tokenSchema.safeParse(grant.credentials.accessToken);
    if (!token.success) throw new DocumentError('SOURCE_UNAVAILABLE');
    return token.data;
  };

  check();
  const initial = await connections.get(actor, connectionId);
  check();
  authority(initial, true);
  let accessToken = await credential();
  let current = await connections.get(actor, connectionId);
  check();
  authority(current);
  expiry(current);
  if (
    current.revision !== initial.revision ||
    current.expiresAt !== initial.expiresAt
  ) {
    // Refresh can change token and expiry without changing epoch. Bind the token to
    // a stable metadata revision rather than pairing an old token with a new expiry.
    const refreshed = current;
    accessToken = await credential();
    current = await connections.get(actor, connectionId);
    check();
    authority(current);
    if (
      current.revision !== refreshed.revision ||
      current.expiresAt !== refreshed.expiresAt
    )
      throw new DocumentError('AUTHORITY_CHANGED');
  }
  await connections.assertEpoch(actor, connectionId, expectedEpoch);
  check();
  return { accessToken, expiresAt: expiry(current) };
}
