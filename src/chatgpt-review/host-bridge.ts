import { reviewPanelSchema } from './contracts.js';
import type {
  ReviewBridge,
  ReviewEnvironment,
  ReviewDiagnostic,
  ReviewToolResult,
  PreparedReviewDownload,
} from './client.js';

export interface ChatFileHelpers {
  uploadFile?(file: File): Promise<{ fileId: string }>;
  selectFiles?(): Promise<
    { fileId: string; fileName?: string; mimeType?: string }[]
  >;
  getFileDownloadUrl?(input: {
    fileId: string;
  }): Promise<{ downloadUrl: string }>;
}
interface SelectedManuscriptFile {
  fileId: string;
  fileName?: string;
  mimeType?: string;
}
export interface ReviewHost {
  subscribe(listener: (result: ReviewToolResult) => void): void;
  connect(): Promise<void>;
  getEnvironment?(): ReviewEnvironment | undefined;
  subscribeEnvironment?(
    listener: (environment: ReviewEnvironment) => void,
  ): (() => void) | void;
  callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<ReviewToolResult>;
  callToolLegacy?(
    name: string,
    args: Record<string, unknown>,
  ): Promise<ReviewToolResult>;
  supportsDownloads(): boolean;
  /** Browser adapters need a fresh click after asynchronous file preparation. */
  requiresDownloadGesture?: boolean;
  supportsLinks?(): boolean;
  /** Trusted adapter policy only; never inferred from tool data or delivery failure. */
  preferredDownloadDelivery?(): 'native' | 'direct';
  download?(file: {
    url: string;
    filename: string;
    mimeType: string;
  }): Promise<{ isError?: boolean | undefined }>;
  openLink?(url: string): Promise<{ isError?: boolean | undefined }>;
  updateContext?(value: Record<string, unknown>): Promise<unknown>;
  sendMessage?(text: string): Promise<unknown>;
  requestDisplayMode?(mode: 'inline' | 'fullscreen'): Promise<unknown>;
}
const object = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;

function explicitHostFailure(value: unknown): boolean {
  const result = object(value);
  return result?.status === 'error' || result?.isError === true;
}

function summaryMatchesRef(
  value: unknown,
  expected: { handle: string; version: number },
): boolean {
  const root = object(value);
  for (const container of [root, object(root?.result)]) {
    if (!container) continue;
    if (explicitHostFailure(container)) return false;
    if (container.view === 'intake') return false;
    if (!Object.hasOwn(container, 'review')) {
      if (container.view === 'review') return false;
      continue;
    }
    const review = object(container.review);
    const ref = object(review?.ref);
    // mcp.ts summary() returns ref, both at review and at result.review.
    // Flattened public handle/version fields are not a supported RAi contract.
    if (
      !review ||
      !ref ||
      Object.hasOwn(review, 'handle') ||
      Object.hasOwn(review, 'version') ||
      ref.handle !== expected.handle ||
      ref.version !== expected.version
    )
      return false;
  }
  return true;
}

/** Only private host metadata can supply a panel/capability; toolOutput is not authority. */
function hydratedHostResult(
  globals: Record<string, unknown>,
): ReviewToolResult | undefined {
  const metadata = object(globals.toolResponseMetadata);
  if (!metadata || explicitHostFailure(metadata)) return undefined;
  const envelopes: Record<string, unknown>[] = [];
  // Inspect every simultaneous representation; none silently overrides another.
  if (
    Object.hasOwn(metadata, 'panel') ||
    Object.hasOwn(metadata, 'uiCapability')
  )
    envelopes.push({ _meta: metadata });
  if (Object.hasOwn(metadata, '_meta')) {
    if (!object(metadata._meta)) return undefined;
    envelopes.push(metadata);
  }
  for (const key of ['mcp_tool_result', 'call_tool_result']) {
    if (!Object.hasOwn(metadata, key)) continue;
    const envelope = object(metadata[key]);
    if (!envelope || !object(envelope._meta)) return undefined;
    envelopes.push(envelope);
  }
  let result: ReviewToolResult | undefined;
  for (const envelope of envelopes) {
    if (explicitHostFailure(envelope)) return undefined;
    const meta = object(envelope._meta);
    const parsed = reviewPanelSchema.safeParse(meta?.panel);
    const capability = meta?.uiCapability;
    if (
      !parsed.success ||
      typeof capability !== 'string' ||
      !capability.length ||
      capability.length > 8192
    )
      return undefined;
    for (const summary of [globals.toolOutput, envelope.structuredContent]) {
      if (!summaryMatchesRef(summary, parsed.data.ref)) return undefined;
    }
    if (
      result &&
      (JSON.stringify(result._meta?.panel) !== JSON.stringify(parsed.data) ||
        result?._meta?.uiCapability !== capability)
    )
      return undefined;
    result = {
      _meta: { panel: parsed.data, uiCapability: capability },
      ...(Array.isArray(envelope.content) ? { content: envelope.content } : {}),
      ...(envelope.structuredContent !== undefined ||
      globals.toolOutput !== undefined
        ? {
            structuredContent: envelope.structuredContent ?? globals.toolOutput,
          }
        : {}),
    };
  }
  return result;
}

/** Standards first; compatibility snapshots never replace a received standard result. */
export function createHostResultRelay(
  listener: (result: ReviewToolResult) => void,
) {
  let standardSeen = false;
  let updatesSeen = false;
  let globals: Record<string, unknown> = {};
  let last: { handle: string; version: number; capability: string } | undefined;
  const emit = () => {
    if (standardSeen) return;
    const result = hydratedHostResult(globals);
    const parsed = reviewPanelSchema.safeParse(result?._meta?.panel);
    const capability = result?._meta?.uiCapability;
    if (!result || !parsed.success || typeof capability !== 'string') return;
    const ref = parsed.data.ref;
    if (last?.handle === ref.handle && ref.version < last.version) return;
    if (
      last?.handle === ref.handle &&
      last.version === ref.version &&
      last.capability === capability
    )
      return;
    last = { ...ref, capability };
    listener(result);
  };

  return {
    standard(result: ReviewToolResult) {
      standardSeen = true;
      listener(result);
    },
    hydrate(value: unknown) {
      if (standardSeen || updatesSeen || last) return;
      const snapshot = object(value);
      if (!snapshot) return;
      globals = {};
      for (const key of ['toolOutput', 'toolResponseMetadata'])
        if (Object.hasOwn(snapshot, key)) globals[key] = snapshot[key];
      emit();
    },
    updateGlobals(value: unknown) {
      if (standardSeen) return;
      const patch = object(value);
      if (!patch) return;
      let changed = false;
      for (const key of ['toolOutput', 'toolResponseMetadata'])
        if (Object.hasOwn(patch, key)) {
          globals[key] = patch[key];
          changed = true;
        }
      if (!changed) return;
      updatesSeen = true;
      emit();
    },
  };
}
function resultCode(result: ReviewToolResult): string | undefined {
  const structured = object(result.structuredContent);
  if (typeof structured?.code === 'string') return structured.code;
  for (const item of result.content ?? []) {
    const block = object(item);
    if (block?.type !== 'text' || typeof block.text !== 'string') continue;
    try {
      const value = object(JSON.parse(block.text));
      if (typeof value?.code === 'string') return value.code;
    } catch {
      /* Other tool text is not an error code. */
    }
  }
  return undefined;
}
const diagnosticCodes = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'UI_CAPABILITY_REQUIRED',
  'UI_CAPABILITY_INVALID',
  'UI_CAPABILITY_EXPIRED',
  'REVIEW_NOT_FOUND',
  'REVIEW_STALE',
  'REVIEW_VERSION_CONFLICT',
  'REVIEW_INVALID_INPUT',
  'REVIEW_LIMIT',
  'REVIEW_STORAGE_UNAVAILABLE',
  'REVIEW_EXPORT_UNAVAILABLE',
  'REVIEW_DOWNLOAD_UNAVAILABLE',
  'REVIEW_DOWNLOAD_LIMIT',
  'FILE_HOST_DENIED',
  'FILE_REFERENCE_UNAVAILABLE',
  'MANUSCRIPT_FILES_TOO_LARGE',
  'GITHUB_ACCESS_REQUIRED',
  'GITHUB_UNAVAILABLE',
  'CANCELLED',
]);
const rpcCode = (error: unknown): number | undefined => {
  const code = object(error)?.code;
  return typeof code === 'number' &&
    Number.isSafeInteger(code) &&
    code >= -32768 &&
    code <= 32767
    ? code
    : undefined;
};
const operationFor = (name: string): ReviewDiagnostic['operation'] =>
  name === 'rai_review_decide'
    ? 'decision'
    : name === 'rai_review_download'
      ? 'export'
      : name === 'rai_review_panel_read' || name === 'rai_review_panel'
        ? 'refresh'
        : 'intake';

/** The capability remains inside this adapter and is never sent as model context. */
export function createHostReviewBridge(
  host: ReviewHost,
  files?: ChatFileHelpers,
): ReviewBridge {
  const listeners = new Set<(result: ReviewToolResult) => void>();
  const environmentListeners = new Set<
    (environment: ReviewEnvironment) => void
  >();
  let environment = host.getEnvironment?.();
  const receiveEnvironment = (value: ReviewEnvironment) => {
    environment = {
      ...environment,
      ...value,
      ...(environment?.styles || value.styles
        ? {
            styles: {
              variables: {
                ...environment?.styles?.variables,
                ...value.styles?.variables,
              },
            },
          }
        : {}),
    };
    for (const listener of environmentListeners) listener(environment);
  };
  host.subscribeEnvironment?.(receiveEnvironment);
  const capabilities = new Map<string, { version: number; token: string }>();
  let context: Record<string, unknown> = {};
  let latest: ReviewToolResult | undefined;
  let activeHandle: string | undefined;
  let downloadSequence = 0;
  let preparedDownload:
    | (PreparedReviewDownload & {
        url: string;
        mimeType: string;
        delivery?: 'direct';
      })
    | undefined;
  const discardDownload = () => {
    downloadSequence++;
    preparedDownload = undefined;
  };
  let pendingFiles: SelectedManuscriptFile[] | undefined;
  const uploaded = new WeakMap<File, SelectedManuscriptFile>();
  let diagnostic: ReviewDiagnostic | undefined;
  const diagnosticListeners = new Set<(diagnostic: ReviewDiagnostic) => void>();
  const announce = () => {
    if (diagnostic)
      for (const listener of diagnosticListeners) listener({ ...diagnostic });
  };
  const fileFailure = (
    code:
      | 'FILE_DOWNLOAD_URL_MISSING'
      | 'FILE_DOWNLOAD_URL_INVALID'
      | 'FILE_ID_MISSING'
      | 'FILE_REFERENCE_UNAVAILABLE',
  ) => {
    diagnostic = {
      operation: 'intake',
      stage: 'file-helper',
      outcome: 'error',
      clientCode: code,
    };
    announce();
    return Error(code);
  };
  const receive = (result: ReviewToolResult) => {
    if (result.isError) discardDownload();
    const parsed = reviewPanelSchema.safeParse(result._meta?.panel);
    if (parsed.success && typeof result._meta?.uiCapability === 'string') {
      const ref = parsed.data.ref,
        previous = capabilities.get(ref.handle);
      if (previous && ref.version < previous.version) return;
      if (
        activeHandle &&
        (activeHandle !== ref.handle ||
          capabilities.get(activeHandle)?.version !== ref.version ||
          !['ready', 'partial'].includes(parsed.data.state))
      )
        discardDownload();
      if (!previous || ref.version >= previous.version) {
        if (capabilities.size > 4) capabilities.clear();
        capabilities.set(ref.handle, {
          version: ref.version,
          token: result._meta.uiCapability,
        });
        context = { raiReview: ref };
        activeHandle = ref.handle;
      }
    }
    latest = result;
    for (const listener of listeners) listener(result);
  };
  host.subscribe(receive);
  const invokeTool = async (
    name: string,
    args: Record<string, unknown>,
  ): Promise<ReviewToolResult> => {
    diagnostic = {
      operation: operationFor(name),
      stage: 'host-tool',
      outcome: 'pending',
      transport: 'mcp',
    };
    announce();
    let result: ReviewToolResult;
    try {
      result = await host.callTool(name, args);
    } catch (error) {
      diagnostic.outcome = 'error';
      const code = rpcCode(error);
      if (code !== undefined) diagnostic.rpcCode = code;
      announce();
      // A documented equivalent is used only when the standard method is unavailable.
      // Authorization, validation and domain errors never trigger another transport.
      if (code === -32601 && host.callToolLegacy) {
        diagnostic.transport = 'legacy';
        diagnostic.outcome = 'pending';
        announce();
        try {
          result = await host.callToolLegacy(name, args);
        } catch (legacyError) {
          const legacyCode = rpcCode(legacyError);
          if (legacyCode !== undefined) diagnostic.rpcCode = legacyCode;
          diagnostic.outcome = 'error';
          announce();
          throw Error('UI_TOOL_CALL_FAILED');
        }
      } else throw Error('UI_TOOL_CALL_FAILED');
    }
    const serverCode = resultCode(result);
    diagnostic = {
      ...diagnostic,
      stage: 'server',
      outcome: result.isError ? 'error' : 'complete',
      ...(result.isError
        ? {
            serverCode:
              serverCode && diagnosticCodes.has(serverCode)
                ? serverCode
                : 'UNRECOGNIZED_SERVER_ERROR',
          }
        : {}),
    };
    announce();
    return result;
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await invokeTool(name, args);
    // An operation from an older card cannot replace a newly opened review.
    if (
      typeof args.handle === 'string' &&
      activeHandle &&
      args.handle !== activeHandle
    )
      return result;
    const responsePanel = reviewPanelSchema.safeParse(result._meta?.panel);
    if (
      typeof args.handle === 'string' &&
      responsePanel.success &&
      responsePanel.data.ref.handle !== args.handle
    )
      throw Error('INVALID_PANEL_RESULT');
    receive(result);
    return result;
  };
  const startReview = async (result: ReviewToolResult) => {
    if (result.isError) return result;
    const outer = object(result.structuredContent),
      intake = object(outer?.result) ?? outer;
    const project = object(intake?.project),
      snapshot = object(intake?.snapshot),
      receipt = object(intake?.receipt);
    const preparation = object(intake?.preparation);
    const preparationState = preparation?.state;
    if (
      typeof project?.id === 'string' &&
      typeof snapshot?.id === 'string' &&
      typeof receipt?.id === 'string'
    ) {
      context = {
        raiIntake: {
          projectId: project.id,
          snapshotId: snapshot.id,
          importId: receipt.id,
          ...(preparationState === 'needs-input' ||
          preparationState === 'partial'
            ? {
                preparation: {
                  state: preparationState,
                  issues: Array.isArray(preparation?.issues)
                    ? preparation.issues.slice(0, 20).map((issue) => {
                        const item = object(issue);
                        return {
                          code:
                            typeof item?.code === 'string'
                              ? item.code.slice(0, 160)
                              : 'SOURCE_FILE_UNAVAILABLE',
                          message:
                            typeof item?.message === 'string'
                              ? item.message.slice(0, 1000)
                              : 'A source file is unavailable.',
                        };
                      })
                    : [],
                },
              }
            : {}),
        },
      };
      await host.updateContext?.(context);
      await host.sendMessage?.(
        preparationState === 'needs-input'
          ? 'Help me complete this manuscript upload with the missing source files or original project ZIP.'
          : preparationState === 'partial'
            ? 'Review the available manuscript text with RAi, and show the missing source files or extraction limits alongside the findings.'
            : 'Review the manuscript I just selected with RAi. Check the available text and citation evidence, then show the findings and proposed changes in the review panel.',
      );
      if (preparationState !== 'needs-input') pendingFiles = undefined;
    }
    return result;
  };
  async function importFiles(selected: SelectedManuscriptFile[]) {
    if (!files?.getFileDownloadUrl) throw Error('FILE_REFERENCE_UNAVAILABLE');
    if (!selected.length || selected.length > 32)
      throw Error('MANUSCRIPT_FILES_TOO_LARGE');
    pendingFiles = selected.map((file) => ({ ...file }));
    const references: Record<string, string>[] = [];
    for (const file of selected) {
      if (
        typeof file.fileId !== 'string' ||
        !file.fileId ||
        /[\x00-\x20\x7f]/u.test(file.fileId)
      )
        throw fileFailure('FILE_ID_MISSING');
      let response: Record<string, unknown> | undefined;
      try {
        response = object(
          await files.getFileDownloadUrl({ fileId: file.fileId }),
        );
      } catch {
        throw fileFailure('FILE_REFERENCE_UNAVAILABLE');
      }
      if (typeof response?.downloadUrl !== 'string' || !response.downloadUrl)
        throw fileFailure('FILE_DOWNLOAD_URL_MISSING');
      const downloadUrl = response.downloadUrl;
      try {
        const selectedUrl = new URL(downloadUrl);
        if (
          selectedUrl.protocol !== 'https:' ||
          selectedUrl.username ||
          selectedUrl.password ||
          selectedUrl.hash
        )
          throw Error();
      } catch {
        throw fileFailure('FILE_DOWNLOAD_URL_INVALID');
      }
      references.push({
        download_url: downloadUrl,
        file_id: file.fileId,
        ...(file.fileName ? { file_name: file.fileName } : {}),
        ...(file.mimeType ? { mime_type: file.mimeType } : {}),
      });
    }
    const plural =
      selected.length > 1 || /\.tex$/iu.test(selected[0]?.fileName ?? '');
    return startReview(
      await call(
        plural ? 'rai_review_import_files' : 'rai_review_import_file',
        plural ? { files: references } : { file: references[0] },
      ),
    );
  }
  async function uploadFile(file: File): Promise<SelectedManuscriptFile> {
    const cached = uploaded.get(file);
    if (cached) return cached;
    if (!files?.uploadFile) throw Error('FILE_REFERENCE_UNAVAILABLE');
    let response: Record<string, unknown> | undefined;
    try {
      response = object(await files.uploadFile(file));
    } catch {
      throw fileFailure('FILE_REFERENCE_UNAVAILABLE');
    }
    if (typeof response?.fileId !== 'string' || !response.fileId)
      throw fileFailure('FILE_ID_MISSING');
    const fileId = response.fileId;
    const selected = {
      fileId,
      fileName: file.name,
      ...(file.type ? { mimeType: file.type } : {}),
    };
    uploaded.set(file, selected);
    return selected;
  }
  async function deliver(
    target: { url: string; filename: string; mimeType: string },
    forced?: 'direct',
  ): Promise<'native' | 'direct'> {
    const canTryDirect = !!host.openLink && (host.supportsLinks?.() ?? true);
    const nativeAdvertised = host.supportsDownloads();
    const preferDirect =
      canTryDirect && host.preferredDownloadDelivery?.() === 'direct';
    let delivery: 'native' | 'direct';
    if (
      forced !== 'direct' &&
      !preferDirect &&
      nativeAdvertised &&
      host.download
    ) {
      diagnostic = {
        operation: 'export',
        stage: 'native-download',
        outcome: 'pending',
        nativeAdvertised,
        canTryDirect,
      };
      announce();
      let response: { isError?: boolean | undefined };
      try {
        response = await host.download(target);
      } catch (error) {
        diagnostic.outcome = 'error';
        const code = rpcCode(error);
        if (code !== undefined) diagnostic.rpcCode = code;
        announce();
        throw Error('DOWNLOAD_NATIVE_FAILED');
      }
      if (response.isError) {
        diagnostic.outcome = 'rejected';
        announce();
        throw Error('DOWNLOAD_NATIVE_REJECTED');
      }
      diagnostic.outcome = 'complete';
      announce();
      delivery = 'native';
    } else if (canTryDirect && host.openLink) {
      diagnostic = {
        operation: 'export',
        stage: 'direct-download',
        outcome: 'pending',
        nativeAdvertised,
        canTryDirect: true,
      };
      announce();
      let response: { isError?: boolean | undefined };
      try {
        response = await host.openLink(target.url);
      } catch (error) {
        diagnostic.outcome = 'error';
        const code = rpcCode(error);
        if (code !== undefined) diagnostic.rpcCode = code;
        announce();
        throw Error('DOWNLOAD_DIRECT_FAILED');
      }
      if (response.isError) {
        diagnostic.outcome = 'rejected';
        announce();
        throw Error('DOWNLOAD_DIRECT_REJECTED');
      }
      diagnostic.outcome = 'complete';
      announce();
      delivery = 'direct';
    } else {
      diagnostic = {
        operation: 'export',
        stage: 'direct-download',
        outcome: 'unavailable',
        nativeAdvertised,
        canTryDirect: false,
      };
      announce();
      throw Error('DOWNLOAD_METHOD_UNAVAILABLE');
    }
    return delivery;
  }

  const bridge: ReviewBridge = {
    subscribeDiagnostic(listener) {
      diagnosticListeners.add(listener);
      if (diagnostic) listener({ ...diagnostic });
      return () => diagnosticListeners.delete(listener);
    },
    getDiagnostic: () => (diagnostic ? { ...diagnostic } : undefined),
    reopenReview: (handle) => call('rai_review_panel', { handle }),
    subscribe(listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      return () => listeners.delete(listener);
    },
    async connect() {
      await host.connect();
      const initial = host.getEnvironment?.();
      if (initial) receiveEnvironment(initial);
    },
    getEnvironment: () => environment,
    subscribeEnvironment(listener) {
      environmentListeners.add(listener);
      if (environment) listener(environment);
      return () => environmentListeners.delete(listener);
    },
    getPendingIntake: () =>
      pendingFiles
        ? {
            filenames: pendingFiles.map(
              (file) => file.fileName ?? 'Selected manuscript file',
            ),
          }
        : undefined,
    retryIntake: async () =>
      pendingFiles ? importFiles(pendingFiles) : undefined,
    discardPreparedDownload: discardDownload,
    deliverPreparedDownload(input) {
      const file = preparedDownload;
      if (
        !file ||
        activeHandle !== input.handle ||
        file.handle !== input.handle ||
        file.version !== input.expectedVersion ||
        file.kind !== input.kind ||
        capabilities.get(input.handle)?.version !== file.version
      )
        throw Error('REVIEW_VERSION_CONFLICT');
      discardDownload();
      if (Date.parse(file.expiresAt) <= Date.now())
        throw Error('DOWNLOAD_EXPIRED');
      return deliver(file, file.delivery);
    },
    async callAction(input) {
      diagnostic = undefined;
      const capability = capabilities.get(input.handle);
      if (!capability) {
        diagnostic = {
          operation:
            input.action === 'export'
              ? 'export'
              : input.action === 'decision'
                ? 'decision'
                : 'refresh',
          stage: 'authority',
          outcome: 'unavailable',
          serverCode: 'UI_CAPABILITY_REQUIRED',
        };
        announce();
        throw Error('UI_CAPABILITY_REQUIRED');
      }
      if (input.action === 'refresh')
        return call('rai_review_panel_read', {
          handle: input.handle,
          uiCapability: capability.token,
        });
      if (input.action === 'decision') {
        if (input.expectedVersion !== capability.version)
          throw Error('REVIEW_VERSION_CONFLICT');
        discardDownload();
        return call('rai_review_decide', {
          handle: input.handle,
          expectedVersion: input.expectedVersion,
          findingId: input.findingId,
          action: input.decision,
          idempotencyKey: input.idempotencyKey,
          uiCapability: capability.token,
        });
      }
      const expectedVersion = input.expectedVersion ?? capability.version;
      if (expectedVersion !== capability.version)
        throw Error('REVIEW_VERSION_CONFLICT');
      discardDownload();
      const sequence = downloadSequence;
      const result = await call('rai_review_download', {
        handle: input.handle,
        kind: input.kind,
        uiCapability: capability.token,
      });
      if (result.isError) return result;
      const file = object(result._meta?.download);
      const nativeAdvertised = host.supportsDownloads();
      const receiptInvalid = () => {
        diagnostic = {
          operation: 'export',
          stage: 'download-receipt',
          outcome: 'error',
          nativeAdvertised,
          canTryDirect: false,
        };
        announce();
        return Error('DOWNLOAD_RECEIPT_INVALID');
      };
      if (
        !file ||
        typeof file.url !== 'string' ||
        typeof file.filename !== 'string' ||
        typeof file.mimeType !== 'string'
      )
        throw receiptInvalid();
      let url: URL;
      try {
        url = new URL(file.url);
      } catch {
        throw receiptInvalid();
      }
      if (
        !['https:', 'http:'].includes(url.protocol) ||
        (url.protocol === 'http:' &&
          !['127.0.0.1', 'localhost'].includes(url.hostname)) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !/^\/chatgpt\/download\/[A-Za-z0-9_-]{43}$/u.test(url.pathname)
      )
        throw receiptInvalid();
      if (
        (activeHandle && activeHandle !== input.handle) ||
        capabilities.get(input.handle)?.version !== expectedVersion ||
        sequence !== downloadSequence
      )
        throw Error('REVIEW_VERSION_CONFLICT');
      const target = {
        url: url.href,
        filename: file.filename,
        mimeType: file.mimeType,
      };
      if (host.requiresDownloadGesture) {
        if (
          typeof file.expiresAt !== 'string' ||
          !Number.isFinite(Date.parse(file.expiresAt))
        )
          throw receiptInvalid();
        if (Date.parse(file.expiresAt) <= Date.now())
          throw Error('DOWNLOAD_EXPIRED');
        const descriptor: PreparedReviewDownload = {
          handle: input.handle,
          version: expectedVersion,
          kind: input.kind,
          filename: file.filename,
          expiresAt: file.expiresAt,
        };
        preparedDownload = {
          ...descriptor,
          ...target,
          ...(input.delivery ? { delivery: input.delivery } : {}),
        };
        const { download: privateDownload, ...metadata } = result._meta ?? {};
        void privateDownload;
        return {
          ...result,
          _meta: {
            ...metadata,
            downloadDelivery: 'prepared',
            preparedDownload: descriptor,
          },
        };
      }
      const delivery = await deliver(target, input.delivery);
      return {
        ...result,
        _meta: {
          ...result._meta,
          downloadDelivery: delivery,
          downloadDiagnostic: bridge.getDiagnostic?.(),
        },
      };
    },
    importRepository: async (url) => {
      const result = await invokeTool('rai_review_import_repository', {
        url,
      });
      if (
        result.isError &&
        resultCode(result) === 'GITHUB_ACCESS_REQUIRED' &&
        host.sendMessage
      ) {
        const selected = new URL(url);
        if (
          selected.protocol === 'https:' &&
          selected.hostname === 'github.com' &&
          !selected.username &&
          !selected.password &&
          !selected.port
        ) {
          const safeUrl = selected.origin + selected.pathname;
          context = { raiRepository: { url: safeUrl } };
          await host.updateContext?.(context);
          await host.sendMessage(
            'Review the manuscript in this GitHub repository using my already-connected GitHub access: ' +
              safeUrl +
              '. Show the evidence and proposed changes in the RAi review panel. If connected access is unavailable, ask me to attach the source ZIP.',
          );
          const handoff: ReviewToolResult = {
            structuredContent: {
              status: 'ok',
              result: {
                status: 'handoff_requested',
                message:
                  'Asked the assistant to open the selected repository through connected GitHub. The manuscript has not been imported yet.',
              },
            },
          };
          receive(handoff);
          return handoff;
        }
      }
      receive(result);
      return startReview(result);
    },
    ...(host.requestDisplayMode
      ? { requestDisplayMode: (mode) => host.requestDisplayMode!(mode) }
      : {}),
    ...(host.sendMessage
      ? {
          sendMessage: async (text) => {
            await host.updateContext?.(context);
            return host.sendMessage!(text);
          },
        }
      : {}),
  };
  if (files?.uploadFile && files.getFileDownloadUrl) {
    bridge.uploadManuscript = async (file) => {
      return importFiles([await uploadFile(file)]);
    };
    bridge.uploadManuscriptFiles = async (selected) => {
      if (
        !selected.length ||
        selected.length > 32 ||
        selected.reduce((bytes, file) => bytes + file.size, 0) >
          10 * 1024 * 1024
      )
        throw Error('MANUSCRIPT_FILES_TOO_LARGE');
      const references: SelectedManuscriptFile[] = [];
      for (const file of selected) references.push(await uploadFile(file));
      return importFiles(references);
    };
  }
  if (files?.selectFiles && files.getFileDownloadUrl)
    bridge.selectManuscript = async () => {
      const selected = await files.selectFiles!();
      return selected.length ? importFiles(selected) : undefined;
    };
  return bridge;
}
