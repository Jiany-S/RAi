import type { ConnectionView } from '../src/workspace/backend.js';

/**
 * Display text for server enums and failure codes. Server values never reach the page as raw
 * codes: every value is looked up here, and an unknown value gets a generic sentence instead of
 * being echoed. Nothing in this module touches the DOM.
 */

export type Tone = 'ok' | 'warn' | 'error' | 'neutral' | 'info';

const providers: Record<ConnectionView['provider'], string> = {
  'google-drive': 'Google Drive',
  overleaf: 'Overleaf',
  onedrive: 'OneDrive',
};
export function providerName(provider: string): string {
  return (
    providers[provider as ConnectionView['provider']] ?? 'Connected service'
  );
}

const statuses: Record<ConnectionView['status'], [string, Tone]> = {
  pending: ['Connection pending', 'neutral'],
  active: ['Connected', 'ok'],
  expired: ['Expired', 'warn'],
  reconnect_required: ['Reconnect required', 'warn'],
  revoking: ['Disconnecting', 'neutral'],
  revoked: ['Disconnected', 'neutral'],
  error: ['Error', 'error'],
};
export function connectionStatus(status: string): {
  label: string;
  tone: Tone;
} {
  const [label, tone] = statuses[status as ConnectionView['status']] ?? [
    'Status unknown',
    'neutral',
  ];
  return { label, tone };
}

/** Sync failure codes the backend records (src/sync); anything else is described generically. */
const syncProblems: Record<string, string> = {
  AUTHORITY_CHANGED: 'Access or the selected files changed during the sync.',
  QUOTA_EXCEEDED: 'The daily sync limit was reached. Sync resumes tomorrow.',
  RETRIES_EXHAUSTED: 'Sync stopped after repeated failures.',
  LEASE_EXPIRED: 'A sync attempt took too long and was stopped.',
  SYNC_UNAVAILABLE: 'The sync service was unavailable.',
  QUEUE_UNAVAILABLE: 'The sync service was unavailable.',
  RATE_LIMITED: 'The provider asked RAi to slow down.',
  SOURCE_UNAVAILABLE: 'A selected file could not be read.',
};
export function syncProblem(code: string | null): string | undefined {
  if (!code) return undefined;
  return syncProblems[code] ?? 'Sync reported a problem.';
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function relativeTime(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return 'at an unknown time';
  const seconds = Math.round((then - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
  if (abs < 2592000) return relative.format(Math.round(seconds / 86400), 'day');
  return 'on ' + new Date(then).toISOString().slice(0, 10);
}

export interface SyncSummary {
  /** Short state label, e.g. "Sync off" or "Sync running". */
  label: string;
  tone: Tone;
  /** "Last synced 5 minutes ago" or "Never synced". */
  last: string;
  /** Why the last sync did not fully succeed, if it did not. */
  problem?: string;
  /** What the user can do about a failure. */
  retry?: string;
}
type SyncFields = Pick<
  ConnectionView,
  'syncEnabled' | 'jobState' | 'lastSuccessAt' | 'errorCode'
>;
export function syncSummary(c: SyncFields, now = Date.now()): SyncSummary {
  const last = c.lastSuccessAt
    ? 'Last synced ' + relativeTime(c.lastSuccessAt, now)
    : 'Never synced';
  const problem = syncProblem(c.errorCode);
  const base = { last, ...(problem ? { problem } : {}) };
  if (!c.syncEnabled) return { ...base, label: 'Sync off', tone: 'neutral' };
  switch (c.jobState) {
    case 'queued':
      return { ...base, label: 'Sync queued', tone: 'info' };
    case 'running':
      return { ...base, label: 'Sync running', tone: 'info' };
    case 'succeeded':
      return { ...base, label: 'Sync on', tone: 'ok' };
    case 'partial':
      return {
        ...base,
        label: 'Last sync partly failed',
        tone: 'warn',
        problem: problem ?? 'Some selected files were not synced.',
        retry: 'You can retry the failed files.',
      };
    case 'failed':
      return {
        ...base,
        label: 'Sync failed',
        tone: 'error',
        problem: problem ?? 'The last sync did not complete.',
        retry: 'You can retry the sync.',
      };
    case 'paused':
      return { ...base, label: 'Sync paused', tone: 'neutral' };
    case 'cancelled':
      return { ...base, label: 'Sync cancelled', tone: 'neutral' };
    default:
      return { ...base, label: 'Sync status unknown', tone: 'neutral' };
  }
}

export type ConnectionAction =
  'reconnect' | 'disconnect' | 'enable_sync' | 'pause_sync' | 'retry';
export interface ActionOption {
  action: ConnectionAction;
  label: string;
  primary?: boolean;
  /** Present when the action is shown but cannot be used yet; shown next to the control. */
  disabledReason?: string;
}
/**
 * The actions that make sense for a connection's current lifecycle and sync state. This is a
 * convenience for the user only: the server still authorizes and validates every action.
 */
export function connectionActions(
  c: Pick<ConnectionView, 'provider' | 'status'> & SyncFields,
  mode: string,
): ActionOption[] {
  const name = providerName(c.provider);
  // Live reconnection is implemented for Google Drive only (POST /workspace-api/connections/begin).
  const canBegin = mode === 'fixture' || c.provider === 'google-drive';
  const connect = (label: string): ActionOption => ({
    action: 'reconnect',
    label,
    primary: true,
    ...(canBegin
      ? {}
      : {
          disabledReason: 'Connecting ' + name + ' is not available here yet.',
        }),
  });
  const syncBlocked = (reason: string): ActionOption =>
    c.syncEnabled
      ? { action: 'pause_sync', label: 'Pause sync', disabledReason: reason }
      : { action: 'enable_sync', label: 'Enable sync', disabledReason: reason };
  switch (c.status) {
    case 'active': {
      const actions: ActionOption[] = [
        c.syncEnabled
          ? { action: 'pause_sync', label: 'Pause sync' }
          : { action: 'enable_sync', label: 'Enable sync', primary: true },
      ];
      if (c.syncEnabled && ['failed', 'partial'].includes(c.jobState))
        actions.push({
          action: 'retry',
          label: 'Retry failed sync',
          primary: true,
        });
      actions.push({ action: 'disconnect', label: 'Disconnect' });
      return actions;
    }
    case 'expired':
    case 'reconnect_required':
    case 'error':
      return [
        connect('Reconnect ' + name),
        syncBlocked('Reconnect ' + name + ' first.'),
        { action: 'disconnect', label: 'Disconnect' },
      ];
    case 'pending':
      return [
        connect('Continue connecting ' + name),
        syncBlocked('Finish connecting ' + name + ' first.'),
      ];
    case 'revoked':
      return [
        connect('Connect ' + name),
        syncBlocked('Connect ' + name + ' first.'),
      ];
    default:
      return [];
  }
}

const fields: Record<string, string> = {
  aims: 'Aim',
  methods: 'Method',
  keywords: 'Keyword',
  context: 'Context',
};
const classifications: Record<string, string> = {
  source: 'Source statement',
  inference: 'Inferred',
};
const proposalStates: Record<string, string> = {
  proposed: 'Suggested',
  accepted: 'Accepted',
  rejected: 'Rejected',
  superseded: 'Superseded',
  conflicting: 'Conflicts with the current profile',
};
export function proposalLabel(p: {
  field: string;
  classification: string;
  state: string;
}): string {
  return [
    fields[p.field] ?? 'Fact',
    classifications[p.classification] ?? 'Statement',
    proposalStates[p.state] ?? 'Status unknown',
  ].join(' · ');
}

/** Failure categories the UI distinguishes. Server text is never shown, only these sentences. */
export type FailureKind =
  | 'session'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'timeout'
  | 'invalid'
  | 'conflict'
  | 'unverified'
  | 'unavailable';
export const failureMessages: Record<FailureKind, string> = {
  session: 'Your session expired. Sign in again to continue.',
  forbidden: 'This action was refused. Reload the page and try again.',
  not_found:
    'This item was not found. It may have been deleted, or it is not available to your account.',
  rate_limited: 'Too many requests right now. Wait a moment and try again.',
  timeout: 'The request took too long and was stopped. Please try again.',
  invalid: 'Some details were not accepted. Check them and try again.',
  conflict:
    'Something changed since this page loaded. Reload and review the current version.',
  unverified:
    'We could not confirm who is signed in, so this page was not updated. Try again in a moment.',
  unavailable:
    'The workspace service is unavailable. Check your connection and try again in a moment.',
};
/** Specific domain outcomes keep their own explanation. */
const codeMessages: Record<string, string> = {
  VERSION_CONFLICT:
    'The project or source changed. Reload and review the current version.',
  STALE_PROJECT:
    'The project or source changed. Reload and review the current version.',
  SOURCE_UNAVAILABLE: 'This source is disconnected, unselected or unavailable.',
  REVIEW_REQUIRED:
    'Accepted context has an unavailable source. Review it before running a workflow.',
  REVIEW_CONFLICT:
    'This decision was already recorded or changed. Reload to see its current state.',
};
const codeKinds: Record<string, FailureKind> = {
  UNAUTHORIZED: 'session',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  PROJECT_NOT_FOUND: 'not_found',
  CONNECTION_NOT_FOUND: 'not_found',
  RATE_LIMITED: 'rate_limited',
  BUDGET_EXHAUSTED: 'rate_limited',
  CANCELLED: 'timeout',
  OPERATION_TIMEOUT: 'timeout',
  OPERATION_CANCELLED: 'timeout',
  INVALID_INPUT: 'invalid',
  SESSION_UNVERIFIED: 'unverified',
};
export function failureKind(
  status: number | undefined,
  code: string | undefined,
): FailureKind {
  if (code && code in codeKinds) return codeKinds[code]!;
  if (status === 401) return 'session';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 400 || status === 413 || status === 422) return 'invalid';
  if (status === 409) return 'conflict';
  return 'unavailable';
}
export function failureMessage(
  status: number | undefined,
  code: string | undefined,
): string {
  if (code && code in codeMessages) return codeMessages[code]!;
  return failureMessages[failureKind(status, code)];
}
