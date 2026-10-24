import type { Logger } from 'pino';
import { ApplicationError, safeError } from '../domain/errors.js';
import type { RequestContext } from '../domain/context.js';
import type { MetricsRecorder } from './metrics.js';
import { sanitizeLogFields } from './logger.js';

export function loggerMetrics(logger: Logger): MetricsRecorder {
  return {
    record(record) {
      logger.info(sanitizeLogFields({ event: 'operation', ...record }));
    },
  };
}
export async function runOperation<T>(
  context: RequestContext,
  operation: string,
  timeoutMs: number,
  metrics: MetricsRecorder,
  work: (context: RequestContext) => Promise<T>,
): Promise<T> {
  const started = performance.now();
  const deadlineAt = Math.min(
    Date.now() + timeoutMs,
    context.deadlineAt ?? Infinity,
  );
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  let failure: ApplicationError | undefined;
  try {
    const interrupted = new Promise<never>((_resolve, reject) => {
      cancel = () => {
        const error = new ApplicationError('OPERATION_CANCELLED');
        controller.abort(error);
        reject(error);
      };
      if (context.signal.aborted) {
        cancel();
        return;
      }
      context.signal.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(
        () => {
          const error = new ApplicationError('OPERATION_TIMEOUT');
          controller.abort(error);
          reject(error);
        },
        Math.max(0, deadlineAt - Date.now()),
      );
    });
    // Both branches are observed, including late rejections from noncooperative providers.
    return await Promise.race([
      interrupted,
      Promise.resolve().then(() => {
        controller.signal.throwIfAborted();
        if (Date.now() >= deadlineAt)
          throw new ApplicationError('OPERATION_TIMEOUT');
        return work({ ...context, signal: controller.signal, deadlineAt });
      }),
    ]);
  } catch (error) {
    failure = safeError(error);
    throw failure;
  } finally {
    if (timer) clearTimeout(timer);
    if (cancel) context.signal.removeEventListener('abort', cancel);
    try {
      metrics.record({
        runId: context.runId,
        correlationId: context.correlationId,
        kind: 'workflow',
        operation,
        durationMs: performance.now() - started,
        outcome: failure ? 'failure' : 'success',
        retries: 0,
        ...(failure ? { errorCode: failure.code } : {}),
      });
    } catch {
      /* Telemetry must not change the result of a committed operation. */
    }
  }
}
