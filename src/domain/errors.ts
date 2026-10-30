export const errorStatus = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  CONNECTION_NOT_FOUND: 404,
  CONNECTION_CONFLICT: 409,
  CREDENTIAL_UNAVAILABLE: 503,
  INVALID_INPUT: 400,
  PROJECT_NOT_FOUND: 404,
  EMAIL_NOT_FOUND: 404,
  DRAFT_NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  STALE_PROJECT: 409,
  REVIEW_REQUIRED: 409,
  SOURCE_UNAVAILABLE: 409,
  WORKFLOW_UNAVAILABLE: 501,
  OUTPUT_INVALID: 502,
  PROVIDER_UNAVAILABLE: 503,
  RATE_LIMITED: 503,
  OPERATION_TIMEOUT: 504,
  OPERATION_CANCELLED: 408,
  INTERNAL_ERROR: 500,
  SCOUT_RUN_NOT_FOUND: 404,
  SCOUT_EVENT_CONFLICT: 409,
  BUDGET_EXHAUSTED: 429,
  STORAGE_UNAVAILABLE: 503,
  APPROVAL_INVALID: 409,
  APPROVAL_REPLAYED: 409,
} as const;
export type ErrorCode = keyof typeof errorStatus;

export class ApplicationError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
    this.name = 'ApplicationError';
  }
}
export function safeError(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError('INTERNAL_ERROR');
}
