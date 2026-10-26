import { z } from 'zod';
export const providerSchema = z.enum([
  'google_drive',
  'overleaf',
  'microsoft365',
]);
export type Provider = z.infer<typeof providerSchema>;
export const scopesSchema = z
  .array(z.string().min(1).max(256))
  .max(32)
  .refine((a) => new Set(a).size === a.length);
export const credentialSchema = z.strictObject({
  accessToken: z.string().min(1).max(8192),
  refreshToken: z.string().min(1).max(8192).optional(),
});
export type Credentials = z.infer<typeof credentialSchema>;
export const grantSchema = z.strictObject({
  accountId: z.string().min(1).max(512),
  scopes: scopesSchema,
  credentials: credentialSchema,
  expiresAt: z.iso.datetime().nullable(),
});
export type Grant = z.infer<typeof grantSchema>;
export interface ConnectionAdapter {
  /** Provider endpoints are configured in this adapter, never supplied by a caller. */
  begin(
    input: { state: string; verifier: string },
    signal: AbortSignal,
  ): Promise<string>;
  complete(
    callback: URL,
    input: { state: string; verifier: string },
    signal: AbortSignal,
  ): Promise<Grant>;
  refresh(
    credentials: Credentials,
    signal: AbortSignal,
  ): Promise<{
    credentials: Credentials;
    expiresAt: string | null;
    scopes?: string[];
  }>;
  revoke(
    credentials: Credentials,
    signal: AbortSignal,
  ): Promise<'revoked' | 'manual_required'>;
}
export type ConnectionStatus =
  | 'pending'
  | 'active'
  | 'expired'
  | 'reconnect_required'
  | 'revoking'
  | 'revoked'
  | 'error';
export const statusSchema = z.enum([
  'pending',
  'active',
  'expired',
  'reconnect_required',
  'revoking',
  'revoked',
  'error',
]);
export interface ConnectionRecord {
  id: string;
  ownerId: string;
  provider: Provider;
  accountId: string | null;
  scopes: string[];
  status: ConnectionStatus;
  revision: number;
  epoch: number;
  encrypted: string | null;
  expiresAt: Date | null;
  consentVersion: string;
  consentAt: Date;
  leaseId: string | null;
  leaseUntil: Date | null;
  revokePending: boolean;
  updatedAt: Date;
}
export interface PendingConnection {
  digest: string;
  ownerId: string;
  connectionId: string;
  sessionDigest: string;
  revision: number;
  epoch: number;
  encrypted: string;
  expiresAt: Date;
}
export interface ConnectionStore {
  create(record: ConnectionRecord): Promise<void>;
  get(owner: string, id: string): Promise<ConnectionRecord | undefined>;
  list(owner: string, after?: string): Promise<ConnectionRecord[]>;
  saveTransaction(input: PendingConnection): Promise<void>;
  consumeTransaction(
    owner: string,
    sessionDigest: string,
    digest: string,
    now: Date,
  ): Promise<PendingConnection | undefined>;
  activate(
    owner: string,
    id: string,
    revision: number,
    epoch: number,
    grant: Grant,
    encrypted: string,
    policy: string,
    now: Date,
  ): Promise<boolean>;
  claimRefresh(
    owner: string,
    id: string,
    revision: number,
    epoch: number,
    lease: string,
    now: Date,
  ): Promise<boolean>;
  finishRefresh(
    owner: string,
    id: string,
    revision: number,
    epoch: number,
    lease: string,
    update: {
      encrypted: string;
      expiresAt: Date | null;
      scopes: string[];
    } | null,
    now: Date,
  ): Promise<boolean>;
  disconnect(
    owner: string,
    id: string,
    now: Date,
  ): Promise<ConnectionRecord | undefined>;
  finishRevoke(
    owner: string,
    id: string,
    revision: number,
    epoch: number,
    now: Date,
  ): Promise<boolean>;
  rotate(
    owner: string,
    id: string,
    revision: number,
    epoch: number,
    encrypted: string,
  ): Promise<boolean>;
  remove(owner: string, id: string): Promise<boolean>;
}
