import { reviewPanelSchema } from './contracts.js';
import type { ReviewBridge, ReviewToolResult } from './client.js';

export interface ChatFileHelpers {
  uploadFile?(file: File): Promise<{ fileId: string }>;
  selectFiles?(): Promise<
    { fileId: string; fileName?: string; mimeType?: string }[]
  >;
  getFileDownloadUrl?(input: {
    fileId: string;
  }): Promise<{ downloadUrl: string }>;
}
export interface ReviewHost {
  subscribe(listener: (result: ReviewToolResult) => void): void;
  connect(): Promise<void>;
  callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<ReviewToolResult>;
  supportsDownloads(): boolean;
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

/** The capability remains inside this adapter and is never sent as model context. */
export function createHostReviewBridge(
  host: ReviewHost,
  files?: ChatFileHelpers,
): ReviewBridge {
  const listeners = new Set<(result: ReviewToolResult) => void>();
  const capabilities = new Map<string, { version: number; token: string }>();
  let context: Record<string, unknown> = {};
  let latest: ReviewToolResult | undefined;
  const receive = (result: ReviewToolResult) => {
    const parsed = reviewPanelSchema.safeParse(result._meta?.panel);
    if (parsed.success && typeof result._meta?.uiCapability === 'string') {
      const ref = parsed.data.ref,
        previous = capabilities.get(ref.handle);
      if (!previous || ref.version >= previous.version) {
        if (capabilities.size > 4) capabilities.clear();
        capabilities.set(ref.handle, {
          version: ref.version,
          token: result._meta.uiCapability,
        });
        context = { raiReview: ref };
      }
    }
    latest = result;
    for (const listener of listeners) listener(result);
  };
  host.subscribe(receive);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await host.callTool(name, args);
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
        },
      };
      await host.updateContext?.(context);
      await host.sendMessage?.(
        'Review the manuscript I just selected with RAi. Check the available text and citation evidence, then show the findings and proposed changes in the review panel.',
      );
    }
    return result;
  };
  async function importFile(file: {
    fileId: string;
    fileName?: string;
    mimeType?: string;
  }) {
    if (!files?.getFileDownloadUrl) throw Error('FILE_REFERENCE_UNAVAILABLE');
    const { downloadUrl } = await files.getFileDownloadUrl({
      fileId: file.fileId,
    });
    return startReview(
      await call('rai_review_import_file', {
        file: {
          download_url: downloadUrl,
          file_id: file.fileId,
          ...(file.fileName ? { file_name: file.fileName } : {}),
          ...(file.mimeType ? { mime_type: file.mimeType } : {}),
        },
      }),
    );
  }
  const bridge: ReviewBridge = {
    subscribe(listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      return () => listeners.delete(listener);
    },
    connect: () => host.connect(),
    async callAction(input) {
      const capability = capabilities.get(input.handle);
      if (!capability) throw Error('UI_CAPABILITY_REQUIRED');
      if (input.action === 'refresh')
        return call('rai_review_panel_read', {
          handle: input.handle,
          uiCapability: capability.token,
        });
      if (input.action === 'decision') {
        if (input.expectedVersion !== capability.version)
          throw Error('REVIEW_VERSION_CONFLICT');
        return call('rai_review_decide', {
          handle: input.handle,
          expectedVersion: input.expectedVersion,
          findingId: input.findingId,
          action: input.decision,
          idempotencyKey: input.idempotencyKey,
          uiCapability: capability.token,
        });
      }
      const result = await call('rai_review_download', {
        handle: input.handle,
        kind: input.kind,
        uiCapability: capability.token,
      });
      if (result.isError) return result;
      const file = object(result._meta?.download);
      if (
        !file ||
        typeof file.url !== 'string' ||
        typeof file.filename !== 'string' ||
        typeof file.mimeType !== 'string'
      )
        throw Error('DOWNLOAD_UNAVAILABLE');
      const url = new URL(file.url);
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
        throw Error('DOWNLOAD_UNAVAILABLE');
      const target = {
        url: url.href,
        filename: file.filename,
        mimeType: file.mimeType,
      };
      let delivery: 'native' | 'direct';
      if (host.supportsDownloads() && host.download) {
        const response = await host.download(target);
        if (response.isError) throw Error('DOWNLOAD_UNAVAILABLE');
        delivery = 'native';
      } else if (host.openLink) {
        const response = await host.openLink(target.url);
        if (response.isError) throw Error('DOWNLOAD_UNAVAILABLE');
        delivery = 'direct';
      } else throw Error('DOWNLOAD_UNAVAILABLE');
      return {
        ...result,
        _meta: { ...result._meta, downloadDelivery: delivery },
      };
    },
    importRepository: async (url) => {
      const result = await host.callTool('rai_review_import_repository', {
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
                  'Asked ChatGPT to open the selected repository through connected GitHub. The manuscript has not been imported yet.',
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
  if (files?.uploadFile && files.getFileDownloadUrl)
    bridge.uploadManuscript = async (file) => {
      const { fileId } = await files.uploadFile!(file);
      return importFile({
        fileId,
        fileName: file.name,
        ...(file.type ? { mimeType: file.type } : {}),
      });
    };
  if (files?.selectFiles && files.getFileDownloadUrl)
    bridge.selectManuscript = async () => {
      const selected = await files.selectFiles!();
      return selected[0] ? importFile(selected[0]) : undefined;
    };
  return bridge;
}
