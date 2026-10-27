import { setTimeout as delay } from 'node:timers/promises';

export type DriveFailure =
  | 'cancelled'
  | 'deadline'
  | 'budget_exceeded'
  | 'permission_denied'
  | 'not_found'
  | 'reconnect_required'
  | 'unavailable'
  | 'rate_limited'
  | 'invalid_response'
  | 'invalid_input'
  | 'cursor_invalid'
  | 'revision_changed';
export class GoogleDriveError extends Error {
  constructor(public readonly code: DriveFailure) {
    super(code);
  }
}
export interface DriveBudget {
  maxBytes: number;
  maxRequests: number;
  deadlineMs: number;
}
export type GoogleFetch = typeof fetch;
/** One budget covers metadata, payload, consistency check and every retry. */
export class GoogleOperation {
  private remainingBytes: number;
  private remainingRequests: number;
  private readonly end: number;
  readonly signal: AbortSignal;
  constructor(
    private readonly fetcher: GoogleFetch,
    budget: DriveBudget,
    signal: AbortSignal,
  ) {
    if (
      !Number.isSafeInteger(budget.maxBytes) ||
      budget.maxBytes < 1 ||
      budget.maxBytes > 20_000_000 ||
      !Number.isSafeInteger(budget.maxRequests) ||
      budget.maxRequests < 1 ||
      budget.maxRequests > 20 ||
      !Number.isSafeInteger(budget.deadlineMs) ||
      budget.deadlineMs < 1 ||
      budget.deadlineMs > 60_000
    )
      throw new GoogleDriveError('invalid_input');
    this.remainingBytes = budget.maxBytes;
    this.remainingRequests = budget.maxRequests;
    this.end = Date.now() + budget.deadlineMs;
    this.signal = AbortSignal.any([
      signal,
      AbortSignal.timeout(budget.deadlineMs),
    ]);
  }
  check() {
    if (this.signal.aborted)
      throw new GoogleDriveError(
        this.signal.reason?.name === 'TimeoutError' ? 'deadline' : 'cancelled',
      );
    if (Date.now() >= this.end) throw new GoogleDriveError('deadline');
  }
  /** Enforce deadlines even when an injected port or a response stream ignores abort. */
  async run<T>(work: Promise<T>): Promise<T> {
    this.check();
    let abort: (() => void) | undefined;
    const stopped = new Promise<never>((_, reject) => {
      abort = () => {
        try {
          this.check();
        } catch (error) {
          reject(error);
        }
      };
      this.signal.addEventListener('abort', abort, { once: true });
      if (this.signal.aborted) abort();
    });
    try {
      return await Promise.race([work, stopped]);
    } finally {
      if (abort) this.signal.removeEventListener('abort', abort);
    }
  }
  async request(
    url: URL,
    init: RequestInit = {},
    cap = this.remainingBytes,
  ): Promise<Uint8Array> {
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !['www.googleapis.com', 'oauth2.googleapis.com'].includes(url.hostname)
    )
      throw new GoogleDriveError('invalid_input');
    for (let attempt = 0; ; attempt++) {
      this.check();
      if (--this.remainingRequests < 0)
        throw new GoogleDriveError('budget_exceeded');
      let response: Response;
      try {
        response = await this.run(
          this.fetcher(url, {
            ...init,
            redirect: 'error',
            signal: this.signal,
          }),
        );
      } catch {
        this.check();
        throw new GoogleDriveError('unavailable');
      }
      this.check();
      let quota = false;
      if (response.status === 403) {
        const bytes = await this.consume(response, 8192);
        try {
          const body = JSON.parse(new TextDecoder().decode(bytes)) as {
            error?: { errors?: { reason?: string }[] };
          };
          quota =
            Array.isArray(body?.error?.errors) &&
            body.error.errors.some((e) =>
              [
                'rateLimitExceeded',
                'userRateLimitExceeded',
                'dailyLimitExceeded',
                'downloadQuotaExceeded',
              ].includes(e?.reason ?? ''),
            );
        } catch {
          /* malformed details remain a generic permission failure */
        }
      }
      if (response.status === 429 || response.status === 503 || quota) {
        if (!response.bodyUsed) void response.body?.cancel().catch(() => {});
        const retry = response.headers.get('retry-after');
        const wait =
          retry === null
            ? 100 * 2 ** attempt + Math.floor(Math.random() * 50)
            : /^\d+$/.test(retry)
              ? Number(retry) * 1000
              : Date.parse(retry) - Date.now();
        if (
          attempt >= 2 ||
          !Number.isFinite(wait) ||
          wait < 0 ||
          wait >= this.end - Date.now()
        )
          throw new GoogleDriveError('rate_limited');
        try {
          await delay(wait, undefined, { signal: this.signal });
        } catch {
          this.check();
        }
        continue;
      }
      if (!response.ok) {
        if (!response.bodyUsed) void response.body?.cancel().catch(() => {});
        throw new GoogleDriveError(
          response.status === 401 ||
            (response.status === 400 &&
              url.hostname === 'oauth2.googleapis.com' &&
              url.pathname === '/token')
            ? 'reconnect_required'
            : response.status === 403
              ? 'permission_denied'
              : response.status === 404
                ? 'not_found'
                : response.status === 410
                  ? 'cursor_invalid'
                  : 'unavailable',
        );
      }
      return this.consume(response, cap);
    }
  }
  private async consume(response: Response, cap: number): Promise<Uint8Array> {
    const length = response.headers.get('content-length');
    if (
      length !== null &&
      (!/^\d+$/.test(length) ||
        Number(length) > Math.min(cap, this.remainingBytes))
    ) {
      void response.body?.cancel().catch(() => {});
      throw new GoogleDriveError('budget_exceeded');
    }
    if (!response.body) return new Uint8Array();
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        this.check();
        const part = await this.run(reader.read());
        this.check();
        if (part.done) break;
        size += part.value.byteLength;
        this.remainingBytes -= part.value.byteLength;
        if (size > cap || this.remainingBytes < 0)
          throw new GoogleDriveError('budget_exceeded');
        chunks.push(part.value);
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      this.check();
      throw error instanceof GoogleDriveError
        ? error
        : new GoogleDriveError('unavailable');
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, size);
  }
  async json(url: URL, init?: RequestInit): Promise<Record<string, unknown>> {
    const bytes = await this.request(url, init, 64_000);
    try {
      const value: unknown = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      );
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error();
      return value as Record<string, unknown>;
    } catch {
      throw new GoogleDriveError('invalid_response');
    }
  }
}
export function boundedString(value: unknown, max = 8192): string {
  if (
    typeof value !== 'string' ||
    !value.length ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new GoogleDriveError('invalid_response');
  return value;
}
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
