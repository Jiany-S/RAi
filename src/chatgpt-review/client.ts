import {
  nativeDownloadLabel,
  reviewIntakeSummary,
  reviewOutputCopy,
  type ReviewOutputDescription,
} from '../citation-projects/review-output-copy.js';
import { reviewPanelSchema, uncheckedEvidenceFindings } from './contracts.js';
import type {
  ExactPassage,
  ReviewDecision,
  ReviewExportKind,
  ReviewFinding,
  ReviewPanel,
} from './contracts.js';
import { reviewPanelStyles } from './styles.js';
import { presentReviewProgress } from './progress-presentation.js';
import {
  hasCorrection,
  missingSourceChangeReason,
  unchangedCorrectionReason,
} from './correction.js';
import {
  explanationSummary,
  findingGroup,
  findingLabel,
  preparedCoverage,
  publicSourceUrl,
  sourceNotes,
  textChange,
  type FindingGroup,
} from './presentation.js';

export interface ReviewToolResult {
  isError?: boolean;
  structuredContent?: unknown;
  _meta?: Record<string, unknown>;
  content?: readonly unknown[];
}
/** Host presentation context only; never manuscript data or authorization. */
export interface ReviewEnvironment {
  theme?: 'light' | 'dark';
  displayMode?: 'inline' | 'fullscreen';
  safeAreaInsets?: { top: number; right: number; bottom: number; left: number };
  styles?: { variables?: Readonly<Record<string, string>> };
}
/** Sanitized status only. No provider messages, URLs, tickets or capabilities. */
export interface ReviewDiagnostic {
  operation: 'refresh' | 'decision' | 'export' | 'intake';
  stage:
    | 'authority'
    | 'host-tool'
    | 'server'
    | 'panel-response'
    | 'file-helper'
    | 'download-receipt'
    | 'native-download'
    | 'direct-download';
  outcome: 'pending' | 'complete' | 'error' | 'rejected' | 'unavailable';
  transport?: 'mcp' | 'legacy';
  rpcCode?: number;
  serverCode?: string;
  clientCode?:
    | 'INVALID_PANEL_RESULT'
    | 'DECISION_NOT_CONFIRMED'
    | 'FILE_DOWNLOAD_URL_MISSING'
    | 'FILE_DOWNLOAD_URL_INVALID'
    | 'FILE_ID_MISSING'
    | 'FILE_REFERENCE_UNAVAILABLE';
  nativeAdvertised?: boolean;
  canTryDirect?: boolean;
}
export type ReviewAction =
  | { action: 'refresh'; handle: string }
  | {
      action: 'decision';
      handle: string;
      expectedVersion: number;
      findingId: string;
      decision: 'accept' | 'reject' | 'unresolved' | 'undo';
      idempotencyKey: string;
    }
  | {
      action: 'export';
      handle: string;
      kind: ReviewExportKind;
      expectedVersion?: number;
      delivery?: 'direct';
    };

export interface PreparedReviewDownload {
  handle: string;
  version: number;
  kind: ReviewExportKind;
  filename: string;
  expiresAt: string;
}

/** The host adapter owns OAuth, private UI capabilities, and file downloads. */
export interface ReviewBridge {
  subscribe(listener: (result: ReviewToolResult) => void): (() => void) | void;
  callAction(input: ReviewAction): Promise<ReviewToolResult>;
  deliverPreparedDownload?(input: {
    handle: string;
    expectedVersion: number;
    kind: ReviewExportKind;
  }): Promise<'native' | 'direct'>;
  discardPreparedDownload?(): void;
  getDiagnostic?(): ReviewDiagnostic | undefined;
  subscribeDiagnostic?(
    listener: (diagnostic: ReviewDiagnostic) => void,
  ): (() => void) | void;
  reopenReview?(handle: string): Promise<ReviewToolResult>;
  connect?(): Promise<void>;
  getEnvironment?(): ReviewEnvironment | undefined;
  subscribeEnvironment?(
    listener: (environment: ReviewEnvironment) => void,
  ): (() => void) | void;
  uploadManuscript?(file: File): Promise<ReviewToolResult | undefined>;
  uploadManuscriptFiles?(files: File[]): Promise<ReviewToolResult | undefined>;
  selectManuscript?(): Promise<ReviewToolResult | undefined>;
  getPendingIntake?(): { filenames: string[] } | undefined;
  retryIntake?(): Promise<ReviewToolResult | undefined>;
  importRepository?(url: string): Promise<ReviewToolResult | undefined>;
  requestDisplayMode?(mode: 'inline' | 'fullscreen'): Promise<unknown>;
  sendMessage?(text: string): Promise<unknown>;
  openSourceLink?(url: string): Promise<unknown>;
  supportsSourceLinks?(): boolean;
}

type Filter = 'all' | ReviewDecision;
type Busy = 'refresh' | 'decision' | 'export' | 'intake' | 'continue' | null;
type DecisionRequest = Extract<ReviewAction, { action: 'decision' }>;
type DecisionState =
  | {
      state:
        | 'saving'
        | 'checking'
        | 'saved'
        | 'unconfirmed'
        | 'changed'
        | 'auth'
        | 'stale';
    }
  | { state: 'not-saved'; reason?: string; recovery: 'retry' | 'refresh' };
type DecisionAttempt = DecisionState & { request: DecisionRequest };

const expectedDecision = {
  accept: 'accepted',
  reject: 'rejected',
  unresolved: 'unresolved',
  undo: 'pending',
} as const;

const authCodes = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'UI_CAPABILITY_REQUIRED',
  'UI_CAPABILITY_INVALID',
  'UI_CAPABILITY_EXPIRED',
]);

// Only pre-write refusals prove that this request was not saved. Storage,
// version-conflict and not-found errors can come from checks after persistence;
// confirm those outcomes through the existing read path before allowing a retry.
const decisionErrors: Readonly<
  Record<string, Extract<DecisionState, { state: 'not-saved' }>>
> = {
  REVIEW_BUSY: {
    state: 'not-saved',
    reason: 'The review is updating.',
    recovery: 'retry',
  },
  OWNED_REVIEW_BUSY: {
    state: 'not-saved',
    reason: 'The review is updating.',
    recovery: 'retry',
  },
  REVIEW_INVALID_INPUT: {
    state: 'not-saved',
    reason: 'RAi could not apply this decision to the current review.',
    recovery: 'refresh',
  },
  REVIEW_PROPOSAL_BLOCKED: {
    state: 'not-saved',
    reason: 'This correction needs more evidence before you can accept it.',
    recovery: 'refresh',
  },
  REVIEW_LIMIT: {
    state: 'not-saved',
    reason: 'This review reached its storage limit.',
    recovery: 'refresh',
  },
};

function decisionStatusCopy(status: DecisionState): string {
  switch (status.state) {
    case 'saving':
      return 'Saving…';
    case 'checking':
      return 'Not confirmed yet. Your decision may have been saved. Checking the current review…';
    case 'saved':
      return 'Saved.';
    case 'unconfirmed':
      return 'Not confirmed yet. Your decision may have been saved. Refresh to check the current review.';
    case 'changed':
      return 'Not confirmed yet. The saved review changed. Check the current decision before choosing again.';
    case 'auth':
      return 'Connection expired. Reconnect the RAi connection in this app, then refresh this review.';
    case 'stale':
      return 'Source changed. The manuscript or supporting papers changed. Start a fresh review in this app.';
    case 'not-saved':
      return status.reason ? 'Not saved. ' + status.reason : 'Not saved.';
  }
}

const resumeRequest =
  'Use RAi to find my saved reviews. Use rai_project_list if you need to identify the project, then use rai_review_list to list its saved reviews. If there is more than one match, ask me to choose by title and saved time. Reopen the chosen current review with rai_review_panel using its saved handle internally. Keep its version and decisions. Do not start a new review or import. If the source changed, tell me its decisions are kept as history.';

const manuscriptInputs = [
  reviewOutputCopy.manuscriptPdf,
  reviewOutputCopy.sourceZip,
  reviewOutputCopy.selectedSources,
] as const;
const decisionLabels: Record<ReviewDecision, string> = {
  pending: 'Not reviewed',
  accepted: 'Accepted',
  rejected: 'Rejected',
  unresolved: 'Unresolved',
};
const errorCopy: Record<string, string> = {
  UNAUTHORIZED:
    'Reconnect the RAi connection in this app, then refresh this review.',
  FORBIDDEN: 'This review is not available through the current RAi connection.',
  UI_CAPABILITY_REQUIRED:
    'Open the latest review card in this chat to save decisions.',
  UI_CAPABILITY_INVALID:
    'Open the latest review card in this chat to save decisions.',
  UI_CAPABILITY_EXPIRED:
    'Open the latest review card in this chat to save decisions.',
  REVIEW_STALE:
    'The manuscript or supporting papers changed. Start a new review of the current manuscript.',
  OWNED_REVIEW_STALE:
    'The manuscript or supporting papers changed. Start a new review of the current manuscript.',
  VERSION_CONFLICT:
    'The review changed while you were deciding. Check the current suggestion and try again.',
  REVIEW_VERSION_CONFLICT:
    'The review changed while you were deciding. Check the current suggestion and try again.',
  REVIEW_NOT_FOUND:
    'This review is no longer available. Ask the assistant to reopen or start the review.',
  OWNED_REVIEW_NOT_FOUND:
    'This review is no longer available. Ask the assistant to reopen or start the review.',
  OWNED_REVIEW_BUSY:
    'The review is updating. Your decision was not saved; try again shortly.',
  REVIEW_BUSY:
    'The review is updating. Your decision was not saved; try again shortly.',
  REVIEW_STORAGE_UNAVAILABLE:
    'Your decision could not be saved. Try again; your previous decision is unchanged.',
  STORAGE_UNAVAILABLE: 'The operation could not be saved. Try again shortly.',
  REVIEW_NO_ACCEPTED_EDITS:
    'Accept a supported correction before downloading source changes.',
  REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE:
    'These source changes could not be validated. Your saved review remains available.',
  UPLOAD_TOO_LARGE:
    'This file exceeds the upload limit. Choose a smaller manuscript file.',
  UNSUPPORTED_MEDIA_TYPE: 'Choose a manuscript PDF or LaTeX project ZIP.',
  FILE_REFERENCE_UNAVAILABLE:
    'The file could not be opened. Attach it to a new message or choose it again.',
  FILE_HOST_DENIED:
    'This uploaded file could not be opened. Your selection is kept; choose it again or attach it to your message.',
  MANUSCRIPT_FILES_TOO_LARGE:
    'Choose up to 32 manuscript files totaling 10 MB or less, or use the original project ZIP.',
  DOWNLOAD_UNAVAILABLE: 'The download could not start. Try the download again.',
  DOWNLOAD_EXPIRED: 'This download link expired. Prepare the file again.',
  DOWNLOAD_PREPARATION_FAILED:
    'The file could not be prepared. Try the download again.',
  DOWNLOAD_RECEIPT_INVALID:
    'The download link could not be validated. Refresh the review and try again.',
  DOWNLOAD_NATIVE_FAILED:
    'This app did not complete this download. Try again, or choose a direct download.',
  DOWNLOAD_NATIVE_REJECTED:
    'This app did not complete this download. Try again, or choose a direct download.',
  DOWNLOAD_DIRECT_FAILED:
    'The direct download could not be opened. Refresh the review and try again.',
  DOWNLOAD_DIRECT_REJECTED:
    'The direct download was not delivered. You can try again.',
  DOWNLOAD_METHOD_UNAVAILABLE:
    'File delivery is unavailable in this view. Reopen the review and try again.',
  UI_TOOL_CALL_FAILED:
    'The review request could not finish. Try again or reopen the review.',
  FILE_DOWNLOAD_URL_MISSING:
    'This app did not provide a download link for the selected file. Retry the import or choose the file again.',
  FILE_DOWNLOAD_URL_INVALID:
    'The selected file has no usable secure download link. Retry the import or choose the file again.',
  FILE_ID_MISSING:
    'The selected file could not be identified. Choose it again or attach the original manuscript.',
  INVALID_PANEL_RESULT:
    'The review response could not be validated. Reopen the review to check its saved state.',
  GITHUB_ACCESS_REQUIRED:
    'This repository needs access. Use a public repository or attach its source ZIP.',
  GITHUB_REPOSITORY_NOT_FOUND:
    'This repository could not be opened. Check the link or attach its source ZIP.',
  CANCELLED: 'The operation was interrupted. You can try again.',
};
const staleCodes = new Set(['REVIEW_STALE', 'OWNED_REVIEW_STALE']);
const sourceLinkFailureCopy =
  'The source could not be opened. Try its link again; your saved review is unchanged.';

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function errorCode(value: unknown): string | undefined {
  if (value instanceof Error && /^[A-Z][A-Z0-9_]{1,100}$/u.test(value.message))
    return value.message;
  const object = record(value);
  if (!object) return undefined;
  if (
    typeof object.code === 'string' &&
    /^[A-Z][A-Z0-9_]{1,100}$/u.test(object.code)
  )
    return object.code;
  const structured = record(object.structuredContent);
  if (structured) {
    const code = errorCode(structured);
    if (code) return code;
  }
  if (Array.isArray(object.content)) {
    for (const item of object.content) {
      const text = record(item);
      if (text?.type !== 'text' || typeof text.text !== 'string') continue;
      try {
        const code = errorCode(JSON.parse(text.text));
        if (code) return code;
      } catch {
        // Provider messages and arbitrary source text never become UI error copy.
      }
    }
  }
  return undefined;
}

function locatorText(passage: ExactPassage): string {
  const locator = passage.locator;
  switch (locator.kind) {
    case 'pdf':
      return `${locator.filename} · Physical page ${locator.physicalPage}`;
    case 'tex':
      return `${locator.file} · ${locator.startLine === locator.endLine ? 'Line ' + locator.startLine : 'Lines ' + locator.startLine + '–' + locator.endLine}`;
    case 'web':
      return locator.label;
  }
}

let keySequence = 0;
function requestKey(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `review-${Date.now()}-${++keySequence}`
  );
}

export interface ReviewPanelOptions {
  /** Set to zero for controlled embedding; active preparations otherwise refresh in place. */
  refreshIntervalMs?: number;
  /** Conversation payloads are snapshots; the actual host verifies current saved state on mount. */
  verifyOnConnect?: boolean;
}

/** Actual component controller. Importing this module does not create UI or contact a service. */
export class ReviewPanelClient {
  private panel: ReviewPanel | undefined;
  private hasCapability = false;
  private filter: Filter = 'all';
  private group: FindingGroup | 'all' = 'all';
  private selectedId: string | undefined;
  private navigationRevision = 0;
  private decisionNavigation:
    { request: DecisionRequest; revision: number } | undefined;
  private navigationFocus: string | undefined;
  private busy: Busy = null;
  private decisionAttempt: DecisionAttempt | undefined;
  private lastAnnouncedDecision: DecisionAttempt | undefined;
  private continuation: Readonly<ReviewPanel['ref']> | undefined;
  private message = '';
  private error = '';
  private diagnostic: ReviewDiagnostic | undefined;
  private failedDownload:
    { handle: string; kind: ReviewExportKind } | undefined;
  private preparedDownload: PreparedReviewDownload | undefined;
  private freshness: 'snapshot' | 'checking' | 'current' | 'failed' =
    'snapshot';
  private readonly verifyOnConnect: boolean;
  private blocked: 'stale' | 'auth' | null = null;
  private expanded = false;
  private repository = '';
  private repositoryInvalid = false;
  private selectedFiles: File[] = [];
  private fileInput: HTMLInputElement | undefined;
  private intakeReceiptState:
    'received' | 'processing' | 'ready' | 'partial' | undefined;
  private preparation:
    { state: 'needs-input' | 'partial'; messages: string[] } | undefined;
  private unsubscribe: (() => void) | undefined;
  private unsubscribeEnvironment: (() => void) | undefined;
  private unsubscribeDiagnostic: (() => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private connected = false;
  private readonly focusable = new Map<string, HTMLElement>();
  private sourceNavigationAttempt = 0;
  private readonly attempts = new Map<string, string>();
  private readonly openDetails = new Set<string>();
  private readonly renderedDetails = new Map<string, HTMLDetailsElement>();
  private pendingFocus: string | undefined;
  private readonly doc: Document;
  private readonly shell: HTMLElement;
  private readonly status: HTMLElement;
  private readonly announcement: HTMLElement;
  private lastStatusMessage = '';
  private previousReviewStatus:
    | { handle: string; pending: number; saveFailed: boolean; stale: boolean }
    | undefined;
  private readonly alert: HTMLElement;
  private readonly body: HTMLElement;
  private readonly refreshIntervalMs: number;

  constructor(
    private readonly root: HTMLElement,
    private readonly bridge: ReviewBridge,
    options: ReviewPanelOptions = {},
  ) {
    this.doc = root.ownerDocument;
    this.refreshIntervalMs = options.refreshIntervalMs ?? 5000;
    this.verifyOnConnect = options.verifyOnConnect ?? false;
    const style = this.make('style');
    style.textContent = reviewPanelStyles;
    this.shell = this.make('main', undefined, 'rai-shell');
    this.shell.setAttribute('aria-label', 'RAi citation review');
    this.status = this.make('p', '', 'rai-status');
    this.announcement = this.make('p', '', 'rai-screen-reader');
    this.announcement.setAttribute('role', 'status');
    this.announcement.setAttribute('aria-live', 'polite');
    this.announcement.setAttribute('aria-atomic', 'true');
    this.alert = this.make('p', '', 'rai-error');
    this.alert.setAttribute('role', 'alert');
    this.alert.hidden = true;
    this.body = this.make('div');
    root.classList.add('rai-app');
    root.replaceChildren(style, this.shell);
    this.shell.append(this.announcement, this.body);
    this.updateEnvironment(bridge.getEnvironment?.());
    this.unsubscribeEnvironment =
      bridge.subscribeEnvironment?.((environment) =>
        this.updateEnvironment(environment),
      ) ?? undefined;
    this.unsubscribe =
      bridge.subscribe((result) => this.receive(result)) ?? undefined;
    this.unsubscribeDiagnostic =
      bridge.subscribeDiagnostic?.((diagnostic) => {
        if (this.disposed) return;
        this.diagnostic = diagnostic;
        if (
          this.busy === 'export' &&
          diagnostic.operation === 'export' &&
          diagnostic.outcome === 'pending'
        ) {
          if (diagnostic.stage === 'native-download')
            this.message = 'Waiting for this app’s download response…';
          if (diagnostic.stage === 'direct-download')
            this.message = 'Waiting for the direct download to open…';
          this.render();
        }
      }) ?? undefined;
    this.render();
  }

  async start(): Promise<void> {
    try {
      await this.bridge.connect?.();
      if (this.disposed) return;
      this.updateEnvironment(this.bridge.getEnvironment?.());
      this.connected = true;
      this.render();
      if (
        this.verifyOnConnect &&
        this.panel &&
        this.hasCapability &&
        this.freshness === 'snapshot'
      )
        await this.refresh(true);
    } catch (error) {
      this.fail(
        error,
        'RAi could not connect. Try reopening the review in this chat.',
      );
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.preparedDownload = undefined;
    this.bridge.discardPreparedDownload?.();
    this.unsubscribe?.();
    this.unsubscribeEnvironment?.();
    this.unsubscribeDiagnostic?.();
    if (this.timer) clearTimeout(this.timer);
  }

  receive(result: ReviewToolResult): void {
    if (this.disposed) return;
    // The action call also returns its own error after the bridge broadcasts it.
    if (
      result.isError &&
      (this.busy === 'decision' ||
        (this.busy === 'refresh' && this.needsDecisionCheck()))
    )
      return;
    const applied = this.apply(result);
    if (result.isError)
      this.fail(result, 'The review could not load. Try refreshing.');
    else {
      this.render();
      if (
        applied &&
        this.verifyOnConnect &&
        this.connected &&
        this.freshness === 'snapshot' &&
        !this.busy &&
        this.hasCapability
      )
        void this.refresh(true);
    }
  }

  private updateEnvironment(environment: ReviewEnvironment | undefined): void {
    if (!environment || this.disposed) return;
    if (environment.theme === 'light' || environment.theme === 'dark') {
      this.root.setAttribute('data-theme', environment.theme);
      this.root.style.colorScheme = environment.theme;
    }
    if (environment.safeAreaInsets) {
      for (const [side, value] of Object.entries(environment.safeAreaInsets)) {
        if (
          ['top', 'right', 'bottom', 'left'].includes(side) &&
          Number.isFinite(value) &&
          value >= 0 &&
          value <= 1000
        )
          this.root.style.setProperty(`--rai-safe-${side}`, `${value}px`);
      }
    }
    const variables = environment.styles?.variables;
    const allowed = new Set([
      '--color-background-primary',
      '--color-background-secondary',
      '--color-background-tertiary',
      '--color-text-primary',
      '--color-text-secondary',
      '--color-text-tertiary',
      '--color-border-primary',
      '--color-border-secondary',
      '--color-border-tertiary',
      '--font-sans',
      '--font-mono',
      '--font-text-sm-size',
      '--font-text-md-size',
    ]);
    for (const [key, value] of Object.entries(variables ?? {})) {
      if (allowed.has(key) && typeof value === 'string' && value.length <= 2000)
        this.root.style.setProperty(key, value);
    }
    if (
      environment.displayMode &&
      this.expanded !== (environment.displayMode === 'fullscreen')
    ) {
      this.expanded = environment.displayMode === 'fullscreen';
      this.render();
    }
  }

  private make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    className?: string,
  ): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  private button(
    label: string,
    key: string,
    action: () => void | Promise<void>,
    className = 'rai-button',
  ): HTMLButtonElement {
    const button = this.make('button', label, className);
    button.type = 'button';
    button.setAttribute('data-focus-key', key);
    button.addEventListener('click', () => {
      if (!button.disabled) void action();
    });
    this.focusable.set(key, button);
    return button;
  }

  private apply(result: ReviewToolResult, expectedHandle?: string): boolean {
    if (this.disposed) return false;
    if (expectedHandle && this.panel?.ref.handle !== expectedHandle)
      return false;
    const meta = result._meta;
    const parsed = reviewPanelSchema.safeParse(meta?.panel);
    if (!parsed.success) return false;
    const next = parsed.data;
    if (expectedHandle && next.ref.handle !== expectedHandle) return false;
    const same = this.panel?.ref.handle === next.ref.handle;
    if (same && this.blocked === 'stale' && next.state !== 'stale')
      return false;
    if (same && this.blocked === 'auth' && !expectedHandle) return false;
    if (same && this.panel && next.ref.version < this.panel.ref.version)
      return false;
    if (
      this.preparedDownload &&
      (this.preparedDownload.handle !== next.ref.handle ||
        this.preparedDownload.version !== next.ref.version ||
        !['ready', 'partial'].includes(next.state))
    ) {
      this.preparedDownload = undefined;
      this.bridge.discardPreparedDownload?.();
    }
    if (!same) {
      this.filter = 'all';
      this.group = 'all';
      this.selectedId = undefined;
      this.navigationRevision++;
      this.decisionNavigation = undefined;
      this.navigationFocus = undefined;
      this.hasCapability = false;
      this.attempts.clear();
      this.decisionAttempt = undefined;
      this.openDetails.clear();
      this.renderedDetails.clear();
      this.preparation = undefined;
      this.freshness = 'snapshot';
      this.failedDownload = undefined;
    }
    if (meta && Object.prototype.hasOwnProperty.call(meta, 'uiCapability'))
      this.hasCapability =
        typeof meta.uiCapability === 'string' && meta.uiCapability.length > 0;
    if (
      this.continuation &&
      (this.continuation.handle !== next.ref.handle ||
        this.continuation.version !== next.ref.version)
    ) {
      // A host reply for an older reference must not lock the newly shown review.
      this.continuation = undefined;
      if (this.busy === 'continue') this.busy = null;
      this.announcement.textContent = '';
      this.lastStatusMessage = '';
    }
    this.panel = next;
    this.intakeReceiptState = undefined;
    this.blocked = null;
    if (!this.busy) {
      this.error = '';
      this.message = '';
    }
    this.scheduleRefresh();
    return true;
  }

  private fail(value: unknown, fallback: string): void {
    if (this.disposed) return;
    const code = errorCode(value);
    this.diagnostic = this.bridge.getDiagnostic?.();
    if (code === 'INVALID_PANEL_RESULT' || code === 'DECISION_NOT_CONFIRMED')
      this.diagnostic = {
        ...this.diagnostic,
        operation: this.busy === 'decision' ? 'decision' : 'refresh',
        stage: 'panel-response',
        outcome: 'error',
        clientCode: code,
      };
    this.error = (code && errorCopy[code]) || fallback;
    this.message = '';
    if (code && staleCodes.has(code)) this.blocked = 'stale';
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') this.blocked = 'auth';
    if (this.blocked && this.timer) clearTimeout(this.timer);
    this.render();
  }

  private scheduleRefresh(): void {
    if (this.timer) clearTimeout(this.timer);
    const panel = this.panel;
    if (
      this.disposed ||
      this.blocked ||
      this.decisionAttempt?.state === 'unconfirmed' ||
      !this.hasCapability ||
      this.refreshIntervalMs <= 0 ||
      !panel ||
      !['preparing', 'reviewing'].includes(panel.state)
    )
      return;
    this.timer = setTimeout(() => {
      if (this.doc.visibilityState !== 'hidden' && !this.busy)
        void this.refresh(true);
      else this.scheduleRefresh();
    }, this.refreshIntervalMs);
  }

  private needsDecisionCheck(): boolean {
    return (
      this.decisionAttempt?.state === 'checking' ||
      this.decisionAttempt?.state === 'unconfirmed'
    );
  }

  private async refresh(quiet = false): Promise<void> {
    if (!this.panel || this.busy || this.disposed) return;
    const handle = this.panel.ref.handle;
    const attempt = this.decisionAttempt;
    const checking =
      attempt && this.needsDecisionCheck() ? attempt.request : undefined;
    this.busy = 'refresh';
    if (checking)
      this.decisionAttempt = { request: checking, state: 'checking' };
    if (this.verifyOnConnect && this.freshness !== 'current')
      this.freshness = 'checking';
    if (!quiet || checking) {
      this.error = '';
      this.message = checking ? '' : 'Refreshing review…';
    }
    this.render();
    try {
      const result = await this.bridge.callAction({
        action: 'refresh',
        handle,
      });
      if (this.disposed || this.panel?.ref.handle !== handle) return;
      if (result.isError) throw result;
      if (!this.apply(result, handle)) throw new Error('INVALID_PANEL_RESULT');
      this.freshness = 'current';
      this.error = '';
      if (checking) this.finishDecisionCheck(checking);
      else {
        if (
          attempt?.state === 'auth' ||
          (attempt?.state === 'not-saved' &&
            (attempt.recovery === 'refresh' ||
              attempt.request.expectedVersion !== this.panel?.ref.version))
        )
          this.decisionAttempt = undefined;
        this.message = quiet ? '' : 'Review is up to date.';
      }
    } catch (error) {
      if (this.panel?.ref.handle === handle) {
        if (this.verifyOnConnect) this.freshness = 'failed';
        if (checking)
          this.showDecisionFailure(checking, errorCode(error), true);
        else
          this.fail(
            error,
            'The latest saved state could not be checked. Reopen the review or try refreshing again.',
          );
      }
    } finally {
      this.busy = null;
      if (!this.disposed) {
        this.render();
        this.scheduleRefresh();
      }
    }
  }

  private decisionIsSaved(request: DecisionRequest): boolean {
    return (
      this.panel?.ref.handle === request.handle &&
      this.panel.saved.state === 'saved' &&
      this.panel.findings.find((item) => item.id === request.findingId)
        ?.decision === expectedDecision[request.decision]
    );
  }

  private confirmDecision(request: DecisionRequest): void {
    this.decisionAttempt = { request, state: 'saved' };
    this.message =
      request.decision === 'undo'
        ? 'Decision undone · saved.'
        : `${decisionLabels[expectedDecision[request.decision]]} · saved.`;
    this.error = '';
    const navigation = this.decisionNavigation;
    if (navigation?.request !== request) return;
    this.decisionNavigation = undefined;
    const panel = this.panel;
    if (
      !panel ||
      request.decision === 'undo' ||
      navigation.revision !== this.navigationRevision ||
      this.selectedId !== request.findingId ||
      !this.canDecide()
    )
      return;
    const index = panel.findings.findIndex(
      (item) => item.id === request.findingId,
    );
    const next = [
      ...panel.findings.slice(index + 1),
      ...panel.findings.slice(0, index),
    ].find(
      (item) =>
        this.inFindingView(item, panel) &&
        ((this.filter !== 'all' && this.filter !== 'pending') ||
          item.decision === 'pending'),
    );
    if (!next) {
      this.message +=
        this.filter === 'all' || this.filter === 'pending'
          ? ' No more pending findings in this view.'
          : ' No more findings in this view.';
      return;
    }
    this.selectedId = next.id;
    // Replacing the disabled decision row during saving leaves browser focus on
    // body. Preserve the submitted control's pending focus in that case only.
    const focused =
      this.doc.activeElement?.getAttribute('data-focus-key') ??
      (this.doc.activeElement === this.doc.body
        ? this.pendingFocus
        : undefined);
    if (
      focused &&
      [
        `${request.decision}-${request.findingId}`,
        `retry-decision-${request.findingId}`,
        `refresh-decision-${request.findingId}`,
      ].includes(focused)
    )
      this.navigationFocus = `finding-heading-${next.id}`;
  }

  private finishDecisionCheck(request: DecisionRequest): void {
    const panel = this.panel;
    if (panel?.state === 'stale')
      this.showDecisionFailure(request, 'REVIEW_STALE', true);
    else if (this.decisionIsSaved(request)) this.confirmDecision(request);
    else if (panel?.saved.state !== 'saved')
      this.decisionAttempt = { request, state: 'unconfirmed' };
    else if (
      panel.ref.version !== request.expectedVersion ||
      !panel.findings.some((item) => item.id === request.findingId)
    )
      this.decisionAttempt = { request, state: 'changed' };
    else
      this.decisionAttempt = { request, state: 'not-saved', recovery: 'retry' };
  }

  private showDecisionFailure(
    request: DecisionRequest,
    code: string | undefined,
    checked = false,
  ): void {
    this.message = '';
    this.diagnostic = this.bridge.getDiagnostic?.();
    if (code && staleCodes.has(code)) {
      this.blocked = 'stale';
      this.decisionAttempt = { request, state: 'stale' };
    } else if (code && authCodes.has(code)) {
      this.blocked = 'auth';
      this.decisionAttempt = { request, state: 'auth' };
    } else {
      const known =
        !checked && code && Object.hasOwn(decisionErrors, code)
          ? decisionErrors[code]
          : undefined;
      this.decisionAttempt = {
        request,
        ...(known ?? { state: checked ? 'unconfirmed' : 'checking' }),
      };
    }
  }

  private decisionKey(
    handle: string,
    version: number,
    findingId: string,
    action: DecisionRequest['decision'],
  ): string {
    return [handle, version, findingId, action].join(':');
  }

  private canRetryDecision(
    attempt: DecisionAttempt,
    finding: ReviewFinding,
  ): boolean {
    const { request } = attempt;
    const panel = this.panel;
    return (
      !!panel &&
      panel.ref.handle === request.handle &&
      panel.ref.version === request.expectedVersion &&
      this.attempts.get(
        this.decisionKey(
          request.handle,
          request.expectedVersion,
          finding.id,
          request.decision,
        ),
      ) === request.idempotencyKey &&
      this.canDecide() &&
      finding.decision !== expectedDecision[request.decision] &&
      (request.decision !== 'accept' ||
        (!!finding.proposal?.canAccept &&
          hasCorrection(finding.proposal, panel.manuscript.format)))
    );
  }

  private async decide(
    finding: ReviewFinding,
    action: DecisionRequest['decision'],
    reference: { handle: string; version: number },
  ): Promise<void> {
    if (
      this.disposed ||
      !this.panel ||
      this.panel.ref.handle !== reference.handle ||
      this.panel.ref.version !== reference.version ||
      this.busy ||
      !this.canDecide() ||
      this.needsDecisionCheck() ||
      (action === 'accept' &&
        (!finding.proposal?.canAccept ||
          !hasCorrection(finding.proposal, this.panel.manuscript.format)))
    )
      return;
    const { handle, version } = this.panel.ref;
    const key = this.decisionKey(handle, version, finding.id, action);
    let idempotencyKey = this.attempts.get(key);
    if (!idempotencyKey) {
      idempotencyKey = requestKey();
      if (this.attempts.size >= 32) this.attempts.clear();
      this.attempts.set(key, idempotencyKey);
    }
    const request: DecisionRequest = {
      action: 'decision',
      handle,
      expectedVersion: version,
      findingId: finding.id,
      decision: action,
      idempotencyKey,
    };
    this.decisionNavigation = { request, revision: this.navigationRevision };
    this.busy = 'decision';
    this.decisionAttempt = { request, state: 'saving' };
    this.error = '';
    this.message = 'Saving decision…';
    this.render();
    try {
      const result = await this.bridge.callAction(request);
      if (this.disposed || this.panel?.ref.handle !== handle) return;
      if (result.isError) this.showDecisionFailure(request, errorCode(result));
      else if (!this.apply(result, handle))
        this.showDecisionFailure(request, undefined);
      else if (this.panel?.state === 'stale')
        this.showDecisionFailure(request, 'REVIEW_STALE');
      else if (this.decisionIsSaved(request)) this.confirmDecision(request);
      else this.showDecisionFailure(request, undefined);
    } catch (error) {
      if (!this.disposed && this.panel?.ref.handle === handle)
        this.showDecisionFailure(request, errorCode(error));
    } finally {
      this.busy = null;
      if (!this.disposed) {
        if (
          this.decisionAttempt?.request === request &&
          this.decisionAttempt.state === 'checking'
        )
          await this.refresh(true);
        else {
          this.render();
          this.scheduleRefresh();
        }
      }
    }
  }

  private async download(
    kind: ReviewExportKind,
    delivery?: 'direct',
    reference = this.panel ? { ...this.panel.ref } : undefined,
  ): Promise<void> {
    if (
      this.disposed ||
      !this.panel ||
      !reference ||
      this.busy ||
      !this.canDecide() ||
      reference.handle !== this.panel.ref.handle ||
      reference.version !== this.panel.ref.version
    )
      return;
    const handle = this.panel.ref.handle;
    this.preparedDownload = undefined;
    this.busy = 'export';
    this.error = '';
    this.failedDownload = undefined;
    this.message = 'Preparing download…';
    this.render();
    try {
      const result = await this.bridge.callAction({
        action: 'export',
        handle,
        kind,
        ...(this.bridge.deliverPreparedDownload
          ? { expectedVersion: reference.version }
          : {}),
        ...(delivery ? { delivery } : {}),
      });
      if (this.disposed || this.panel?.ref.handle !== handle) return;
      this.apply(result, handle);
      if (result.isError) throw result;
      if (this.panel.ref.version !== reference.version) return;
      if (result._meta?.downloadDelivery === 'prepared') {
        const file = record(result._meta.preparedDownload);
        if (
          !file ||
          file.handle !== handle ||
          file.version !== reference.version ||
          file.kind !== kind ||
          typeof file.filename !== 'string' ||
          typeof file.expiresAt !== 'string' ||
          !Number.isFinite(Date.parse(file.expiresAt))
        )
          throw Error('DOWNLOAD_RECEIPT_INVALID');
        this.preparedDownload = {
          handle,
          version: reference.version,
          kind,
          filename: file.filename,
          expiresAt: file.expiresAt,
        };
        this.message =
          'Your file is ready. Choose Download prepared file below.';
        return;
      }
      this.message =
        result._meta?.downloadDelivery === 'direct'
          ? 'Direct download requested.'
          : 'Download requested.';
    } catch (error) {
      if (this.panel?.ref.handle === handle) {
        this.failedDownload = { handle, kind };
        this.fail(
          error,
          'The download could not start. Your saved review is unchanged; try again.',
        );
      }
    } finally {
      this.busy = null;
      if (!this.disposed) this.render();
    }
  }

  private async deliverDownload(file: PreparedReviewDownload): Promise<void> {
    if (
      this.disposed ||
      this.busy ||
      !this.canDecide() ||
      this.preparedDownload !== file ||
      !this.bridge.deliverPreparedDownload ||
      this.panel?.ref.handle !== file.handle ||
      this.panel.ref.version !== file.version
    )
      return;
    this.preparedDownload = undefined;
    this.busy = 'export';
    this.error = '';
    try {
      // Invoke the host in this click's call stack, before rendering or awaiting.
      const delivery = this.bridge.deliverPreparedDownload({
        handle: file.handle,
        expectedVersion: file.version,
        kind: file.kind,
      });
      this.message = 'Waiting for the download response…';
      this.render();
      await delivery;
      if (
        this.panel?.ref.handle === file.handle &&
        this.panel.ref.version === file.version
      )
        this.message = 'Download requested. Check your browser’s downloads.';
    } catch (error) {
      if (
        this.panel?.ref.handle === file.handle &&
        this.panel.ref.version === file.version
      ) {
        this.failedDownload = { handle: file.handle, kind: file.kind };
        this.fail(
          error,
          'The download was not completed. Prepare the file again.',
        );
      }
    } finally {
      this.busy = null;
      if (!this.disposed) this.render();
    }
  }

  private async reopenReview(): Promise<void> {
    if (!this.panel || !this.bridge.reopenReview || this.busy) return;
    const handle = this.panel.ref.handle;
    this.busy = 'refresh';
    this.error = '';
    this.message = 'Reopening the current saved review…';
    this.render();
    try {
      const result = await this.bridge.reopenReview(handle);
      if (this.panel?.ref.handle !== handle || this.disposed) return;
      const applied = this.apply(result, handle);
      if (result.isError) throw result;
      if (!applied) throw Error('INVALID_PANEL_RESULT');
      this.freshness = 'current';
      if (this.decisionAttempt?.state === 'auth')
        this.decisionAttempt = undefined;
      this.diagnostic = undefined;
      this.failedDownload = undefined;
      this.message = 'Current saved review reopened.';
    } catch (error) {
      if (this.panel?.ref.handle === handle && !this.disposed) {
        if (this.verifyOnConnect) this.freshness = 'failed';
        this.fail(
          error,
          'The current review could not reopen. Try reconnecting the RAi connection in this app.',
        );
      }
    } finally {
      this.busy = null;
      if (!this.disposed) this.render();
    }
  }

  private async intake(
    action: () => Promise<ReviewToolResult | undefined>,
    message: string,
  ): Promise<void> {
    if (this.busy || this.disposed) return;
    const previousMessage = this.message,
      previousError = this.error;
    this.busy = 'intake';
    this.error = '';
    this.message = message;
    this.render();
    try {
      const result = await action();
      if (this.disposed) return;
      if (result?.isError) throw result;
      if (result) {
        this.apply(result);
        const intake = record(record(result.structuredContent)?.result);
        const handoff = intake?.status === 'handoff_requested';
        const preparation = record(intake?.preparation);
        const preparationState =
          intake?.status === 'needs_input' ? 'needs-input' : preparation?.state;
        if (
          preparationState === 'needs-input' ||
          preparationState === 'partial'
        ) {
          const issues = Array.isArray(preparation?.issues)
            ? preparation.issues
            : [];
          const limits = Array.isArray(preparation?.limitations)
            ? preparation.limitations
            : [];
          this.preparation = {
            state: preparationState,
            messages: [
              ...issues.map((issue) => record(issue)?.message),
              ...limits,
            ]
              .filter((item): item is string => typeof item === 'string')
              .slice(0, 12)
              .map((item) => item.slice(0, 1000)),
          };
        } else this.preparation = undefined;
        if (preparationState === 'needs-input') {
          this.error =
            'The manuscript needs its original filenames or missing source files. Choose the complete file set or the original project ZIP, then try again.';
          this.message = '';
          return;
        }
        const receipt = record(intake?.receipt);
        const state = receipt?.state;
        if (this.panel) {
          this.message = '';
        } else if (handoff) {
          this.message =
            'Asked the assistant to open the selected repository through connected GitHub. The manuscript has not been imported yet.';
        } else if (state === 'received' || state === 'processing') {
          this.intakeReceiptState = state;
          this.message = 'Waiting for manuscript text to be extracted.';
        } else if (state === 'ready' || state === 'partial') {
          this.intakeReceiptState = state;
          this.message =
            state === 'partial' || preparationState === 'partial'
              ? 'Ready to review the available text. Ask the assistant to review the manuscript.'
              : 'Ready to review. Ask the assistant to review the manuscript.';
        } else if (state === 'blocked' || state === 'failed') {
          this.error =
            receipt?.errorCode === 'SCANNED_OR_EMPTY'
              ? 'This PDF has no searchable text. Upload a PDF with selectable text.'
              : 'The manuscript text could not be extracted. Choose the original source files or a readable manuscript.';
          this.message = '';
          return;
        } else {
          this.message =
            'Ask the assistant to prepare the manuscript for review.';
        }
        this.selectedFiles = [];
        if (this.fileInput) this.fileInput.value = '';
      } else {
        this.message = previousMessage;
        this.error = previousError;
      }
    } catch (error) {
      this.fail(
        error,
        'The manuscript could not be added. Your selection is kept so you can try again.',
      );
    } finally {
      this.busy = null;
      if (!this.disposed) this.render();
    }
  }

  private async uploadSelection(): Promise<void> {
    if (!this.selectedFiles.length || this.busy) return;
    if (
      this.selectedFiles.length > 32 ||
      this.selectedFiles.reduce((bytes, file) => bytes + file.size, 0) >
        10 * 1024 * 1024
    ) {
      this.error =
        'Choose up to 32 manuscript files totaling 10 MB or less, or use the original project ZIP.';
      this.render();
      return;
    }
    const files = this.selectedFiles.slice();
    if (this.bridge.uploadManuscriptFiles)
      await this.intake(
        () => this.bridge.uploadManuscriptFiles!(files),
        'Uploading manuscript…',
      );
    else if (this.bridge.uploadManuscript && files[0])
      await this.intake(
        () => this.bridge.uploadManuscript!(files[0]!),
        'Uploading manuscript…',
      );
  }

  private async importRepository(): Promise<void> {
    const value = this.repository.trim();
    let url: URL;
    try {
      if (
        value
          .split(/[?#]/u, 1)[0]!
          .split('/')
          .some((part) => part === '.' || part === '..')
      )
        throw new Error();
      url = new URL(value);
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        url.protocol !== 'https:' ||
        url.hostname !== 'github.com' ||
        url.username ||
        url.password ||
        parts.length < 2
      )
        throw new Error();
    } catch {
      this.repositoryInvalid = true;
      this.error =
        'Enter a GitHub repository link, such as https://github.com/author/manuscript.';
      this.render();
      this.focusable.get('repository')?.focus({ preventScroll: true });
      return;
    }
    if (this.bridge.importRepository)
      await this.intake(
        () => this.bridge.importRepository!(url.href),
        'Opening repository…',
      );
    else if (this.bridge.sendMessage)
      await this.intake(async () => {
        await this.bridge.sendMessage!(
          `Use RAi to review the manuscript in this GitHub repository: ${url.href}`,
        );
        return undefined;
      }, 'Asking the assistant to open the repository…');
  }

  private canContinueReview(panel: ReviewPanel): boolean {
    if (this.disposed || (this.verifyOnConnect && this.freshness !== 'current'))
      return false;
    if (!['reviewing', 'partial', 'ready'].includes(panel.state)) return false;
    const coverage = preparedCoverage(panel.progress);
    // A legacy reviewing state is an explicit server indication of remaining work.
    // A partial state alone only describes scope/evidence limits, not more text.
    return coverage.remaining === null
      ? panel.state === 'reviewing'
      : coverage.remaining > 0 || uncheckedEvidenceFindings(panel).length > 0;
  }

  private async requestResume(): Promise<void> {
    if (!this.bridge.sendMessage || this.busy || this.disposed || this.panel)
      return;
    this.busy = 'continue';
    this.error = '';
    this.message = 'Asking ChatGPT to find your saved reviews…';
    this.render();
    try {
      await this.bridge.sendMessage(resumeRequest);
      this.message = this.panel
        ? ''
        : 'Continue in ChatGPT to choose or reopen your saved review.';
    } catch {
      this.fail(
        undefined,
        "Couldn't send the request. Try again or ask ChatGPT to reopen your saved review.",
      );
    } finally {
      this.busy = null;
      if (!this.disposed) this.render();
    }
  }

  private async continueReview(
    reference: Readonly<ReviewPanel['ref']>,
  ): Promise<void> {
    if (
      !this.bridge.sendMessage ||
      !this.panel ||
      this.panel.ref.handle !== reference.handle ||
      this.panel.ref.version !== reference.version ||
      this.busy ||
      this.blocked ||
      !this.canContinueReview(this.panel)
    )
      return;
    const attempt = { ...reference };
    this.continuation = attempt;
    const current = () =>
      !this.disposed &&
      this.continuation === attempt &&
      this.panel?.ref.handle === attempt.handle &&
      this.panel.ref.version === attempt.version &&
      !this.blocked;
    this.busy = 'continue';
    this.error = '';
    this.message = 'Requesting more text review…';
    this.render();
    try {
      if (!current()) return;
      await this.bridge.sendMessage(
        'Complete all remaining prepared manuscript text in the saved RAi review already open in this panel. Preserve my saved decisions and the same review and findings. Start with rai_review_work, then save and assess each batch using rai_review_record with includeNextBatch:true when the tool schema exposes that option; otherwise alternate work and record. If a save is rejected for request size, reissue from the saved checkpoint using rai_review_work, record the new ID, and omit includeNextBatch while recovering. Use maxUnits:1 when available and needed. Continue until the server reports remainingPrepared:0 and batch:null. Then finish every unchecked pending citation concern using rai_review_source and rai_review_propose until traversal.evidence.unchecked is zero. Record unavailable or insufficient evidence honestly without a supported edit, preserve researcher decisions, and show the updated panel. Zero remaining paragraphs does not finish outstanding evidence work. Do not end after one or two batches, a saved checkpoint or an unresolved citation question. If an actual host/tool limit or error prevents completion, report its concrete reason and the remaining count.',
      );
      if (current())
        this.message = 'Continuation requested. Your saved decisions are kept.';
    } catch (error) {
      if (current())
        this.fail(
          error,
          'The request could not be sent. Ask the assistant to continue this review.',
        );
    } finally {
      if (this.continuation === attempt) {
        this.continuation = undefined;
        this.busy = null;
        if (!this.disposed) this.render();
      }
    }
  }

  private canDecide(): boolean {
    return (
      !!this.panel &&
      this.hasCapability &&
      !this.blocked &&
      (!this.verifyOnConnect || this.freshness === 'current') &&
      !['stale', 'failed', 'preparing', 'needs-input'].includes(
        this.panel.state,
      )
    );
  }

  private render(): void {
    if (this.disposed) return;
    const scrolling = this.doc.scrollingElement;
    const scrollTop = scrolling?.scrollTop ?? 0;
    for (const [key, details] of this.renderedDetails) {
      if (details.open) this.openDetails.add(key);
      else this.openDetails.delete(key);
    }
    this.renderedDetails.clear();
    const focused = this.doc.activeElement;
    const navigationFocus = this.navigationFocus;
    this.navigationFocus = undefined;
    const focusKey =
      navigationFocus ??
      (focused && this.root.contains(focused)
        ? focused.getAttribute('data-focus-key')
        : this.pendingFocus);
    this.focusable.clear();
    this.root.classList.toggle('rai-is-expanded', this.expanded);
    this.status.textContent = this.message;
    if (this.diagnostic) {
      this.status.setAttribute('data-review-stage', this.diagnostic.stage);
      this.status.setAttribute('data-review-outcome', this.diagnostic.outcome);
    }
    this.alert.textContent = this.error;
    this.alert.hidden = !this.error;
    const nodes: HTMLElement[] = [this.header(), this.status, this.alert];
    if (
      this.error ||
      (this.decisionAttempt?.state === 'auth' && this.bridge.reopenReview)
    )
      nodes.push(this.recovery());
    else if (
      this.busy === 'export' &&
      this.diagnostic?.operation === 'export' &&
      this.diagnostic.outcome === 'pending'
    ) {
      const progress = this.disclosure('download-progress', 'Download status');
      progress.append(
        this.make(
          'p',
          `Stage: ${this.diagnostic.stage === 'native-download' ? 'In-app file delivery' : this.diagnostic.stage === 'direct-download' ? 'Direct link delivery' : 'Preparing the download'}. Awaiting a response.`,
        ),
      );
      nodes.push(progress);
    }
    const panel = this.panel;
    const summary = panel
      ? presentReviewProgress(panel, {
          snapshotOnly: this.verifyOnConnect && this.freshness !== 'current',
          snapshotCheckFailed: this.freshness === 'failed',
          blocked: this.blocked,
        })
      : undefined;
    if (panel && summary) nodes.push(...this.review(panel, summary));
    else nodes.push(this.empty());
    this.body.replaceChildren(...nodes);
    if (focusKey) {
      const next = this.focusable.get(focusKey);
      const undoKey = /^(?:accept|reject|unresolved)-(.+)$/u.exec(
        focusKey,
      )?.[1];
      const undo = undoKey ? this.focusable.get('undo-' + undoKey) : undefined;
      const preferred = this.decisionFocus(focusKey);
      const refresh = focusKey.startsWith('refresh-decision-')
        ? this.focusable.get('refresh')
        : undefined;
      const target = [preferred, next, undo, refresh].find(
        (element) => element && !('disabled' in element && element.disabled),
      );
      if (target) {
        target.focus({ preventScroll: true });
        this.pendingFocus = undefined;
      } else this.pendingFocus = focusKey;
    }
    if (navigationFocus)
      this.focusable
        .get(navigationFocus)
        ?.scrollIntoView({ block: 'start', inline: 'nearest' });
    else if (scrolling && scrolling.scrollTop !== scrollTop)
      scrolling.scrollTop = scrollTop;
    this.announceStatus(panel, summary);
  }

  private decisionFocus(focusKey: string): HTMLElement | undefined {
    const attempt = this.decisionAttempt;
    if (!attempt) return undefined;
    const { findingId, decision } = attempt.request;
    if (
      ![
        `${decision}-${findingId}`,
        `retry-decision-${findingId}`,
        `refresh-decision-${findingId}`,
      ].includes(focusKey)
    )
      return undefined;
    if (attempt.state === 'not-saved')
      return (
        this.focusable.get(`retry-decision-${findingId}`) ??
        this.focusable.get(`refresh-decision-${findingId}`)
      );
    if (attempt.state === 'unconfirmed' || attempt.state === 'auth')
      return this.focusable.get(`refresh-decision-${findingId}`);
    if (attempt.state === 'stale' || attempt.state === 'changed')
      return this.focusable.get(`decision-state-${findingId}`);
    if (attempt.state === 'saved')
      return ['undo', 'accept', 'reject']
        .map((action) => this.focusable.get(`${action}-${findingId}`))
        .find(
          (element) => element && !('disabled' in element && element.disabled),
        );
    return undefined;
  }

  private announceStatus(
    panel: ReviewPanel | undefined,
    summary: ReturnType<typeof presentReviewProgress> | undefined,
  ): void {
    const announcements: string[] = [];
    const decision = this.decisionAttempt;
    const decisionChanged =
      decision &&
      (decision.request !== this.lastAnnouncedDecision?.request ||
        decision.state !== this.lastAnnouncedDecision.state);
    if (decisionChanged)
      announcements.push(
        decision.state === 'saved'
          ? this.message
          : decisionStatusCopy(decision),
      );
    else if (this.message && this.message !== this.lastStatusMessage)
      announcements.push(this.message);
    this.lastAnnouncedDecision = decision;
    this.lastStatusMessage = this.message;

    let clearPreviousAnnouncement = false;
    if (
      panel &&
      summary &&
      decision?.state !== 'saving' &&
      decision?.state !== 'checking'
    ) {
      const previous =
        this.previousReviewStatus?.handle === panel.ref.handle
          ? this.previousReviewStatus
          : undefined;
      const saveFailed = panel.saved.state === 'failed';
      const stale = summary.sourceStale;
      if (previous && panel.counts.pending !== previous.pending)
        announcements.push(summary.decisions.headline + '.');
      if (saveFailed && !previous?.saveFailed && !decisionChanged)
        announcements.push('The latest review could not be saved.');
      if (stale && !previous?.stale && decision?.state !== 'stale')
        announcements.push('The manuscript or supporting papers changed.');
      clearPreviousAnnouncement =
        !previous ||
        (previous.saveFailed && !saveFailed) ||
        (previous.stale && !stale);
      this.previousReviewStatus = {
        handle: panel.ref.handle,
        pending: panel.counts.pending,
        saveFailed,
        stale,
      };
    }
    if (announcements.length)
      this.announcement.textContent = announcements.join(' ');
    else if (clearPreviousAnnouncement && this.announcement.textContent)
      this.announcement.textContent = '';
  }

  private header(): HTMLElement {
    const header = this.make('header', undefined, 'rai-header');
    const brand = this.make('div', undefined, 'rai-brand');
    const mark = this.make('span', 'RAi', 'rai-mark');
    mark.setAttribute('aria-hidden', 'true');
    const title = this.make('div');
    title.append(this.make('h1', 'Citation review'));
    title.append(
      this.make(
        'p',
        this.panel?.manuscript.name ??
          'Your manuscript, evidence, and decisions in one place.',
        'rai-muted rai-subtitle',
      ),
    );
    brand.append(mark, title);
    header.append(brand);
    const actions = this.make('div', undefined, 'rai-header-actions');
    if (this.panel) {
      const refresh = this.button(
        this.busy === 'refresh' ? 'Refreshing…' : 'Refresh',
        'refresh',
        () => this.refresh(),
        'rai-button rai-button-quiet',
      );
      refresh.disabled = !!this.busy;
      actions.append(refresh);
    }
    if (this.bridge.requestDisplayMode) {
      const expand = this.button(
        this.expanded ? 'Compact view' : 'Expand review',
        'expand',
        async () => {
          const requested = this.expanded ? 'inline' : 'fullscreen';
          try {
            const response = await this.bridge.requestDisplayMode!(requested);
            const returned = record(response)?.mode;
            this.expanded =
              (returned === 'inline' || returned === 'fullscreen'
                ? returned
                : requested) === 'fullscreen';
            this.render();
          } catch {
            this.fail(
              undefined,
              'The view could not expand. You can continue reviewing here.',
            );
          }
        },
      );
      expand.setAttribute('aria-expanded', String(this.expanded));
      actions.append(expand);
    }
    header.append(actions);
    return header;
  }

  private recovery(): HTMLElement {
    const section = this.make('section', undefined, 'rai-recovery');
    section.setAttribute('aria-label', 'Review recovery');
    const actions = this.make('div', undefined, 'rai-row');
    const failed = this.failedDownload;
    const diagnostic = this.diagnostic;
    if (failed && failed.handle === this.panel?.ref.handle) {
      const retry = this.button('Retry download', 'retry-download', () =>
        this.download(failed.kind),
      );
      retry.disabled = !!this.busy || !this.canDecide();
      actions.append(retry);
      if (diagnostic?.canTryDirect && diagnostic.stage === 'native-download') {
        const direct = this.button('Direct download', 'direct-download', () =>
          this.download(failed.kind, 'direct'),
        );
        direct.disabled = !!this.busy || !this.canDecide();
        actions.append(direct);
      }
    }
    if (this.panel && this.bridge.reopenReview && this.blocked !== 'stale') {
      const reopen = this.button('Reopen review', 'reopen-review', () =>
        this.reopenReview(),
      );
      reopen.disabled = !!this.busy;
      actions.append(reopen);
    }
    section.append(actions);
    if (
      diagnostic &&
      ['error', 'rejected', 'unavailable'].includes(diagnostic.outcome)
    ) {
      const details = this.disclosure(
        'connection-diagnostic',
        'Connection details',
      );
      details.setAttribute('data-review-operation', diagnostic.operation);
      details.setAttribute('data-review-stage', diagnostic.stage);
      details.setAttribute('data-review-outcome', diagnostic.outcome);
      const stages: Record<ReviewDiagnostic['stage'], string> = {
        authority: 'Review access check',
        'host-tool': 'Review tool request',
        server: 'RAi server response',
        'panel-response': 'Review response validation',
        'file-helper': 'File selection',
        'download-receipt': 'Download link validation',
        'native-download': 'In-app file delivery',
        'direct-download': 'Direct link delivery',
      };
      details.append(this.make('p', `Stage: ${stages[diagnostic.stage]}.`));
      if (diagnostic.transport)
        details.append(
          this.make(
            'p',
            diagnostic.transport === 'legacy'
              ? 'Request path: compatibility bridge.'
              : 'Request path: MCP Apps bridge.',
          ),
        );
      if (
        typeof diagnostic.rpcCode === 'number' &&
        Number.isSafeInteger(diagnostic.rpcCode)
      )
        details.append(
          this.make('p', `Host response code: ${diagnostic.rpcCode}.`),
        );
      if (
        diagnostic.serverCode &&
        (Object.hasOwn(errorCopy, diagnostic.serverCode) ||
          diagnostic.serverCode === 'UNRECOGNIZED_SERVER_ERROR')
      )
        details.append(
          this.make('p', `Server response code: ${diagnostic.serverCode}.`),
        );
      if (
        diagnostic.clientCode &&
        [
          'INVALID_PANEL_RESULT',
          'DECISION_NOT_CONFIRMED',
          'FILE_DOWNLOAD_URL_MISSING',
          'FILE_DOWNLOAD_URL_INVALID',
          'FILE_ID_MISSING',
          'FILE_REFERENCE_UNAVAILABLE',
        ].includes(diagnostic.clientCode)
      )
        details.append(
          this.make('p', `Client response code: ${diagnostic.clientCode}.`),
        );
      section.append(details);
    }
    return section;
  }

  private empty(): HTMLElement {
    const empty = this.make('section', undefined, 'rai-empty');
    if (this.intakeReceiptState) {
      if (this.preparation?.messages.length)
        empty.append(this.limitations(this.preparation.messages));
      empty.append(this.outputDetails(manuscriptInputs));
      return empty;
    }

    if (this.preparation?.state === 'needs-input') {
      empty.append(this.make('h2', 'More source files are needed'));
      if (this.preparation.messages.length)
        empty.append(this.limitations(this.preparation.messages));
    } else {
      empty.append(this.make('h2', 'Start with your manuscript'));
    }
    const controls = this.make('div', undefined, 'rai-intake-controls');
    if (this.bridge.uploadManuscript || this.bridge.uploadManuscriptFiles) {
      let file = this.fileInput;
      if (!file) {
        file = this.make('input', undefined, 'rai-file-input');
        file.type = 'file';
        file.name = 'manuscript';
        file.setAttribute('data-focus-key', 'upload');
        file.setAttribute('aria-label', 'Upload manuscript');
        file.addEventListener('change', () => {
          this.selectedFiles = Array.from(this.fileInput?.files ?? []);
          if (this.selectedFiles.length) void this.uploadSelection();
        });
        this.fileInput = file;
      }
      file.multiple = !!this.bridge.uploadManuscriptFiles;
      file.accept = this.bridge.uploadManuscriptFiles
        ? '.pdf,.zip,.tex,.bib,.cls,.sty,.bst,.png,.jpg,.jpeg,.eps,.svg,.csv'
        : '.pdf,.zip,application/pdf,application/zip';
      file.disabled = !!this.busy;
      this.focusable.set('upload', file);
      const label = this.make(
        'label',
        'Upload manuscript',
        'rai-file-label rai-button rai-button-primary',
      );
      label.append(file);
      controls.append(label);
    } else {
      controls.append(
        this.make(
          'p',
          'Attach a manuscript PDF or LaTeX/BibTeX source ZIP to your message.',
        ),
      );
    }
    if (this.preparation?.state !== 'needs-input') {
      const summary = this.make('p', reviewIntakeSummary, 'rai-intake-summary');
      summary.id = 'rai-intake-summary';
      this.fileInput?.setAttribute('aria-describedby', summary.id);
      controls.append(summary, this.outputDetails(manuscriptInputs));
    } else {
      this.fileInput?.removeAttribute('aria-describedby');
    }
    const alternate = this.make('div', undefined, 'rai-intake-alternatives');
    alternate.setAttribute('role', 'group');
    alternate.setAttribute('aria-label', 'More ways to start');
    if (this.preparation?.state !== 'needs-input') {
      if (this.bridge.sendMessage) {
        const resume = this.button(
          'Resume a saved review',
          'resume-review',
          () => this.requestResume(),
          'rai-button rai-button-quiet',
        );
        resume.disabled = !!this.busy;
        alternate.append(resume);
      } else {
        alternate.append(
          this.make(
            'p',
            "Ask ChatGPT: 'Reopen my saved RAi review'",
            'rai-file-note',
          ),
        );
      }
    }
    if (this.bridge.selectManuscript) {
      const select = this.button(
        'Choose saved files',
        'select-file',
        () =>
          this.intake(
            () => this.bridge.selectManuscript!(),
            'Opening your files…',
          ),
        'rai-button rai-button-quiet',
      );
      select.disabled = !!this.busy;
      alternate.append(select);
    }
    if (this.selectedFiles.length) {
      const selected = this.make(
        'p',
        `Selected: ${this.selectedFiles.map((file) => file.name).join(', ')}`,
        'rai-file-note',
      );
      controls.append(selected);
      if (
        this.error &&
        (this.bridge.uploadManuscript || this.bridge.uploadManuscriptFiles)
      ) {
        const retry = this.button('Retry upload', 'retry-upload', () =>
          this.uploadSelection(),
        );
        retry.disabled = !!this.busy;
        controls.append(retry);
      }
    }
    const pending = this.bridge.getPendingIntake?.();
    if (
      !this.selectedFiles.length &&
      this.error &&
      pending &&
      this.bridge.retryIntake
    ) {
      controls.append(
        this.make(
          'p',
          `Selected saved files: ${pending.filenames.join(', ')}`,
          'rai-file-note',
        ),
      );
      const retry = this.button('Retry import', 'retry-import', () =>
        this.intake(() => this.bridge.retryIntake!(), 'Opening saved files…'),
      );
      retry.disabled = !!this.busy;
      controls.append(retry);
    }
    if (this.bridge.importRepository || this.bridge.sendMessage) {
      const label = this.make(
        'label',
        'Or use a GitHub repository',
        'rai-input-label',
      );
      const input = this.make('input', undefined, 'rai-input');
      input.type = 'url';
      input.value = this.repository;
      input.name = 'repository';
      input.autocomplete = 'off';
      input.autocapitalize = 'none';
      input.spellcheck = false;
      input.placeholder = 'https://github.com/author/manuscript';
      input.setAttribute('aria-label', 'GitHub manuscript repository URL');
      input.setAttribute('data-focus-key', 'repository');
      input.setAttribute('aria-invalid', String(this.repositoryInvalid));
      this.focusable.set('repository', input);
      input.addEventListener('input', () => {
        this.repository = input.value;
        this.repositoryInvalid = false;
        input.setAttribute('aria-invalid', 'false');
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !this.busy) {
          event.preventDefault();
          void this.importRepository();
        }
      });
      const row = this.make('div', undefined, 'rai-row');
      const open = this.button('Open repository', 'import-repository', () =>
        this.importRepository(),
      );
      open.disabled = !!this.busy;
      row.append(input, open);
      label.append(row);
      alternate.append(label);
    }
    if (
      this.preparation?.state !== 'needs-input' ||
      this.bridge.selectManuscript ||
      this.bridge.importRepository ||
      this.bridge.sendMessage
    )
      controls.append(alternate);
    empty.append(controls);
    if (!this.connected && this.bridge.connect)
      empty.append(this.make('p', 'Connecting to RAi…', 'rai-muted'));
    return empty;
  }

  private reviewStatus(
    panel: ReviewPanel,
    summary: ReturnType<typeof presentReviewProgress>,
  ): HTMLElement {
    const status = this.make('section', undefined, 'rai-progress');
    status.setAttribute('aria-label', 'Review status');

    const inspection = this.make('div');
    const bar = this.make('progress');
    const coverage = preparedCoverage(panel.progress);
    bar.max = Math.max(1, coverage.prepared ?? panel.progress.total);
    bar.value = Math.min(panel.progress.assessed, bar.max);
    bar.setAttribute('aria-label', summary.text.progressLabel);
    inspection.append(this.make('p', summary.text.headline), bar);
    const total = Object.values(panel.counts).reduce(
      (sum, count) => sum + count,
      0,
    );
    const ready = panel.findings.filter(
      (item) =>
        item.decision === 'pending' &&
        findingGroup(item, panel.manuscript.format) === 'corrections',
    ).length;
    inspection.append(
      this.make(
        'p',
        `${total} ${total === 1 ? 'concern' : 'concerns'} · ${ready} ${ready === 1 ? 'correction' : 'corrections'} ready${panel.nextCursor ? ' on this page' : ''}`,
      ),
      this.make(
        'p',
        'Text inspected is coverage, not proof that every concern is an error or has a correction.',
        'rai-muted',
      ),
    );
    if (summary.text.scope)
      inspection.append(this.make('p', summary.text.scope));

    const outputs = this.disclosure(
      'review-outputs-and-counts',
      'Outputs and counts',
    );
    outputs.className = 'rai-review-outputs';
    const list = this.make('ul');
    for (const line of summary.outputs.lines)
      list.append(this.make('li', line));
    outputs.append(
      this.make('p', summary.decisions.counts),
      this.make('h3', summary.outputs.heading),
      list,
    );
    const footer = this.make('div', undefined, 'rai-progress-footer');
    footer.append(
      this.make('p', summary.saveSource, 'rai-review-save'),
      outputs,
    );
    status.append(
      this.make('h2', summary.decisions.headline),
      inspection,
      footer,
    );
    return status;
  }

  private inFindingView(finding: ReviewFinding, panel: ReviewPanel): boolean {
    return (
      (this.filter === 'all' || finding.decision === this.filter) &&
      (this.group === 'all' ||
        findingGroup(finding, panel.manuscript.format) === this.group)
    );
  }

  private review(
    panel: ReviewPanel,
    summary: ReturnType<typeof presentReviewProgress>,
  ): HTMLElement[] {
    const result: HTMLElement[] = [];
    const coverage = preparedCoverage(panel.progress);
    if (this.verifyOnConnect && this.freshness !== 'current')
      result.push(
        this.banner(
          this.freshness === 'checking'
            ? 'Checking saved decisions…'
            : 'This card shows an earlier snapshot',
          'Refresh or reopen the review to check the latest saved decisions.',
        ),
      );
    if (this.blocked === 'stale' || panel.state === 'stale') {
      result.push(
        this.banner(
          'This review needs a fresh manuscript check',
          'The manuscript or supporting papers changed. Older suggestions cannot be accepted or exported as current corrections.',
          true,
        ),
      );
    } else if (panel.state === 'preparing') {
      result.push(
        this.banner(
          'Waiting for manuscript text to be extracted',
          'Keep this card open while RAi reads the available text.',
        ),
        this.outputDetails(this.manuscriptOutputs(panel)),
      );
      return result;
    } else if (panel.state === 'needs-input') {
      result.push(
        this.banner(
          'More source files are needed',
          panel.limitations[0] ??
            'Choose the missing files with their original names or upload the original project ZIP.',
        ),
        this.footer(panel),
      );
      return result;
    } else if (panel.state === 'failed') {
      result.push(
        this.banner(
          'The manuscript could not be prepared',
          'Your file has not been changed. Check the details below or try adding the manuscript again.',
          true,
        ),
      );
    } else if (panel.state === 'reviewing') {
      result.push(
        this.banner(
          'Review in progress',
          'Findings appear here as the assistant records them.',
        ),
      );
    } else if (
      coverage.checked &&
      !this.blocked &&
      (!this.verifyOnConnect || this.freshness === 'current') &&
      (panel.state === 'ready' || panel.state === 'partial')
    ) {
      result.push(
        this.banner(
          'Available text reviewed',
          'All text available to this review has been checked. Citation questions may still need evidence, and your decisions are separate from this text review.',
        ),
      );
    } else if (panel.state === 'partial') {
      result.push(
        this.banner(
          'Review the available text',
          'Review the scope and evidence limits shown with the findings.',
        ),
      );
    }
    result.push(this.reviewStatus(panel, summary));
    if (panel.saved.state === 'failed')
      result.push(
        this.banner(
          'The latest review could not be saved',
          'Refresh to check the saved state before leaving this chat.',
          true,
        ),
      );
    const groups = this.make('div', undefined, 'rai-finding-groups');
    groups.setAttribute('role', 'group');
    groups.setAttribute('aria-label', 'Finding actionability');
    const ready = panel.findings.filter(
      (item) => findingGroup(item, panel.manuscript.format) === 'corrections',
    ).length;
    const groupChoices: [FindingGroup | 'all', string, number][] = [
      ['all', 'All findings', panel.findings.length],
      ['corrections', 'Ready corrections', ready],
      ['review', 'Needs review', panel.findings.length - ready],
    ];
    for (const [group, label, count] of groupChoices) {
      const button = this.button(
        `${label} ${count}`,
        `group-${group}`,
        () => {
          this.group = group;
          this.navigationRevision++;
          this.render();
        },
        'rai-filter',
      );
      button.setAttribute('aria-pressed', String(this.group === group));
      groups.append(button);
    }
    result.push(groups);
    const filters = this.make('div', undefined, 'rai-filters');
    filters.setAttribute('aria-label', 'Filter citation findings');
    const counts =
      this.group === 'all'
        ? panel.counts
        : {
            accepted: 0,
            rejected: 0,
            unresolved: 0,
            pending: 0,
          };
    if (this.group !== 'all')
      for (const finding of panel.findings)
        if (findingGroup(finding, panel.manuscript.format) === this.group)
          counts[finding.decision]++;
    const total =
      counts.pending + counts.accepted + counts.rejected + counts.unresolved;
    const choices: [Filter, string, number][] = [
      ['all', 'All', total],
      ['pending', 'Awaiting decision', counts.pending],
      ['accepted', 'Accepted', counts.accepted],
      ['rejected', 'Rejected', counts.rejected],
      ['unresolved', 'Unresolved', counts.unresolved],
    ];
    for (const [filter, label, count] of choices) {
      const button = this.button(
        `${label} ${count}`,
        `filter-${filter}`,
        () => {
          this.filter = filter;
          this.navigationRevision++;
          this.render();
        },
        'rai-filter',
      );
      button.setAttribute('aria-pressed', String(this.filter === filter));
      filters.append(button);
    }
    result.push(filters);
    const visible = panel.findings.filter((finding) =>
      this.inFindingView(finding, panel),
    );
    // A host snapshot can arrive before the action's confirmation. Keep the
    // selected finding on screen until that request has an authoritative outcome.
    const attempt = this.decisionAttempt;
    const held =
      attempt &&
      ['saving', 'checking', 'unconfirmed'].includes(attempt.state) &&
      this.decisionNavigation?.revision === this.navigationRevision &&
      this.selectedId === attempt.request.findingId
        ? panel.findings.find((item) => item.id === this.selectedId)
        : undefined;
    if (held && !visible.includes(held)) visible.unshift(held);
    const selected =
      visible.find((finding) => finding.id === this.selectedId) ?? visible[0];
    this.selectedId = selected?.id;
    if (!selected) {
      const empty = this.make('section', undefined, 'rai-empty');
      empty.append(
        this.make(
          'h2',
          this.filter === 'all' && this.group === 'all'
            ? 'No findings recorded yet'
            : 'No findings in this view',
        ),
      );
      empty.append(
        this.make(
          'p',
          this.filter !== 'all' || this.group !== 'all'
            ? 'Choose another filter to see the other findings.'
            : panel.state === 'reviewing' || panel.state === 'preparing'
              ? 'Findings will appear here while the assistant reviews the available text.'
              : 'No citation concerns were recorded in the text reviewed. The progress above shows the scope inspected.',
        ),
      );
      result.push(empty);
    } else {
      const workspace = this.make('div', undefined, 'rai-workspace');
      const nav = this.make('nav', undefined, 'rai-finding-navigation');
      nav.setAttribute('aria-label', 'Citation findings');
      const index = visible.indexOf(selected);
      const label = this.make(
        'label',
        `Finding ${index + 1} of ${visible.length}`,
        'rai-finding-label',
      );
      const choice = this.make('select', undefined, 'rai-finding-choice');
      choice.name = 'citation-finding';
      choice.setAttribute('aria-label', 'Choose a citation finding');
      choice.setAttribute('data-focus-key', 'finding-selector');
      this.focusable.set('finding-selector', choice);
      for (const [position, finding] of visible.entries()) {
        const option = this.make(
          'option',
          `${position + 1}. ${findingLabel(finding.kind)}: ${finding.manuscript.text.slice(0, 90)}${finding.manuscript.text.length > 90 ? '…' : ''}`,
        );
        option.value = finding.id;
        choice.append(option);
      }
      choice.value = selected.id;
      choice.addEventListener('change', () => {
        if (!visible.some((finding) => finding.id === choice.value)) return;
        this.selectedId = choice.value;
        this.navigationRevision++;
        this.render();
      });
      label.append(choice);
      const directions = this.make('div', undefined, 'rai-finding-directions');
      const previous = this.button(
        'Previous',
        'previous-finding',
        () => {
          this.selectedId = visible[index - 1]?.id;
          this.navigationRevision++;
          this.render();
        },
        'rai-button rai-button-small',
      );
      const next = this.button(
        'Next',
        'next-finding',
        () => {
          this.selectedId = visible[index + 1]?.id;
          this.navigationRevision++;
          this.render();
        },
        'rai-button rai-button-small',
      );
      previous.setAttribute('aria-label', 'Previous citation finding');
      next.setAttribute('aria-label', 'Next citation finding');
      previous.disabled = index === 0;
      next.disabled = index === visible.length - 1;
      directions.append(previous, next);
      nav.append(label, directions);
      workspace.append(nav, this.finding(selected, panel));
      result.push(workspace);
    }
    if (panel.nextCursor) {
      const note = this.make(
        'p',
        'More findings are available. Ask the assistant to show the next findings.',
        'rai-muted',
      );
      result.push(note);
    }
    result.push(this.footer(panel));
    return result;
  }

  private banner(title: string, text: string, warning = false): HTMLElement {
    const banner = this.make(
      'section',
      undefined,
      `rai-banner${warning ? ' rai-banner-warning' : ''}`,
    );
    banner.append(this.make('strong', title), this.make('p', text));
    return banner;
  }

  private passage(
    passage: ExactPassage,
    key: string,
    details?: HTMLElement[],
    sourceTitle?: string,
  ): HTMLElement {
    const block = this.make('div');
    block.append(this.passageLocator(passage, key, sourceTitle));
    const quote = this.make('blockquote', passage.text);
    quote.setAttribute('aria-label', 'Exact inspected passage');
    block.append(quote);
    if (passage.before || passage.after) {
      const context = this.disclosure('passage-' + key, 'Read nearby text');
      if (passage.before) context.append(this.make('p', passage.before));
      const exact = this.make('p');
      exact.append(this.make('mark', passage.text));
      context.append(exact);
      if (passage.after) context.append(this.make('p', passage.after));
      if (details) details.push(context);
      else block.append(context);
    }
    return block;
  }

  private passageLocator(
    passage: ExactPassage,
    key: string,
    sourceTitle?: string,
  ): HTMLElement {
    const locator = this.make('p', locatorText(passage), 'rai-locator');
    if (passage.locator.kind === 'web') {
      const href = publicSourceUrl(passage.locator.url);
      if (href) {
        const label = sourceTitle
          ? `${sourceTitle} · ${passage.locator.label}`
          : passage.locator.label;
        const link = this.sourceLink(href, label, key);
        locator.replaceChildren(link);
      }
    }
    return locator;
  }

  private sourceLink(
    href: string,
    label: string,
    key: string,
  ): HTMLAnchorElement {
    const link = this.make('a', label, 'rai-source-link');
    const focusKey = 'public-source-link-' + key;
    link.setAttribute('data-focus-key', focusKey);
    this.focusable.set(focusKey, link);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    link.setAttribute('aria-label', label + ' (opens in a new tab)');
    const arrow = this.make('span', '↗', 'rai-link-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(arrow);
    if (
      this.bridge.openSourceLink &&
      this.bridge.supportsSourceLinks?.() !== false
    )
      link.addEventListener('click', (event) => {
        // Keep the real href for keyboard/context-menu navigation. The host owns
        // ordinary link delivery when it provides that capability.
        event.preventDefault();
        const attempt = ++this.sourceNavigationAttempt;
        const handle = this.panel?.ref.handle;
        const finding = this.selectedId;
        const current = () =>
          !this.disposed &&
          attempt === this.sourceNavigationAttempt &&
          handle === this.panel?.ref.handle &&
          finding === this.selectedId;
        void (async () => {
          try {
            await this.bridge.openSourceLink!(href);
            if (current() && this.error === sourceLinkFailureCopy) {
              this.error = '';
              this.render();
            }
          } catch {
            if (
              current() &&
              (!this.error || this.error === sourceLinkFailureCopy)
            ) {
              this.error = sourceLinkFailureCopy;
              this.render();
            }
          }
        })();
      });
    return link;
  }

  private evidencePassage(
    source: ReviewFinding['evidence'][number],
    key: string,
    details: HTMLElement[],
  ): {
    view: HTMLElement;
    promotedIndex: number;
  } {
    const passage = source.passage!;
    const prefix = 'Exact selected evidence quote: ';
    let promotedIndex = -1,
      selected = '';
    for (let index = source.limitations.length - 1; index >= 0; index--) {
      const item = source.limitations[index]!;
      if (!item.startsWith(prefix)) continue;
      const candidate = item.slice(prefix.length),
        at = passage.text.indexOf(candidate);
      if (
        candidate &&
        at >= 0 &&
        passage.text.indexOf(candidate, at + 1) === -1
      ) {
        promotedIndex = index;
        selected = candidate;
        break;
      }
    }
    const longOrMarkup =
      passage.text.length > 2400 ||
      /<\/?(?:jats:)?[A-Za-z][^>]*>/u.test(passage.text);
    if (promotedIndex < 0 && !longOrMarkup)
      return {
        view: this.passage(passage, key, details, source.title),
        promotedIndex,
      };
    const view = this.make('div', undefined, 'rai-focused-evidence');
    view.append(this.passageLocator(passage, key, source.title));
    if (selected) {
      view.append(this.make('h4', 'Selected evidence quote'));
      const quote = this.make('blockquote', selected);
      quote.setAttribute('aria-label', 'Exact selected evidence quote');
      view.append(quote);
    } else
      view.append(
        this.make(
          'p',
          'No focused quote is recorded. Open the inspected passage to review the available source text.',
          'rai-muted',
        ),
      );
    const full = this.disclosure(
      'exact-source-' + key,
      'View complete inspected passage',
    );
    full.append(
      this.make(
        'p',
        'Exact source text as received, including any markup.',
        'rai-muted',
      ),
      this.passage(passage, key + '-full', undefined, source.title),
    );
    details.push(full);
    return { view, promotedIndex };
  }

  private finding(finding: ReviewFinding, panel: ReviewPanel): HTMLElement {
    const article = this.make('article', undefined, 'rai-detail');
    article.setAttribute('aria-label', 'Selected citation finding');
    const details: HTMLElement[] = [];
    const editKey = `proposed-edit-${finding.id}`;
    const heading = this.make('div', undefined, 'rai-finding-heading');
    const title = this.make('h2', findingLabel(finding.kind));
    title.tabIndex = -1;
    title.setAttribute('data-focus-key', `finding-heading-${finding.id}`);
    this.focusable.set(`finding-heading-${finding.id}`, title);
    heading.append(
      title,
      this.make(
        'span',
        findingGroup(finding, panel.manuscript.format) === 'corrections'
          ? 'Ready correction'
          : 'Needs review',
        'rai-finding-badge',
      ),
      this.make('span', decisionLabels[finding.decision], 'rai-finding-badge'),
      this.button(
        hasCorrection(finding.proposal, panel.manuscript.format)
          ? 'Jump to proposed edit'
          : 'Jump to decision',
        `jump-to-edit-${finding.id}`,
        () => {
          const target = this.focusable.get(editKey);
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: 'start', inline: 'nearest' });
        },
        'rai-text-link rai-jump-to-edit',
      ),
    );
    article.append(heading);
    const reasoning = this.make('section', undefined, 'rai-reasoning');
    reasoning.append(
      this.make('h3', 'Why this needs attention'),
      this.make('p', 'Assistant’s explanation', 'rai-reasoning-origin'),
    );
    const explanation = explanationSummary(finding.reason);
    reasoning.append(
      this.make('p', explanation.summary, 'rai-finding-summary'),
    );
    if (explanation.expanded) {
      const full = this.disclosure(
        'explanation-' + finding.id,
        'Read the full explanation',
      );
      full.append(this.make('p', finding.reason));
      details.push(full);
    }
    article.append(reasoning);

    const grid = this.make('div', undefined, 'rai-passage-grid');
    const manuscript = this.make(
      'section',
      undefined,
      'rai-card rai-finding-claim',
    );
    manuscript.append(this.make('h3', 'Your manuscript'));
    const claimKey = `claim-${finding.id}`;
    if (finding.manuscript.text.length > 2400) {
      const full = this.disclosure(claimKey, 'Read the exact manuscript claim');
      full.append(this.passage(finding.manuscript, claimKey));
      manuscript.append(
        this.passageLocator(finding.manuscript, claimKey + '-locator'),
        this.make(
          'p',
          'The exact manuscript claim is available below the proposed edit.',
          'rai-muted',
        ),
      );
      details.push(full);
    } else {
      manuscript.append(this.passage(finding.manuscript, claimKey, details));
    }

    const evidence = this.make(
      'section',
      undefined,
      'rai-card rai-finding-evidence',
    );
    evidence.append(this.make('h3', 'Source evidence'));
    const sources = finding.evidence.map((source) =>
      this.findingEvidence(source, finding.id),
    );
    const primary =
      sources.find((source) => source.hasSelectedQuote) ??
      sources.find((source) => source.hasPassage) ??
      sources[0];
    const limits: HTMLElement[] = [];
    for (const source of sources) {
      if (source.limits) {
        if (sources.length > 1)
          source.limits.prepend(
            this.make('p', source.title, 'rai-source-title'),
          );
        limits.push(source.limits);
      }
      if (source === primary) {
        evidence.append(source.view);
        details.push(...source.details);
      } else {
        const more = this.disclosure(
          source.key,
          'Inspect source: ' + source.title,
        );
        more.append(source.view, ...source.details);
        details.push(more);
      }
    }
    if (!primary)
      evidence.append(
        this.make(
          'p',
          'No source passage is available for this finding.',
          'rai-muted',
        ),
      );
    evidence.append(...limits);
    grid.append(manuscript, evidence);
    article.append(grid);

    const correction = this.make(
      'section',
      undefined,
      'rai-card rai-correction',
    );
    const proposal = finding.proposal;
    const correctionAvailable = hasCorrection(
      proposal,
      panel.manuscript.format,
    );
    const editHeading = this.make(
      'h3',
      correctionAvailable
        ? panel.manuscript.format === 'pdf'
          ? 'Text recommendation'
          : 'Proposed edit'
        : 'No correction available',
    );
    editHeading.tabIndex = -1;
    editHeading.setAttribute('data-focus-key', editKey);
    this.focusable.set(editKey, editHeading);
    correction.append(editHeading);
    if (proposal && correctionAvailable) {
      const wordingChanged = proposal.before !== proposal.after;
      const inline = wordingChanged
        ? this.inlineDiff(proposal.before, proposal.after)
        : undefined;
      if (wordingChanged)
        correction.append(inline ?? this.diff(proposal.before, proposal.after));
      const sourceEdits = (proposal.edits ?? []).filter(
        (edit) => edit.before !== edit.after,
      );
      if (inline || sourceEdits.length) {
        const edits = wordingChanged
          ? this.disclosure('edits-' + finding.id, 'View exact source changes')
          : this.make('div');
        if (
          inline &&
          !sourceEdits.some(
            (edit) =>
              edit.before === proposal.before && edit.after === proposal.after,
          )
        ) {
          edits.append(
            this.make('p', 'Manuscript wording', 'rai-locator'),
            this.diff(proposal.before, proposal.after),
          );
        }
        for (const edit of sourceEdits) {
          edits.append(
            this.make('p', edit.file, 'rai-locator'),
            this.diff(edit.before, edit.after),
          );
        }
        if (wordingChanged) details.push(edits);
        else correction.append(edits);
      }
      // The blocked reason for an available correction is shown beside the decision row.
    } else if (proposal)
      correction.append(
        this.make(
          'p',
          proposal.blockedReason ||
            (panel.manuscript.format === 'latex'
              ? missingSourceChangeReason
              : unchangedCorrectionReason),
          'rai-muted',
        ),
      );
    else
      correction.append(
        this.make(
          'p',
          'No supported correction is ready yet. Dismiss the concern if it does not apply, or mark it for follow-up. Neither changes the manuscript.',
          'rai-muted',
        ),
      );
    correction.append(this.findingDecisions(finding, panel));
    article.append(correction);
    if (details.length) {
      const supportingDetails = this.make(
        'div',
        undefined,
        'rai-finding-details',
      );
      supportingDetails.append(...details);
      article.append(supportingDetails);
    }
    return article;
  }

  private findingEvidence(
    source: ReviewFinding['evidence'][number],
    findingId: string,
  ) {
    const key = `evidence-${findingId}-${source.id}`;
    const block = this.make('div', undefined, 'rai-source');
    const details: HTMLElement[] = [];
    block.append(this.make('p', source.title, 'rai-source-title'));
    const identity =
      source.identityOrigin === 'supplied'
        ? 'Identity supplied with the paper'
        : source.identityOrigin === 'host-supplied'
          ? 'Source identity supplied in this review'
          : 'Retrieved source identity';
    const access = {
      'fulltext-window': 'Inspected full-text passage',
      abstract: 'Abstract only',
      metadata: 'Metadata only',
      unavailable: 'Source text unavailable',
    }[source.access];
    let promotedIndex = -1;
    if (source.passage) {
      const focused = this.evidencePassage(source, key, details);
      promotedIndex = focused.promotedIndex;
      block.append(focused.view);
    } else {
      block.append(
        this.make(
          'p',
          'No inspected source passage is available.',
          'rai-muted',
        ),
      );
    }

    const notes = sourceNotes(source.limitations, promotedIndex);
    const warnings: HTMLElement[] = [];
    if (source.access !== 'fulltext-window')
      warnings.push(this.make('p', access + '.', 'rai-muted'));
    if (notes.qualifications.length)
      warnings.push(
        this.make('h4', 'Evidence limits'),
        this.limitations(notes.qualifications),
      );
    for (const assessment of notes.assessments) {
      const supported = assessment.verdict === 'Supported';
      const view = supported
        ? this.disclosure(
            'source-assessment-' + key,
            'Read the assistant’s assessment',
          )
        : this.make('div', undefined, 'rai-model-assessment');
      if (!supported) view.append(this.make('h4', 'Assistant’s assessment'));
      view.append(
        this.make('p', assessment.verdict, 'rai-assessment-verdict'),
        this.make('p', assessment.reason),
      );
      (supported ? details : warnings).push(view);
    }
    const technical = this.disclosure(
      'source-details-' + key,
      'Source and extraction details',
    );
    technical.append(this.make('p', identity, 'rai-muted'));
    if (source.access === 'fulltext-window')
      technical.append(this.make('p', access, 'rai-muted'));
    const sourceTarget =
      source.sourceLink && publicSourceUrl(source.sourceLink.url);
    if (sourceTarget && source.sourceLink)
      technical.append(
        this.sourceLink(
          sourceTarget,
          `${source.title} · ${source.sourceLink.label}`,
          key + '-target',
        ),
      );
    if (notes.technical.length)
      technical.append(this.limitations(notes.technical));
    details.push(technical);
    const limits = warnings.length
      ? this.make('section', undefined, 'rai-source-qualifications')
      : undefined;
    limits?.append(...warnings);
    return {
      key,
      title: source.title,
      view: block,
      hasPassage: !!source.passage,
      hasSelectedQuote: promotedIndex >= 0,
      limits,
      details,
    };
  }

  private findingDecisions(
    finding: ReviewFinding,
    panel: ReviewPanel,
  ): HTMLElement {
    const reference = { ...panel.ref };
    const proposal = finding.proposal;
    const correctionAvailable = hasCorrection(
      proposal,
      panel.manuscript.format,
    );
    const ready =
      findingGroup(finding, panel.manuscript.format) === 'corrections';
    const decisions = this.make('section', undefined, 'rai-decision-bar');
    decisions.setAttribute('aria-label', 'Your decision');
    const actions = this.make('div', undefined, 'rai-decision-actions');
    const attempt =
      this.decisionAttempt?.request.findingId === finding.id
        ? this.decisionAttempt
        : undefined;
    const checking = this.needsDecisionCheck();
    const retry =
      attempt?.state === 'not-saved' &&
      attempt.recovery === 'retry' &&
      this.canRetryDecision(attempt, finding);
    const retryAction = retry ? attempt.request.decision : undefined;
    const accept = this.button(
      'Accept change',
      `accept-${finding.id}`,
      () => this.decide(finding, 'accept', reference),
      'rai-button rai-button-primary',
    );
    const reject = this.button(
      ready ? 'Reject change' : 'Dismiss',
      `reject-${finding.id}`,
      () => this.decide(finding, 'reject', reference),
    );
    const unresolved = this.button(
      'Needs follow-up',
      `unresolved-${finding.id}`,
      () => this.decide(finding, 'unresolved', reference),
      'rai-button rai-button-quiet',
    );
    accept.disabled =
      !!this.busy ||
      checking ||
      retryAction === 'accept' ||
      !this.canDecide() ||
      !proposal?.canAccept ||
      !correctionAvailable ||
      finding.decision === 'accepted';
    reject.disabled =
      !!this.busy ||
      checking ||
      retryAction === 'reject' ||
      !this.canDecide() ||
      finding.decision === 'rejected';
    unresolved.disabled =
      !!this.busy ||
      checking ||
      retryAction === 'unresolved' ||
      !this.canDecide() ||
      finding.decision === 'unresolved';
    accept.setAttribute(
      'aria-pressed',
      String(finding.decision === 'accepted'),
    );
    reject.setAttribute(
      'aria-pressed',
      String(finding.decision === 'rejected'),
    );
    unresolved.setAttribute(
      'aria-pressed',
      String(finding.decision === 'unresolved'),
    );
    if (ready) actions.append(accept);
    actions.append(reject, unresolved);
    if (finding.decision !== 'pending') {
      const undo = this.button(
        'Undo',
        `undo-${finding.id}`,
        () => this.decide(finding, 'undo', reference),
        'rai-text-link',
      );
      undo.disabled =
        !!this.busy || checking || retryAction === 'undo' || !this.canDecide();
      actions.append(undo);
    }
    if (proposal && !proposal.canAccept)
      decisions.append(
        this.make(
          'p',
          proposal.blockedReason ||
            'This suggestion needs more evidence before it can be accepted.',
          'rai-decision-note rai-decision-blocked',
        ),
      );
    decisions.append(actions);
    const feedback: DecisionState | undefined =
      this.blocked === 'stale' || panel.state === 'stale'
        ? { state: 'stale' }
        : this.blocked === 'auth'
          ? { state: 'auth' }
          : attempt?.state === 'saved' && !this.decisionIsSaved(attempt.request)
            ? undefined
            : attempt;
    const saved =
      feedback?.state === 'saved' ||
      (!feedback &&
        finding.decision !== 'pending' &&
        panel.saved.state === 'saved');
    const note = feedback
      ? decisionStatusCopy(feedback)
      : !this.hasCapability
        ? 'Open the latest review card in this chat to save decisions.'
        : `${decisionLabels[finding.decision]}${saved ? ' · saved' : ''}`;
    const state = this.make(
      'p',
      note,
      `rai-decision-note rai-decision-state${saved ? ' rai-decision-state-saved' : ''}`,
    );
    const stateKey = `decision-state-${finding.id}`;
    state.tabIndex = -1;
    state.setAttribute('data-focus-key', stateKey);
    this.focusable.set(stateKey, state);
    decisions.append(state);

    if (retry) {
      const again = this.button(
        'Try again',
        `retry-decision-${finding.id}`,
        () => {
          if (
            this.decisionAttempt === attempt &&
            this.canRetryDecision(attempt, finding)
          )
            return this.decide(finding, attempt.request.decision, reference);
        },
        'rai-text-link',
      );
      again.disabled = !!this.busy;
      decisions.append(again);
    } else if (
      feedback?.state === 'unconfirmed' ||
      feedback?.state === 'auth' ||
      feedback?.state === 'not-saved'
    ) {
      const refresh = this.button(
        'Refresh',
        `refresh-decision-${finding.id}`,
        () => this.refresh(),
        'rai-text-link',
      );
      refresh.disabled = !!this.busy;
      decisions.append(refresh);
    }
    if (panel.manuscript.format === 'pdf')
      decisions.append(
        this.make(
          'p',
          'Accepted suggestions are included in your review report. The original PDF stays unchanged.',
          'rai-decision-note',
        ),
      );
    else
      decisions.append(
        this.make(
          'p',
          'Only accepted source changes are included in the correction download.',
          'rai-decision-note',
        ),
      );
    return decisions;
  }

  private inlineDiff(before: string, after: string): HTMLElement | undefined {
    if (
      before.length > 240 ||
      after.length > 240 ||
      /[\r\n]/u.test(before + after)
    )
      return undefined;

    // Match whole graphemes so accent marks and joined emoji stay with their text.
    const segmenter = new Intl.Segmenter();
    const segments = (text: string) =>
      Array.from(segmenter.segment(text), ({ segment }) => segment);
    const original = segments(before);
    const suggestion = segments(after);
    const shortest = Math.min(original.length, suggestion.length);
    let start = 0;
    while (start < shortest && original[start] === suggestion[start]) start++;
    let end = 0;
    while (
      end < shortest - start &&
      original[original.length - 1 - end] ===
        suggestion[suggestion.length - 1 - end]
    )
      end++;

    const removed = original.slice(start, original.length - end).join('');
    const added = suggestion.slice(start, suggestion.length - end).join('');
    if (removed.length + added.length > 120) return undefined;

    const comparison = this.make('p', undefined, 'rai-inline-diff');
    comparison.append(this.make('span', original.slice(0, start).join('')));
    if (removed) {
      const deletion = this.make('del', removed);
      deletion.setAttribute('aria-label', 'Removed: ' + removed);
      comparison.append(deletion);
    }
    if (added) {
      const insertion = this.make('ins', added);
      insertion.setAttribute('aria-label', 'Added: ' + added);
      comparison.append(insertion);
    }
    comparison.append(
      this.make('span', original.slice(original.length - end).join('')),
    );
    return comparison;
  }

  private diff(before: string, after: string): HTMLElement {
    const diff = this.make('div', undefined, 'rai-diff');
    diff.setAttribute('role', 'group');
    diff.setAttribute('aria-label', 'Original and suggested text changes');
    const change = textChange(before, after);
    if (change) {
      const description =
        change.added && change.removed
          ? 'Added text is underlined. Removed text is struck through.'
          : change.added
            ? 'Added text is underlined. No text was removed.'
            : 'Removed text is struck through. No text was added.';
      diff.append(this.make('p', description, 'rai-diff-legend'));
    }
    for (const [label, text] of [
      ['Original', before],
      ['Suggested', after],
    ] as const) {
      const part = this.make(
        'div',
        undefined,
        label === 'Original'
          ? 'rai-diff-part rai-diff-original'
          : 'rai-diff-part',
      );
      const passage = this.make('p', undefined, 'rai-diff-text');
      if (change) {
        if (change.prefix) passage.append(this.make('span', change.prefix));
        const changed = label === 'Original' ? change.removed : change.added;
        if (changed)
          passage.append(
            label === 'Original'
              ? this.make('del', changed, 'rai-diff-removed')
              : this.make('ins', changed, 'rai-diff-added'),
          );
        if (change.suffix) passage.append(this.make('span', change.suffix));
      } else passage.textContent = text;
      part.append(this.make('span', label, 'rai-diff-label'), passage);
      diff.append(part);
    }
    return diff;
  }

  private limitations(items: string[]): HTMLElement {
    const list = this.make('ul', undefined, 'rai-limitations');
    for (const limitation of items) list.append(this.make('li', limitation));
    return list;
  }

  private disclosure(key: string, label: string): HTMLDetailsElement {
    const details = this.make('details');
    details.open = this.openDetails.has(key);
    const summary = this.make('summary', label);
    const focusKey = 'disclosure-' + key;
    summary.setAttribute('data-focus-key', focusKey);
    this.focusable.set(focusKey, summary);
    this.renderedDetails.set(key, details);
    details.append(summary);
    return details;
  }

  private manuscriptOutputs(panel: ReviewPanel): ReviewOutputDescription[] {
    if (panel.manuscript.format === 'pdf')
      return [reviewOutputCopy.manuscriptPdf];
    if (panel.manuscript.origin?.scope === 'selected-files')
      return [reviewOutputCopy.selectedSources];
    if (panel.manuscript.origin?.scope === 'repository-archive')
      return [reviewOutputCopy.sourceZip];
    return [reviewOutputCopy.sourceZip, reviewOutputCopy.selectedSources];
  }

  private outputDetails(
    inputs: readonly ReviewOutputDescription[],
  ): HTMLDetailsElement {
    const details = this.disclosure(
      'review-outputs',
      'What each input produces',
    );
    details.className = 'rai-output-details';
    const list = this.make('dl');
    for (const input of inputs)
      list.append(
        this.make('dt', input.label),
        this.make(
          'dd',
          [input.preserved, input.deliverables, input.saved, input.limits].join(
            ' ',
          ),
        ),
      );
    details.append(list);
    return details;
  }

  private footer(panel: ReviewPanel): HTMLElement {
    const footer = this.make('footer', undefined, 'rai-footer');
    const actions = this.make('div', undefined, 'rai-export-actions');
    for (const item of panel.exports) {
      const reference = { ...panel.ref };
      const ready =
        this.preparedDownload?.kind === item.kind
          ? this.preparedDownload
          : undefined;
      const download = this.button(
        ready
          ? 'Download prepared file'
          : nativeDownloadLabel(item.kind, panel.manuscript.format),
        `export-${item.kind}`,
        () =>
          ready
            ? this.deliverDownload(ready)
            : this.download(item.kind, undefined, reference),
      );
      download.disabled = !!this.busy || !this.canDecide() || !item.available;
      if (item.reason) download.title = item.reason;
      actions.append(download);
      if (!item.available && item.reason)
        footer.append(this.make('p', item.reason, 'rai-muted'));
    }
    if (this.bridge.sendMessage && this.canContinueReview(panel)) {
      const reference = { ...panel.ref };
      const evidenceOnly =
        preparedCoverage(panel.progress).remaining === 0 &&
        uncheckedEvidenceFindings(panel).length > 0;
      const more = this.button(
        evidenceOnly ? 'Check remaining citations' : 'Continue review',
        'continue',
        () => this.continueReview(reference),
      );
      more.disabled = !!this.busy || !!this.blocked;
      actions.append(more);
    }
    footer.prepend(actions);
    footer.append(this.outputDetails(this.manuscriptOutputs(panel)));
    if (panel.limitations.length) {
      const limitations = this.disclosure(
        'review-limitations',
        'Review scope and limitations',
      );
      limitations.append(this.limitations(panel.limitations));
      footer.append(limitations);
    }
    footer.append(
      this.make(
        'p',
        'Review progress describes the text inspected. It does not certify complete literature coverage.',
        'rai-muted',
      ),
    );
    return footer;
  }
}

export function mountReviewPanel(
  root: HTMLElement,
  bridge: ReviewBridge,
  options?: ReviewPanelOptions,
): ReviewPanelClient {
  return new ReviewPanelClient(root, bridge, options);
}
