import { afterEach, expect, it, vi } from 'vitest';
import type {
  ReviewBridge,
  ReviewToolResult,
} from '../../src/chatgpt-review/client.js';
import type { ReviewPanel } from '../../src/chatgpt-review/contracts.js';

const state = vi.hoisted(() => ({
  bridge: undefined as ReviewBridge | undefined,
  results: [] as ReviewToolResult[],
  onConnect: undefined as (() => void) | undefined,
  started: undefined as Promise<void> | undefined,
  app: undefined as
    | {
        ontoolresult?: (value: ReviewToolResult) => void;
        callServerTool: ReturnType<typeof vi.fn>;
      }
    | undefined,
}));
vi.mock('@modelcontextprotocol/ext-apps', () => ({
  App: class {
    ontoolresult?: (value: ReviewToolResult) => void;
    callServerTool = vi.fn(async () => ({}));
    constructor() {
      state.app = this;
    }
    async connect() {
      state.onConnect?.();
    }
    getHostContext() {
      return undefined;
    }
    getHostCapabilities() {
      return {};
    }
  },
  applyDocumentTheme: vi.fn(),
  applyHostStyleVariables: vi.fn(),
}));
vi.mock('../../src/chatgpt-review/client.js', () => ({
  mountReviewPanel: (
    _root: unknown,
    bridge: ReviewBridge,
    options: { verifyOnConnect: boolean },
  ) => {
    expect(options.verifyOnConnect).toBe(true);
    state.bridge = bridge;
    bridge.subscribe((value) => state.results.push(value));
    return {
      start: () =>
        (state.started = (async () => {
          await bridge.connect?.();
        })()),
    };
  },
}));

const handle = 'a'.repeat(48);
const panel = (version = 1): ReviewPanel => ({
  schemaVersion: 'rai-review-panel@1',
  ref: { handle, version },
  state: 'ready',
  manuscript: { name: 'hydrated.pdf', format: 'pdf' },
  progress: { assessed: 1, total: 1, unit: 'pages' },
  saved: { state: 'saved' },
  counts: { accepted: 0, rejected: 0, unresolved: 0, pending: 0 },
  findings: [],
  nextCursor: null,
  limitations: [],
  exports: [],
});
const metadata = (version = 1) => ({
  panel: panel(version),
  uiCapability: 'private-capability-' + version,
});
const output = (version = 1) => ({
  status: 'ok',
  view: 'review',
  message: 'Review the saved findings.',
  review: { ref: panel(version).ref },
});
// mcp.ts register() wraps summary(panel) as result.review; the render tool uses review.
const genericOutput = (version = 1) => ({
  status: 'ok',
  result: { review: { ref: panel(version).ref } },
});
class HostWindow extends EventTarget {
  openai?: Record<string, unknown>;
}
async function boot(
  globals?: Record<string, unknown>,
  onConnect?: (host: HostWindow) => void,
) {
  vi.resetModules();
  state.bridge = undefined;
  state.results = [];
  state.app = undefined;
  state.started = undefined;
  const host = new HostWindow();
  state.onConnect = onConnect ? () => onConnect(host) : undefined;
  if (globals) host.openai = globals;
  vi.stubGlobal('window', host);
  vi.stubGlobal('document', { getElementById: () => ({}) });
  await import('../../src/chatgpt-review/entry.js');
  await state.started;
  return host;
}
function globals(host: HostWindow, value: Record<string, unknown>) {
  host.openai = { ...host.openai, ...value };
  host.dispatchEvent(
    new CustomEvent('openai:set_globals', { detail: { globals: value } }),
  );
}
afterEach(() => vi.unstubAllGlobals());

it('hydrates an already populated ChatGPT result without a replayed MCP notification', async () => {
  await boot({ toolOutput: output(), toolResponseMetadata: metadata() });
  expect(state.results).toHaveLength(1);
  expect(state.results[0]?._meta?.panel).toEqual(panel());
  expect(state.app?.callServerTool).not.toHaveBeenCalled();
});
it.each(['mcp_tool_result', 'call_tool_result'])(
  'hydrates the documented private %s envelope',
  async (key) => {
    await boot({
      toolOutput: output(),
      toolResponseMetadata: {
        status: 'success',
        [key]: { structuredContent: output(), _meta: metadata() },
      },
    });
    expect(state.results[0]?._meta?.panel).toEqual(panel());
  },
);
it('accepts an explicit full result while keeping its private metadata separate', async () => {
  await boot({
    toolOutput: output(),
    toolResponseMetadata: { structuredContent: output(), _meta: metadata() },
  });
  expect(state.results[0]?._meta?.panel).toEqual(panel());
});
it('uses the existing legacy tool equivalent only after standard method-not-found', async () => {
  const callTool = vi.fn(async () => ({ _meta: metadata(2) }));
  await boot({
    toolOutput: output(),
    toolResponseMetadata: metadata(),
    callTool,
  });
  state.app?.callServerTool.mockRejectedValueOnce(
    Object.assign(Error('unavailable'), { code: -32601 }),
  );
  await state.bridge?.callAction({ action: 'refresh', handle });
  expect(callTool).toHaveBeenCalledWith('rai_review_panel_read', {
    handle,
    uiCapability: 'private-capability-1',
  });
});
it('never switches to legacy transport after a standard authorization failure', async () => {
  const callTool = vi.fn();
  await boot({
    toolOutput: output(),
    toolResponseMetadata: metadata(),
    callTool,
  });
  state.app?.callServerTool.mockResolvedValueOnce({
    isError: true,
    structuredContent: { code: 'UNAUTHORIZED' },
  });
  await state.bridge?.callAction({ action: 'refresh', handle });
  expect(callTool).not.toHaveBeenCalled();
});
it('receives late globals and waits for matching output/metadata halves', async () => {
  const host = await boot();
  globals(host, { toolOutput: output(2) });
  expect(state.results).toHaveLength(0);
  globals(host, { toolResponseMetadata: metadata(2) });
  expect(state.results).toHaveLength(1);
  expect(state.results[0]?._meta?.panel).toEqual(panel(2));
  globals(host, { toolResponseMetadata: metadata(1) });
  expect(state.results).toHaveLength(1);
});
it('hydrates globals injected during connection without relying on a notification replay', async () => {
  await boot(undefined, (host) => {
    host.openai = { toolOutput: output(), toolResponseMetadata: metadata() };
  });
  expect(state.results).toHaveLength(1);
});
it('does not let a stale coherent compatibility version replace a newer host card', async () => {
  const host = await boot({
    toolOutput: output(2),
    toolResponseMetadata: metadata(2),
  });
  globals(host, { toolOutput: output(1), toolResponseMetadata: metadata(1) });
  expect(state.results).toHaveLength(1);
});
it('does not use compatibility data to hide a standard server failure', async () => {
  const host = await boot();
  state.app?.ontoolresult?.({
    isError: true,
    structuredContent: { code: 'UNAUTHORIZED' },
  });
  globals(host, { toolOutput: output(), toolResponseMetadata: metadata() });
  expect(state.results).toHaveLength(1);
  expect(state.results[0]?.isError).toBe(true);
});
it('keeps an explicit intake empty without guessing a saved/latest review', async () => {
  await boot({
    toolOutput: { status: 'ok', view: 'intake' },
    toolResponseMetadata: {
      hostProbe: { schemaVersion: 'rai-chatgpt-host@1', mode: 'intake' },
    },
  });
  expect(state.results).toHaveLength(0);
  expect(state.app?.callServerTool).not.toHaveBeenCalled();
});
it('keeps standard results authoritative over later compatibility globals', async () => {
  const host = await boot({
    toolOutput: output(),
    toolResponseMetadata: metadata(),
  });
  const next = panel(3);
  next.ref.handle = 'b'.repeat(48);
  state.app?.ontoolresult?.({
    _meta: { panel: next, uiCapability: 'private-standard-capability' },
  });
  const count = state.results.length;
  globals(host, { toolOutput: output(4), toolResponseMetadata: metadata(4) });
  expect(state.results).toHaveLength(count);
  expect(state.results.at(-1)?._meta?.panel).toEqual(next);
});
it('retains standard-only delivery when ChatGPT globals are absent', async () => {
  await boot();
  state.app?.ontoolresult?.({ _meta: metadata() });
  expect(state.results).toEqual([{ _meta: metadata(), content: undefined }]);
});
it.each([
  { toolOutput: { ...output(), _meta: metadata() } },
  {
    toolOutput: output(),
    toolResponseMetadata: { ...metadata(), uiCapability: '' },
  },
  {
    toolOutput: output(),
    toolResponseMetadata: { ...metadata(), uiCapability: false },
  },
  {
    toolOutput: {
      ...output(),
      review: { ref: { handle: 'b'.repeat(48), version: 1 } },
    },
    toolResponseMetadata: metadata(),
  },
  { toolOutput: output(2), toolResponseMetadata: metadata(1) },
  {
    toolOutput: { status: 'ok', view: 'intake' },
    toolResponseMetadata: metadata(),
  },
  {
    toolOutput: output(),
    toolResponseMetadata: {
      mcp_tool_result: { _meta: metadata() },
      call_tool_result: { _meta: metadata(2) },
    },
  },
])(
  'refuses missing authority or mismatched/ambiguous hydrated bindings %#',
  async (value) => {
    await boot(value);
    expect(state.results).toHaveLength(0);
    expect(state.app?.callServerTool).not.toHaveBeenCalled();
  },
);
it('sends an invalid opaque capability only to authoritative server revalidation', async () => {
  await boot({ toolOutput: output(), toolResponseMetadata: metadata() });
  state.app?.callServerTool.mockResolvedValueOnce({
    isError: true,
    structuredContent: { code: 'UI_CAPABILITY_INVALID' },
  });
  const result = await state.bridge?.callAction({ action: 'refresh', handle });
  expect(result?.isError).toBe(true);
  expect(state.app?.callServerTool).toHaveBeenCalledWith({
    name: 'rai_review_panel_read',
    arguments: { handle, uiCapability: 'private-capability-1' },
  });
});

it('hydrates the actual generic result.review.ref summary shape', async () => {
  await boot({ toolOutput: genericOutput(), toolResponseMetadata: metadata() });
  expect(state.results[0]?._meta?.panel).toEqual(panel());
});
for (const format of ['render', 'generic'] as const) {
  it.each(['handle', 'version'] as const)(
    `refuses a conflicting canonical ${format} review.ref.%s`,
    async (field) => {
      const ref = {
        ...panel().ref,
        [field]: field === 'handle' ? 'b'.repeat(48) : 2,
      };
      const toolOutput =
        format === 'render'
          ? { ...output(), review: { ref } }
          : { ...genericOutput(), result: { review: { ref } } };
      await boot({ toolOutput, toolResponseMetadata: metadata() });
      expect(state.results).toHaveLength(0);
    },
  );
  it(`refuses the unsupported flattened public ${format} review binding`, async () => {
    const review = { handle, version: 1 };
    const toolOutput =
      format === 'render'
        ? { ...output(), review }
        : { ...genericOutput(), result: { review } };
    await boot({ toolOutput, toolResponseMetadata: metadata() });
    expect(state.results).toHaveLength(0);
  });
}
it('checks the canonical private envelope summary as well as public toolOutput', async () => {
  await boot({
    toolOutput: output(),
    toolResponseMetadata: {
      mcp_tool_result: {
        structuredContent: genericOutput(2),
        _meta: metadata(),
      },
    },
  });
  expect(state.results).toHaveLength(0);
});
it('refuses conflicting canonical render and generic summaries in one output', async () => {
  await boot({
    toolOutput: { ...output(), ...genericOutput(2) },
    toolResponseMetadata: metadata(),
  });
  expect(state.results).toHaveLength(0);
});
for (const form of ['mcp_tool_result', 'call_tool_result', '_meta'] as const) {
  it.each(['handle', 'version', 'capability', 'panel'] as const)(
    `refuses conflicting flat private metadata and ${form} metadata: %s`,
    async (difference) => {
      const other = metadata();
      if (difference === 'handle') other.panel.ref.handle = 'b'.repeat(48);
      if (difference === 'version') other.panel.ref.version = 2;
      if (difference === 'capability')
        other.uiCapability = 'different-private-capability';
      if (difference === 'panel')
        other.panel.manuscript.name = 'conflicting.pdf';
      await boot({
        toolResponseMetadata: {
          ...metadata(),
          [form]: form === '_meta' ? other : { _meta: other },
        },
      });
      expect(state.results).toHaveLength(0);
    },
  );
  it(`accepts consistent flat private and ${form} metadata without preferring either`, async () => {
    await boot({
      toolOutput: genericOutput(),
      toolResponseMetadata: {
        ...metadata(),
        [form]:
          form === '_meta'
            ? metadata()
            : { structuredContent: output(), _meta: metadata() },
      },
    });
    expect(state.results).toHaveLength(1);
  });
}
it('refuses simultaneous conflicting full and wrapped private metadata', async () => {
  await boot({
    toolResponseMetadata: {
      _meta: metadata(),
      mcp_tool_result: { _meta: metadata(2) },
    },
  });
  expect(state.results).toHaveLength(0);
});
it('does not discard an incomplete flat authority claim beside a valid wrapper', async () => {
  await boot({
    toolResponseMetadata: {
      uiCapability: 'conflicting-private-capability',
      mcp_tool_result: { _meta: metadata() },
    },
  });
  expect(state.results).toHaveLength(0);
});

for (const failure of [
  { status: 'error', code: 'UNAUTHORIZED' },
  { isError: true },
] as const) {
  for (const place of [
    'public',
    'generic',
    'full-summary',
    'wrapped-summary',
    'wrapped-generic',
    'full-envelope',
    'wrapper-status',
  ] as const) {
    it(`vetoes an explicit ${Object.keys(failure)[0]} failure at ${place} despite stale private metadata`, async () => {
      const value =
        place === 'public'
          ? { toolOutput: failure, toolResponseMetadata: metadata() }
          : place === 'generic'
            ? {
                toolOutput: { status: 'ok', result: failure },
                toolResponseMetadata: metadata(),
              }
            : place === 'full-summary'
              ? {
                  toolResponseMetadata: {
                    structuredContent: failure,
                    _meta: metadata(),
                  },
                }
              : place === 'wrapped-summary'
                ? {
                    toolResponseMetadata: {
                      mcp_tool_result: {
                        structuredContent: failure,
                        _meta: metadata(),
                      },
                    },
                  }
                : place === 'wrapped-generic'
                  ? {
                      toolResponseMetadata: {
                        call_tool_result: {
                          structuredContent: { status: 'ok', result: failure },
                          _meta: metadata(),
                        },
                      },
                    }
                  : place === 'full-envelope'
                    ? {
                        toolResponseMetadata: { ...failure, _meta: metadata() },
                      }
                    : {
                        toolResponseMetadata: {
                          ...failure,
                          mcp_tool_result: { _meta: metadata() },
                        },
                      };
      await boot(value);
      expect(state.results).toHaveLength(0);
      expect(state.app?.callServerTool).not.toHaveBeenCalled();
    });
  }
}
it.each(['flat', 'full', 'wrapped'] as const)(
  'preserves successful %s metadata-only hydration when public output is absent',
  async (form) => {
    await boot({
      toolResponseMetadata:
        form === 'flat'
          ? metadata()
          : form === 'full'
            ? { _meta: metadata() }
            : { mcp_tool_result: { _meta: metadata() } },
    });
    expect(state.results).toHaveLength(1);
  },
);
