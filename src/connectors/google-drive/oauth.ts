import { createHash, timingSafeEqual } from 'node:crypto';
import {
  boundedString,
  DRIVE_FILE_SCOPE,
  GoogleDriveError,
  GoogleOperation,
} from './transport.js';
import type { GoogleFetch } from './transport.js';

export interface DriveCredentials {
  accessToken: string;
  refreshToken?: string;
}
export interface DriveGrant {
  accountId: string;
  scopes: string[];
  credentials: DriveCredentials;
  expiresAt: string | null;
}
/** Structurally implements PR #51 ConnectionAdapter without duplicating its store. */
export class GoogleDriveConnectionAdapter {
  private readonly redirect: URL;
  constructor(
    private readonly config: {
      clientId: string;
      clientSecret: string;
      redirectUri: string;
      fetch?: GoogleFetch;
    },
  ) {
    this.redirect = new URL(config.redirectUri);
    if (
      this.redirect.protocol !== 'https:' ||
      this.redirect.username ||
      this.redirect.password ||
      this.redirect.search ||
      this.redirect.hash
    )
      throw new GoogleDriveError('invalid_input');
    boundedString(config.clientId, 512);
    boundedString(config.clientSecret, 8192);
  }
  private operation(signal: AbortSignal) {
    return new GoogleOperation(
      this.config.fetch ?? fetch,
      { maxBytes: 128_000, maxRequests: 5, deadlineMs: 10_000 },
      signal,
    );
  }
  private checks(input: { state: string; verifier: string }) {
    if (
      !/^[A-Za-z0-9_-]{43,128}$/.test(input.state) ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(input.verifier)
    )
      throw new GoogleDriveError('invalid_input');
  }
  async begin(
    input: { state: string; verifier: string },
    signal: AbortSignal,
  ): Promise<string> {
    this.checks(input);
    this.operation(signal).check();
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.redirect.href,
      response_type: 'code',
      scope: DRIVE_FILE_SCOPE,
      state: input.state,
      code_challenge: createHash('sha256')
        .update(input.verifier)
        .digest('base64url'),
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
    }).toString();
    return url.href;
  }
  private async token(body: Record<string, string>, op: GoogleOperation) {
    return op.json(new URL('https://oauth2.googleapis.com/token'), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        ...body,
      }).toString(),
    });
  }
  private parseToken(
    value: Record<string, unknown>,
    previous?: DriveCredentials,
  ) {
    if (
      value.token_type !== 'Bearer' ||
      !Number.isSafeInteger(value.expires_in) ||
      (value.expires_in as number) <= 0 ||
      (value.expires_in as number) > 86_400
    )
      throw new GoogleDriveError('invalid_response');
    const scopes =
      value.scope === undefined && previous
        ? undefined
        : boundedString(value.scope, 2048).split(' ');
    if (scopes && (scopes.length !== 1 || scopes[0] !== DRIVE_FILE_SCOPE))
      throw new GoogleDriveError('permission_denied');
    const refresh =
      value.refresh_token === undefined
        ? previous?.refreshToken
        : boundedString(value.refresh_token);
    return {
      credentials: {
        accessToken: boundedString(value.access_token),
        ...(refresh ? { refreshToken: refresh } : {}),
      },
      expiresAt: new Date(
        Date.now() + (value.expires_in as number) * 1000,
      ).toISOString(),
      ...(scopes ? { scopes } : {}),
    };
  }
  async complete(
    callback: URL,
    input: { state: string; verifier: string },
    signal: AbortSignal,
  ): Promise<DriveGrant> {
    this.checks(input);
    const states = callback.searchParams.getAll('state'),
      codes = callback.searchParams.getAll('code');
    const state = states[0] ?? '';
    if (
      callback.origin !== this.redirect.origin ||
      callback.pathname !== this.redirect.pathname ||
      callback.hash ||
      callback.username ||
      callback.password ||
      states.length !== 1 ||
      Buffer.byteLength(state) !== Buffer.byteLength(input.state) ||
      !timingSafeEqual(Buffer.from(state), Buffer.from(input.state)) ||
      callback.searchParams.has('error') ||
      codes.length !== 1 ||
      !codes[0]
    )
      throw new GoogleDriveError('invalid_input');
    const op = this.operation(signal);
    const grant = this.parseToken(
      await this.token(
        {
          grant_type: 'authorization_code',
          code: boundedString(codes[0]),
          redirect_uri: this.redirect.href,
          code_verifier: input.verifier,
        },
        op,
      ),
    );
    // Drive permissionId is an opaque stable account identifier; no email or extra OIDC scope needed.
    const about = await op.json(
      new URL(
        'https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',
      ),
      {
        headers: { authorization: 'Bearer ' + grant.credentials.accessToken },
      },
    );
    const user = about.user as Record<string, unknown> | undefined;
    return {
      ...grant,
      scopes: grant.scopes ?? [DRIVE_FILE_SCOPE],
      accountId: boundedString(user?.permissionId, 512),
    };
  }
  async refresh(credentials: DriveCredentials, signal: AbortSignal) {
    if (!credentials.refreshToken)
      throw new GoogleDriveError('reconnect_required');
    return this.parseToken(
      await this.token(
        {
          grant_type: 'refresh_token',
          refresh_token: boundedString(credentials.refreshToken),
        },
        this.operation(signal),
      ),
      credentials,
    );
  }
  async revoke(
    credentials: DriveCredentials,
    signal: AbortSignal,
  ): Promise<'revoked' | 'manual_required'> {
    await this.operation(signal).request(
      new URL('https://oauth2.googleapis.com/revoke'),
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: boundedString(
            credentials.refreshToken ?? credentials.accessToken,
          ),
        }).toString(),
      },
    );
    return 'revoked';
  }
}
