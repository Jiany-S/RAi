import { App } from '@modelcontextprotocol/ext-apps';
import { mountReviewPanel } from './client.js';
import type { ReviewToolResult } from './client.js';
import { createHostReviewBridge } from './host-bridge.js';
import type { ChatFileHelpers, ReviewHost } from './host-bridge.js';

const root = document.getElementById('root');
if (!root) throw Error('REVIEW_UI_ROOT_MISSING');
const app = new App({ name: 'RAi citation review', version: '1.0.0' }, {});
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
      openExternal?(input: {
        href: string;
        redirectUrl?: boolean;
      }): Promise<unknown>;
    };
  }
).openai;
const host: ReviewHost = {
  subscribe(listener) {
    app.ontoolresult = (value) => listener(result(value));
  },
  connect: () => app.connect(),
  callTool: async (name, args) =>
    result(await app.callServerTool({ name, arguments: args })),
  supportsDownloads: () => !!app.getHostCapabilities()?.downloadFile,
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
  openLink: async (url) => {
    if (app.getHostCapabilities()?.openLinks) return app.openLink({ url });
    if (openai?.openExternal) {
      await openai.openExternal({ href: url, redirectUrl: false });
      return {};
    }
    throw Error('DOWNLOAD_UNAVAILABLE');
  },
  updateContext: async (value) => {
    if (app.getHostCapabilities()?.updateModelContext)
      return app.updateModelContext({ structuredContent: value });
  },
  sendMessage: (text) =>
    app.sendMessage({ role: 'user', content: [{ type: 'text', text }] }),
  requestDisplayMode: (mode) => app.requestDisplayMode({ mode }),
};
const bridge = createHostReviewBridge(host, openai);
const client = mountReviewPanel(root, bridge);
void client.start();
