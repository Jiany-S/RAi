import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { mountReviewPanel } from './client.js';
import type { ReviewEnvironment, ReviewToolResult } from './client.js';
import {
  createHostResultRelay,
  createHostReviewBridge,
} from './host-bridge.js';
import type { ChatFileHelpers, ReviewHost } from './host-bridge.js';
import { openReviewArtifactLink } from './artifact-links.js';

const root = document.getElementById('root');
if (!root) throw Error('REVIEW_UI_ROOT_MISSING');
const app = new App({ name: 'RAi citation review', version: '1.0.0' }, {});
const environmentListeners = new Set<
  (environment: ReviewEnvironment) => void
>();
function environment(): ReviewEnvironment | undefined {
  const context = app.getHostContext();
  if (!context) return undefined;
  return {
    ...(context.theme ? { theme: context.theme } : {}),
    ...(context.displayMode === 'inline' || context.displayMode === 'fullscreen'
      ? { displayMode: context.displayMode }
      : {}),
    ...(context.safeAreaInsets
      ? { safeAreaInsets: context.safeAreaInsets }
      : {}),
    ...(context.styles?.variables
      ? {
          styles: {
            variables: Object.fromEntries(
              Object.entries(context.styles.variables).filter(
                (entry): entry is [string, string] =>
                  typeof entry[1] === 'string',
              ),
            ),
          },
        }
      : {}),
  };
}
function applyEnvironment() {
  const context = app.getHostContext();
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables)
    applyHostStyleVariables(context.styles.variables);
  const value = environment();
  if (value) for (const listener of environmentListeners) listener(value);
}
app.onhostcontextchanged = applyEnvironment;
function result(
  value: Awaited<ReturnType<App['callServerTool']>>,
): ReviewToolResult {
  return {
    content: value.content,
    ...(value.isError === undefined ? {} : { isError: value.isError }),
    ...(value.structuredContent === undefined
      ? {}
      : { structuredContent: value.structuredContent }),
    ...(value._meta === undefined ? {} : { _meta: value._meta }),
  };
}
const openai = (
  window as Window & {
    openai?: ChatFileHelpers & {
      callTool?(
        name: string,
        args: Record<string, unknown>,
      ): Promise<ReviewToolResult>;
      openExternal?(input: {
        href: string;
        redirectUrl?: boolean;
      }): Promise<unknown>;
    };
  }
).openai;
let resultRelay: ReturnType<typeof createHostResultRelay> | undefined;
const initialGlobals = () => (window as Window & { openai?: unknown }).openai;
const host: ReviewHost = {
  requiresDownloadGesture: true,
  subscribe(listener) {
    const relay = createHostResultRelay(listener);
    resultRelay = relay;
    // Register both result channels before connecting; some hosts hydrate before mount.
    app.ontoolresult = (value) => relay.standard(result(value));
    window.addEventListener('openai:set_globals', (event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (detail && typeof detail === 'object' && 'globals' in detail)
        relay.updateGlobals(detail.globals);
    });
    relay.hydrate(initialGlobals());
  },
  async connect() {
    await app.connect();
    resultRelay?.hydrate(initialGlobals());
    applyEnvironment();
  },
  getEnvironment: environment,
  subscribeEnvironment(listener) {
    environmentListeners.add(listener);
    return () => environmentListeners.delete(listener);
  },
  callTool: async (name, args) =>
    result(await app.callServerTool({ name, arguments: args })),
  ...(openai?.callTool
    ? {
        callToolLegacy: (name: string, args: Record<string, unknown>) =>
          openai.callTool!(name, args),
      }
    : {}),
  supportsDownloads: () => !!app.getHostCapabilities()?.downloadFile,
  supportsLinks: () =>
    !!app.getHostCapabilities()?.openLinks || !!openai?.openExternal,
  preferredDownloadDelivery: () => (openai?.openExternal ? 'direct' : 'native'),
  download: (file) =>
    app.downloadFile({
      contents: [
        {
          type: 'resource_link',
          uri: file.url,
          name: file.filename,
          mimeType: file.mimeType,
        },
      ],
    }),
  openLink: (url) =>
    openReviewArtifactLink(url, {
      ...(openai?.openExternal
        ? { openExternal: (input) => openai.openExternal!(input) }
        : {}),
      ...(app.getHostCapabilities()?.openLinks
        ? { openStandardLink: (target) => app.openLink({ url: target }) }
        : {}),
    }),
  updateContext: async (value) => {
    if (app.getHostCapabilities()?.updateModelContext)
      return app.updateModelContext({ structuredContent: value });
  },
  sendMessage: (text) =>
    app.sendMessage({ role: 'user', content: [{ type: 'text', text }] }),
  requestDisplayMode: (mode) => app.requestDisplayMode({ mode }),
};
const bridge = createHostReviewBridge(host, openai);
const client = mountReviewPanel(
  root,
  {
    ...bridge,
    supportsSourceLinks: () =>
      !!openai?.openExternal || !!app.getHostCapabilities()?.openLinks,
    openSourceLink: async (url: string) => {
      const response = openai?.openExternal
        ? await openai.openExternal({ href: url, redirectUrl: false })
        : await app.openLink({ url });
      if (
        response &&
        typeof response === 'object' &&
        'isError' in response &&
        response.isError === true
      )
        throw Error('SOURCE_LINK_UNAVAILABLE');
    },
  },
  { verifyOnConnect: true },
);
void client.start();
