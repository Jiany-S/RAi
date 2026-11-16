import { parseReferencesTei, type PdfReferenceReport } from './tei.js';
export { parseReferencesTei } from './tei.js';
export type { PdfReferenceReport, PdfReference } from './tei.js';

export type GrobidResult =
  | { ok: true; report: PdfReferenceReport }
  | {
      ok: false;
      reason:
        | 'invalid-input'
        | 'busy'
        | 'aborted'
        | 'timeout'
        | 'unreachable'
        | 'http-error'
        | 'invalid-response'
        | 'response-too-large';
      status?: number;
    };
export interface GrobidClient {
  processReferences(
    pdf: Uint8Array,
    options?: { signal?: AbortSignal },
  ): Promise<GrobidResult>;
}
/** Fixed loopback endpoint; a caller can never select an external host. */
const ENDPOINT = 'http://127.0.0.1:8070/api/processReferences';
const MAX_PDF = 20 * 1024 * 1024;
const MAX_TEI = 4 * 1024 * 1024;

export function createGrobidClient(
  options: {
    /** Transport injection for offline tests. Production uses global fetch. */
    fetch?: typeof globalThis.fetch;
    /** Total request+body deadline, 1–120000 milliseconds. Default 60000. */
    timeoutMs?: number;
  } = {},
): GrobidClient {
  const timeoutMs = options.timeoutMs ?? 60000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000)
    throw new Error('Invalid GROBID timeout');
  const fetchPort = options.fetch ?? globalThis.fetch;
  let active = false;
  return {
    async processReferences(pdf, call = {}): Promise<GrobidResult> {
      if (call.signal?.aborted) return { ok: false, reason: 'aborted' };
      if (
        !(pdf instanceof Uint8Array) ||
        pdf.length < 5 ||
        pdf.length > MAX_PDF ||
        Buffer.from(pdf.subarray(0, 5)).toString('ascii') !== '%PDF-'
      )
        return { ok: false, reason: 'invalid-input' };
      // No unbounded queue, automatic repeated inference, or background batching.
      if (active) return { ok: false, reason: 'busy' };
      active = true;
      const controller = new AbortController();
      let timedOut = false;
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const cancel = () => controller.abort();
      call.signal?.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      let rejectAborted: (() => void) | undefined;
      const aborted = new Promise<never>((_resolve, reject) => {
        rejectAborted = () => reject(new Error('GROBID_ABORTED'));
        controller.signal.addEventListener('abort', rejectAborted, {
          once: true,
        });
      });
      void aborted.catch(() => {});
      const bounded = <T>(operation: Promise<T>) =>
        Promise.race([operation, aborted]);
      try {
        if (call.signal?.aborted) controller.abort();
        controller.signal.throwIfAborted();
        const form = new FormData();
        form.set(
          'input',
          new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }),
          'document.pdf',
        );
        form.set('consolidateCitations', '0');
        form.set('consolidateHeader', '0');
        form.set('includeRawCitations', '1');
        controller.signal.throwIfAborted();
        const pending = fetchPort(ENDPOINT, {
          method: 'POST',
          body: form,
          headers: { accept: 'application/xml' },
          signal: controller.signal,
          redirect: 'error',
          credentials: 'omit',
        });
        void pending.then(
          (response) => {
            if (controller.signal.aborted)
              void response.body?.cancel().catch(() => {});
          },
          () => {},
        );
        const response = await bounded(pending);
        controller.signal.throwIfAborted();
        if (response.status !== 200) {
          void response.body?.cancel().catch(() => {});
          return {
            ok: false,
            reason: response.status === 503 ? 'busy' : 'http-error',
            status: response.status,
          };
        }
        if (
          !/^application\/(?:xml|tei\+xml)(?:;|$)/i.test(
            response.headers.get('content-type') ?? '',
          ) ||
          !response.body
        ) {
          void response.body?.cancel().catch(() => {});
          return { ok: false, reason: 'invalid-response' };
        }
        const declared = response.headers.get('content-length');
        if (
          declared &&
          (!/^\d+$/.test(declared) || Number(declared) > MAX_TEI)
        ) {
          void response.body.cancel().catch(() => {});
          return { ok: false, reason: 'response-too-large' };
        }
        reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let bytes = 0,
          source = '';
        for (;;) {
          const part = await bounded(reader.read());
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > MAX_TEI)
            return { ok: false, reason: 'response-too-large' };
          source += decoder.decode(part.value, { stream: true });
        }
        source += decoder.decode();
        controller.signal.throwIfAborted();
        return { ok: true, report: parseReferencesTei(source) };
      } catch {
        if (timedOut) return { ok: false, reason: 'timeout' };
        if (call.signal?.aborted) return { ok: false, reason: 'aborted' };
        // Neither raw server output nor exception messages leave the boundary.
        return {
          ok: false,
          reason: reader ? 'invalid-response' : 'unreachable',
        };
      } finally {
        clearTimeout(timer);
        call.signal?.removeEventListener('abort', cancel);
        if (rejectAborted)
          controller.signal.removeEventListener('abort', rejectAborted);
        controller.abort();
        void reader?.cancel().catch(() => {});
        active = false;
      }
    },
  };
}
