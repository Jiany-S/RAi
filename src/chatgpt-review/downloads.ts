import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ReviewExport } from './contracts.js';

export interface ReviewDownload {
  filename: string;
  mimeType: string;
  byteLength: number;
  sha256: string;
  url: string;
  expiresAt: string;
}
export class ReviewDownloadError extends Error {
  constructor(
    readonly code: 'REVIEW_DOWNLOAD_UNAVAILABLE' | 'REVIEW_DOWNLOAD_LIMIT',
  ) {
    super(code);
  }
}
interface Artifact {
  value: ReviewExport;
  expiresAt: number;
  validate(signal: AbortSignal): Promise<void>;
}
export interface ReviewDownloads {
  issue(value: ReviewExport, validate: Artifact['validate']): ReviewDownload;
  take(ticket: string, signal: AbortSignal): Promise<ReviewExport>;
  close(): void;
}

/** Ephemeral one-use delivery only; the durable review remains in its owned store. */
export function createReviewDownloads(options: {
  origin: string;
  now?: () => number;
  lifetimeMs?: number;
}): ReviewDownloads {
  const artifacts = new Map<string, Artifact>();
  const now = options.now ?? Date.now;
  const lifetimeMs = options.lifetimeMs ?? 90_000;
  if (
    !Number.isSafeInteger(lifetimeMs) ||
    lifetimeMs < 1 ||
    lifetimeMs > 120_000 ||
    new URL(options.origin).origin !== options.origin
  )
    throw Error('INVALID_REVIEW_DOWNLOAD_CONFIGURATION');
  const prune = () => {
    for (const [key, artifact] of artifacts)
      if (artifact.expiresAt <= now()) artifacts.delete(key);
  };
  return {
    issue(value, validate) {
      prune();
      if (
        !(value.bytes instanceof Uint8Array) ||
        value.bytes.byteLength === 0 ||
        value.bytes.byteLength > 32 * 1024 * 1024 ||
        !value.filename ||
        value.filename.length > 180 ||
        /[\x00-\x1f\x7f\\/";]/u.test(value.filename) ||
        !/^(?:application\/(?:zip|json|pdf)|text\/(?:plain|markdown|html))(?:; charset=utf-8)?$/u.test(
          value.mimeType,
        )
      )
        throw new ReviewDownloadError('REVIEW_DOWNLOAD_UNAVAILABLE');
      const total = [...artifacts.values()].reduce(
        (sum, artifact) => sum + artifact.value.bytes.byteLength,
        0,
      );
      if (
        artifacts.size >= 20 ||
        total + value.bytes.byteLength > 64 * 1024 * 1024
      )
        throw new ReviewDownloadError('REVIEW_DOWNLOAD_LIMIT');
      const ticket = randomBytes(32).toString('base64url');
      const expiresAt = now() + lifetimeMs;
      const bytes = Uint8Array.from(value.bytes);
      artifacts.set(ticket, {
        value: { ...value, bytes },
        expiresAt,
        validate,
      });
      return {
        filename: value.filename,
        mimeType: value.mimeType,
        byteLength: bytes.byteLength,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        expiresAt: new Date(expiresAt).toISOString(),
        url: options.origin + '/chatgpt/download/' + ticket,
      };
    },
    async take(ticket, signal) {
      prune();
      if (!/^[A-Za-z0-9_-]{43}$/u.test(ticket))
        throw new ReviewDownloadError('REVIEW_DOWNLOAD_UNAVAILABLE');
      const artifact = artifacts.get(ticket);
      if (!artifact)
        throw new ReviewDownloadError('REVIEW_DOWNLOAD_UNAVAILABLE');
      // Claim before awaiting prevents concurrent consumers of the same capability.
      artifacts.delete(ticket);
      signal.throwIfAborted();
      await artifact.validate(signal);
      signal.throwIfAborted();
      if (artifact.expiresAt <= now())
        throw new ReviewDownloadError('REVIEW_DOWNLOAD_UNAVAILABLE');
      return {
        ...artifact.value,
        bytes: Uint8Array.from(artifact.value.bytes),
      };
    },
    close() {
      artifacts.clear();
    },
  };
}

export function registerReviewDownloadRoute(
  app: FastifyInstance,
  downloads: ReviewDownloads,
): void {
  app.get(
    '/chatgpt/download/:ticket',
    { exposeHeadRoute: false },
    async (request, reply) => {
      reply
        .header('cache-control', 'private, no-store')
        .header('referrer-policy', 'no-referrer')
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "default-src 'none'; sandbox");
      try {
        if (Object.keys(request.query as object).length)
          throw new ReviewDownloadError('REVIEW_DOWNLOAD_UNAVAILABLE');
        const artifact = await downloads.take(
          (request.params as { ticket: string }).ticket,
          AbortSignal.timeout(15_000),
        );
        const ascii = artifact.filename.replace(/[^A-Za-z0-9._-]/gu, '_');
        const encoded = encodeURIComponent(artifact.filename).replace(
          /[!'()*]/gu,
          (character) =>
            '%' + character.charCodeAt(0).toString(16).toUpperCase(),
        );
        return reply
          .type(artifact.mimeType)
          .header(
            'content-disposition',
            `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
          )
          .send(Buffer.from(artifact.bytes));
      } catch {
        reply.removeHeader('content-disposition');
        return reply
          .code(404)
          .send({ status: 'error', code: 'REVIEW_DOWNLOAD_UNAVAILABLE' });
      }
    },
  );
}
