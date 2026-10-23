import { ApplicationError } from '../../domain/errors.js';
import type { BudgetLedger } from './budget.js';

/** A fixed real-time deadline supplements the injected decision clock; it never restarts per step. */
export async function withRunDeadline<T>(
  signal: AbortSignal,
  ledger: BudgetLedger,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  const remaining = ledger.remainingMs();
  const timer =
    remaining > 0 && Number.isFinite(remaining)
      ? setTimeout(
          () => controller.abort(new ApplicationError('OPERATION_TIMEOUT')),
          remaining,
        )
      : undefined;
  if (!timer) controller.abort(new ApplicationError('OPERATION_TIMEOUT'));
  try {
    return await run(controller.signal);
  } finally {
    if (timer) clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export function abortError(signal: AbortSignal): ApplicationError {
  return signal.reason instanceof ApplicationError &&
    signal.reason.code === 'OPERATION_TIMEOUT'
    ? new ApplicationError('OPERATION_TIMEOUT')
    : new ApplicationError('OPERATION_CANCELLED');
}

export function raceSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {});
    return Promise.reject(abortError(signal));
  }
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort);
      reject(abortError(signal));
    };
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}
