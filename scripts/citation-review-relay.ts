import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Readable, Writable } from 'node:stream';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { createCitationReviewServer } from '../src/mcp/tools/citation-review.js';
import { registerCitedReviewTools } from '../src/mcp/tools/cited-review.js';
import { fingerprint } from '../src/references/audit/scan.js';
import type { ConfirmedTemplate } from '../src/references/audit/format.js';
import { draftInput } from '../src/review-ui/contracts.js';
import { createCorpusEvidencePort } from '../src/review-ui/corpus-evidence.js';
import { ReviewSessions } from '../src/review-ui/service.js';
import { ReviewSourceSessions } from '../src/review-ui/source-review.js';
import { createSnapshotSourceAccess } from '../src/review-ui/source-snapshot.js';

export const RELAY_LIMITS = {
  turns: 10,
  requestsPerTurn: 6,
  mcpCalls: 60,
  maxBatchBytes: 40_000,
  draftBytes: 1_000_000,
  snapshotBytes: 4_000_000,
  responseBytes: 2_000_000,
  lineBytes: 2_200_000,
  deadlineMs: 1_200_000,
} as const;
export type RelayCondition = 'mcp-generic' | 'mcp-rai';
export interface RelayOptions {
  draft: unknown;
  sourceSnapshot: unknown;
  runDir: string;
  condition: RelayCondition;
  signal?: AbortSignal;
  deadlineMs?: number;
  operatorDeadlineAt?: number;
  template?: ConfirmedTemplate;
  /** Host-selected original file bytes; CLI computes these, never the model. */
  inputFileHashes?: { draft: string; sourceSnapshot: string };
}
type Code =
  | 'INVALID_RELAY_OPTIONS'
  | 'INVALID_HOST_INPUT'
  | 'INVALID_RUN_DIR'
  | 'RUN_DIR_EXISTS'
  | 'ARTIFACT_WRITE_FAILED'
  | 'TOOL_CATALOG_MISMATCH'
  | 'INVALID_CAPTURE'
  | 'CAPTURE_LINE_LIMIT'
  | 'RESPONSE_LIMIT'
  | 'INVALID_RESPONSE_JSON'
  | 'INVALID_ACTION'
  | 'REQUEST_BATCH_LIMIT'
  | 'PARAGRAPH_BATCH_BYTE_LIMIT'
  | 'TOOL_DENIED'
  | 'SESSION_SCOPE_DENIED'
  | 'MCP_CALL_LIMIT'
  | 'MCP_CALL_FAILED'
  | 'TURN_LIMIT'
  | 'RELAY_CLOSED'
  | 'RELAY_BUSY'
  | 'CANCELLED'
  | 'DEADLINE'
  | 'RELAY_FAILED';
export class RelayError extends Error {
  constructor(readonly code: Code) {
    super(code);
  }
}
const error = (code: Code): never => {
  throw new RelayError(code);
};
const hash = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const json = (value: unknown): string => {
  try {
    const text = JSON.stringify(value);
    if (text !== undefined) return text;
  } catch {
    /* Static host-input error below. */
  }
  return error('INVALID_HOST_INPUT');
};
const scalar = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    value,
  );
const actionNames = [
  'rai_review_next_batch',
  'rai_review_record_assessment',
  'rai_review_report',
  'rai_review_inspect_evidence',
  'rai_review_record_evidence_assessment',
  'rai_review_preview_citation',
  'rai_review_export',
  'rai_review_cited_context',
  'rai_review_source_text',
  'rai_review_inspect_cited',
  'rai_review_record_cited_assessment',
  'rai_review_cited_report',
] as const;
const actionSchema = {
  oneOf: [
    {
      type: 'object',
      required: ['kind', 'requests'],
      additionalProperties: false,
      properties: {
        kind: { const: 'tool-requests' },
        requests: {
          type: 'array',
          minItems: 1,
          maxItems: RELAY_LIMITS.requestsPerTurn,
          items: {
            type: 'object',
            required: ['name', 'arguments'],
            additionalProperties: false,
            properties: {
              name: { enum: actionNames },
              arguments: { type: 'object' },
            },
          },
        },
      },
    },
    {
      type: 'object',
      required: ['kind'],
      properties: { kind: { const: 'final-review' } },
      additionalProperties: true,
    },
  ],
};
const toolRequests = z.strictObject({
  kind: z.literal('tool-requests'),
  requests: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(128),
        arguments: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(RELAY_LIMITS.requestsPerTurn),
});
const templateSchema = z.strictObject({
  id: z.string().min(1).max(160).refine(scalar),
  citationCommand: z.enum(['cite', 'citep', 'parencite', 'autocite']),
  punctuation: z.enum(['before', 'after']),
  required: z.array(z.enum(['authors', 'year', 'venue'])).max(3),
  bibliography: z.string().min(1).max(240).refine(scalar).optional(),
  requiredBibFields: z
    .record(
      z.string().regex(/^[A-Za-z]{1,32}$/u),
      z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u)).max(32),
    )
    .refine((value) => Object.keys(value).length <= 24)
    .optional(),
});
/** Only one complete outer JSON fence is removed. No response repair or salvage. */
export function parseRelayResponse(response: string): unknown {
  const trimmed = response.trim();
  const fence = /^```(?:json)?\r?\n([\s\S]*)\r?\n```$/u.exec(trimmed);
  try {
    return JSON.parse(fence ? fence[1]! : response) as unknown;
  } catch {
    return error('INVALID_RESPONSE_JSON');
  }
}
function pathValue(value: string) {
  if (!value || value.length > 4096 || /[\u0000-\u001f]/u.test(value))
    return error('INVALID_HOST_INPUT');
  return resolve(value);
}
const samePath = (a: string, b: string) =>
  process.platform === 'win32'
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b);
async function boundedFile(path: string, maxBytes: number) {
  const selected = pathValue(path);
  const before = await lstat(selected).catch(() => error('INVALID_HOST_INPUT'));
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    !samePath(await realpath(selected), selected)
  )
    return error('INVALID_HOST_INPUT');
  const file = await open(selected, 'r').catch(() =>
    error('INVALID_HOST_INPUT'),
  );
  try {
    const initial = await file.stat();
    if (
      !initial.isFile() ||
      initial.size > maxBytes ||
      initial.dev !== before.dev ||
      initial.ino !== before.ino
    )
      return error('INVALID_HOST_INPUT');
    const buffer = Buffer.alloc(maxBytes + 1);
    let size = 0;
    while (size < buffer.length) {
      const part = await file.read(buffer, size, buffer.length - size, size);
      if (!part.bytesRead) break;
      size += part.bytesRead;
    }
    const final = await file.stat(),
      after = await lstat(selected);
    if (
      size > maxBytes ||
      size !== initial.size ||
      size !== final.size ||
      initial.mtimeMs !== final.mtimeMs ||
      initial.ctimeMs !== final.ctimeMs ||
      after.isSymbolicLink() ||
      after.dev !== initial.dev ||
      after.ino !== initial.ino
    )
      return error('INVALID_HOST_INPUT');
    const bytes = buffer.subarray(0, size);
    return {
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      sha256: hash(bytes),
      bytes: size,
    };
  } catch {
    return error('INVALID_HOST_INPUT');
  } finally {
    await file.close();
  }
}
async function codeInventory() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const paths = [
    'scripts/citation-review-relay.ts',
    'package.json',
    'pnpm-lock.yaml',
  ];
  async function walk(relative: string) {
    for (const entry of await readdir(join(root, relative), {
      withFileTypes: true,
    })) {
      if (entry.isSymbolicLink()) return error('INVALID_HOST_INPUT');
      const path = relative + '/' + entry.name;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && entry.name.endsWith('.ts')) paths.push(path);
      if (paths.length > 1000) return error('INVALID_HOST_INPUT');
    }
  }
  await walk('src');
  const entries = [];
  let total = 0;
  for (const path of paths.sort()) {
    const file = await boundedFile(join(root, path), 2_000_000);
    total += file.bytes;
    if (total > 16_000_000) return error('INVALID_HOST_INPUT');
    entries.push({ path, sha256: file.sha256, bytes: file.bytes });
  }
  return { entries, sha256: hash(json(entries)) };
}
function foreignSession(args: Record<string, unknown>, sessionId: string) {
  const pending: unknown[] = [args];
  let elements = 0;
  while (pending.length) {
    if (++elements > 10_000) return true;
    const value = pending.pop();
    if (!value || typeof value !== 'object') continue;
    for (const [key, item] of Object.entries(value)) {
      if (key === 'sessionId' && item !== sessionId) return true;
      pending.push(item);
    }
  }
  return args.sessionId !== sessionId;
}
type Counts = {
  turns: number;
  requested: number;
  denied: number;
  dispatched: number;
  bootstrap: number;
};
type Artifact = { file: string; sha256: string; bytes: number };
const receipt = (artifact: Artifact) => ({
  sha256: artifact.sha256,
  bytes: artifact.bytes,
});
type Frame = Record<string, unknown>;

/** Real MCP, no model client. Host paths never become model tool capabilities. */
export async function createRelay(options: RelayOptions) {
  const deadlineMs = options.deadlineMs ?? RELAY_LIMITS.deadlineMs;
  const startedAt = Date.now();
  const operatorDeadlineAt = options.operatorDeadlineAt;
  if (
    !['mcp-generic', 'mcp-rai'].includes(options.condition) ||
    !Number.isInteger(deadlineMs) ||
    deadlineMs < 1 ||
    deadlineMs > 3_600_000 ||
    (operatorDeadlineAt !== undefined &&
      (!Number.isSafeInteger(operatorDeadlineAt) ||
        operatorDeadlineAt > startedAt + deadlineMs)) ||
    (options.inputFileHashes &&
      Object.values(options.inputFileHashes).some(
        (s) => !/^[a-f0-9]{64}$/u.test(s),
      ))
  )
    return error('INVALID_RELAY_OPTIONS');
  if (operatorDeadlineAt !== undefined && operatorDeadlineAt <= startedAt)
    return error('DEADLINE');
  let template: ConfirmedTemplate | undefined;
  if (options.template !== undefined) {
    const checked = templateSchema.safeParse(options.template);
    if (!checked.success) return error('INVALID_RELAY_OPTIONS');
    const { bibliography, requiredBibFields, ...base } = checked.data;
    template = {
      ...base,
      ...(bibliography === undefined ? {} : { bibliography }),
      ...(requiredBibFields === undefined ? {} : { requiredBibFields }),
    };
  }
  const configuration = {
    previewTemplate: template ?? null,
    hostConfirmedTemplate: template !== undefined,
    venueCertification: false,
    researcherAcceptance: false,
    reviewLimits: {
      maxBatchParagraphs: 20,
      maxBatchBytes: RELAY_LIMITS.maxBatchBytes,
    },
    limits: { ...RELAY_LIMITS, deadlineMs },
  };
  const draft = draftInput.safeParse(options.draft);
  if (
    !draft.success ||
    Buffer.byteLength(json(options.draft)) > RELAY_LIMITS.draftBytes
  )
    return error('INVALID_HOST_INPUT');
  if (
    Buffer.byteLength(json(options.sourceSnapshot)) > RELAY_LIMITS.snapshotBytes
  )
    return error('INVALID_HOST_INPUT');
  const access = createSnapshotSourceAccess(options.sourceSnapshot);
  const runDir = pathValue(options.runDir);
  if (
    !samePath(
      await realpath(dirname(runDir)).catch(() => error('INVALID_RUN_DIR')),
      dirname(runDir),
    )
  )
    return error('INVALID_RUN_DIR');
  await mkdir(runDir, { mode: 0o700 }).catch((cause: NodeJS.ErrnoException) =>
    error(cause.code === 'EEXIST' ? 'RUN_DIR_EXISTS' : 'INVALID_RUN_DIR'),
  );
  const directory = await lstat(runDir);
  const artifacts: Artifact[] = [];
  async function save(file: string, text: string) {
    try {
      const current = await lstat(runDir);
      if (
        !current.isDirectory() ||
        current.isSymbolicLink() ||
        current.dev !== directory.dev ||
        current.ino !== directory.ino ||
        !samePath(await realpath(runDir), runDir)
      )
        return error('ARTIFACT_WRITE_FAILED');
      const handle = await open(join(runDir, file), 'wx', 0o600);
      try {
        await handle.writeFile(text, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      const artifact = {
        file,
        sha256: hash(text),
        bytes: Buffer.byteLength(text),
      };
      artifacts.push(artifact);
      return artifact;
    } catch {
      return error('ARTIFACT_WRITE_FAILED');
    }
  }
  let sequence = 0;
  const record = (type: string, value: unknown) =>
    save(
      'event-' + String(++sequence).padStart(4, '0') + '.json',
      json({ sequence, type, recordedAt: new Date().toISOString(), value }) +
        '\n',
    );
  const sessions = new ReviewSessions({
    evidence: createCorpusEvidencePort(access),
    maxBatchParagraphs: 20,
    maxBatchBytes: RELAY_LIMITS.maxBatchBytes,
    ...(template === undefined ? {} : { template }),
  });
  const server = createCitationReviewServer(sessions);
  registerCitedReviewTools(
    server,
    new ReviewSourceSessions(sessions, {
      resolution: access.resolution,
      sources: () => access.documents,
    }),
  );
  const client = new Client({
    name: 'rai-operator-mediated-relay',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  const control = new AbortController();
  let interruption: 'CANCELLED' | 'DEADLINE' | undefined;
  let busy = false,
    stopped = false,
    finalReceived = false;
  const counts: Counts = {
    turns: 0,
    requested: 0,
    denied: 0,
    dispatched: 0,
    bootstrap: 0,
  };
  let bootstrapPhase = true;
  const send = left.send.bind(left);
  left.send = async (...args: Parameters<typeof left.send>) => {
    const [message] = args;
    if (
      'method' in message &&
      ['tools/list', 'tools/call'].includes(message.method)
    ) {
      requireActive();
      if (counts.dispatched >= RELAY_LIMITS.mcpCalls)
        return error('MCP_CALL_LIMIT');
      counts.dispatched++;
      if (bootstrapPhase) counts.bootstrap++;
    }
    await send(...args);
  };
  const modelArtifacts = { report: false, export: false, citedReport: false };
  let finish!: (summary: Frame) => void;
  const closed = new Promise<Frame>((done) => {
    finish = done;
  });
  let closing: Promise<Frame> | undefined;
  let active: Promise<Frame> | undefined;
  const interrupt = (reason: 'CANCELLED' | 'DEADLINE') => {
    interruption ??= reason;
    control.abort();
  };
  const onAbort = () => interrupt('CANCELLED');
  options.signal?.addEventListener('abort', onAbort, { once: true });
  if (options.signal?.aborted) onAbort();
  const deadlineAt = operatorDeadlineAt ?? Date.now() + deadlineMs;
  const timer = setTimeout(
    () => {
      interrupt('DEADLINE');
      if (!busy) void close(stopCode());
    },
    operatorDeadlineAt === undefined
      ? deadlineMs
      : Math.max(0, deadlineAt - Date.now()),
  );
  timer.unref();
  function stopCode(): Code {
    return interruption ?? 'CANCELLED';
  }
  function requireActive() {
    if (!interruption && Date.now() >= deadlineAt) interrupt('DEADLINE');
    if (interruption || control.signal.aborted) return error(stopCode());
  }
  async function close(reason: string = 'operator-closed'): Promise<Frame> {
    if (closing) return closing;
    // An external interruption already observed before sealing the run wins
    // over final-review or an operator-supplied close reason.
    reason = interruption ?? reason;
    if (interruption) finalReceived = false;
    stopped = true;
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
    control.abort();
    closing = (async () => {
      const summary: Frame = {
        kind: 'relay-closed',
        reason,
        counts: { ...counts },
        finalReceived,
        modelArtifacts: { ...modelArtifacts },
        evaluationOnlyReads: 0,
        artifacts: [...artifacts],
        limitations: [
          'missing-model-report-export-remain-missing',
          'no-model-inference',
          'snapshot-replay-not-fresh-identity-validation',
        ],
      };
      try {
        await save('summary.json', json(summary) + '\n');
      } catch {
        summary.persistenceError = 'ARTIFACT_WRITE_FAILED';
      } finally {
        sessions.close();
        await Promise.allSettled([client.close(), server.close()]);
        finish(summary);
      }
      return summary;
    })();
    return closing;
  }
  control.signal.addEventListener(
    'abort',
    () => {
      if (!busy && !stopped) void close(stopCode());
    },
    { once: true },
  );
  async function call(
    name: string,
    args: Record<string, unknown>,
    origin: 'bootstrap' | 'model',
  ) {
    requireActive();
    await record('mcp-request', {
      origin,
      name,
      arguments: args,
      dispatchOrdinal: counts.dispatched + 1,
    });
    try {
      requireActive();
      const result = await client.callTool(
        { name, arguments: args },
        undefined,
        { signal: control.signal, timeout: 65_000 },
      );
      const stored = await record('mcp-result', { origin, name, result });
      return { name, result, artifact: receipt(stored) };
    } catch (cause) {
      const code: Code =
        cause instanceof RelayError
          ? cause.code
          : control.signal.aborted
            ? stopCode()
            : 'MCP_CALL_FAILED';
      const stored = await record('mcp-result', { origin, name, error: code });
      return { name, error: code, artifact: receipt(stored) };
    }
  }
  let bootstrap: Frame;
  try {
    busy = true;
    await server.connect(right);
    await client.connect(left);
    await record('mcp-request', {
      origin: 'bootstrap',
      method: 'tools/list',
      dispatchOrdinal: counts.dispatched + 1,
    });
    requireActive();
    const catalog = await client.listTools(
      {},
      { signal: control.signal, timeout: 65_000 },
    );
    await record('mcp-result', {
      origin: 'bootstrap',
      method: 'tools/list',
      result: catalog,
    });
    const registered = new Set(catalog.tools.map((tool) => tool.name));
    if (
      registered.size !== 13 ||
      !registered.has('rai_review_open') ||
      actionNames.some((name) => !registered.has(name))
    )
      return error('TOOL_CATALOG_MISMATCH');
    const opened = await call(
      'rai_review_open',
      { draft: draft.data },
      'bootstrap',
    );
    bootstrapPhase = false;
    if (!('result' in opened) || opened.result.isError)
      return error('INVALID_HOST_INPUT');
    const parsedHandle = z
      .object({
        result: z.object({
          sessionId: z.string(),
          revision: z.string(),
          generation: z.string(),
        }),
      })
      .safeParse(opened.result.structuredContent);
    if (!parsedHandle.success) return error('INVALID_HOST_INPUT');
    const handle = {
      sessionId: parsedHandle.data.result.sessionId,
      revision: parsedHandle.data.result.revision,
    };
    const code = await codeInventory();
    const serverInfo = {
      implementation: client.getServerVersion(),
      instructions: client.getInstructions(),
    };
    const bindings = {
      draftSha256: hash(json(draft.data)),
      sourceSnapshotSha256: hash(json(options.sourceSnapshot)),
      sourceBindingSha256: fingerprint(access.documents),
      currentDraftRevision: handle.revision,
      generation: parsedHandle.data.result.generation,
      catalogSha256: hash(json(catalog)),
      actionSchemaSha256: hash(json(actionSchema)),
      codeSha256: code.sha256,
      serverInfoSha256: hash(json(serverInfo)),
      configurationSha256: hash(json(configuration)),
      templateSha256: template === undefined ? null : hash(json(template)),
      ...(options.inputFileHashes
        ? { inputFileHashes: { ...options.inputFileHashes } }
        : {}),
    };
    await save('catalog.json', json(catalog) + '\n');
    await save('action-schema.json', json(actionSchema) + '\n');
    await save('code-inventory.json', json(code) + '\n');
    const runtime = {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      transport: 'SDK InMemoryTransport',
      modelCalls: 0,
    };
    const inventory = {
      sources: access.corpus.metadata(),
      draft: Object.entries(draft.data.sources).map(([file, text]) => ({
        file,
        sha256: hash(text),
        bytes: Buffer.byteLength(text),
      })),
    };
    await save(
      'manifest.json',
      json({
        schemaVersion: 'rai-citation-review-relay@1',
        condition: options.condition,
        limits: { ...RELAY_LIMITS, deadlineMs },
        bindings,
        inventory,
        mode: access.mode,
        runtime,
        serverInfo,
        configuration,
      }) + '\n',
    );
    requireActive();
    bootstrap = {
      kind: 'relay-bootstrap',
      schemaVersion: 'rai-citation-review-relay@1',
      condition: options.condition,
      catalog,
      actionSchema,
      allowedActions: [...actionNames],
      handle,
      generation: bindings.generation,
      bindings,
      inventory,
      runtime,
      serverInfo,
      configuration,
      counts: { ...counts },
      limits: { ...RELAY_LIMITS, deadlineMs },
      captureContract: {
        response: 'literal original first response',
        next: 'tool-requests or final-review',
      },
      countSemantics: {
        requested: 'model request rows, including rejected batches',
        denied: 'model requests blocked before SDK dispatch',
        dispatched:
          'tools/list and tools/call handed to SDK transport; includes bootstrap and schema rejections',
        modelArtifacts:
          'successful explicit tool calls, not complete pagination or completed review',
      },
      limitations: access.limitations,
    };
    await save('bootstrap.json', json(bootstrap) + '\n');
    const submitLine = async (line: string): Promise<Frame> => {
      if (busy) return error('RELAY_BUSY');
      if (stopped) return error('RELAY_CLOSED');
      if (counts.turns >= RELAY_LIMITS.turns) return error('TURN_LIMIT');
      busy = true;
      let frame: Frame;
      let requestedThisTurn = 0;
      const dispatchedBefore = counts.dispatched,
        deniedBefore = counts.denied;
      const reconcileUndispatched = async (code: Code) => {
        const remaining =
          requestedThisTurn -
          (counts.dispatched - dispatchedBefore) -
          (counts.denied - deniedBefore);
        if (remaining > 0) {
          counts.denied += remaining;
          await record('requests-not-dispatched', {
            turn: counts.turns,
            count: remaining,
            code,
          });
        }
      };
      try {
        if (control.signal.aborted) return error(stopCode());
        if (Buffer.byteLength(line) > RELAY_LIMITS.lineBytes || !scalar(line))
          return error('CAPTURE_LINE_LIMIT');
        counts.turns++;
        const turn = counts.turns,
          prefix = 'turn-' + String(turn).padStart(2, '0');
        const capture = await save(prefix + '-capture.txt', line);
        let envelope: unknown;
        try {
          envelope = JSON.parse(line) as unknown;
        } catch {
          return error('INVALID_CAPTURE');
        }
        const checked = z
          .strictObject({
            response: z.string().refine(scalar),
            invalidOuterBlock: z.literal(true).optional(),
          })
          .safeParse(envelope);
        if (!checked.success) return error('INVALID_CAPTURE');
        const response = checked.data.response;
        if (Buffer.byteLength(response) > RELAY_LIMITS.responseBytes)
          return error('RESPONSE_LIMIT');
        const literal = await save(prefix + '-response.txt', response);
        const { invalidOuterBlock } = checked.data;
        await record('response-captured', {
          turn,
          capture,
          literal,
          ...(invalidOuterBlock ? { invalidOuterBlock } : {}),
        });
        // An admitted capture is retained literally even if its write is
        // interrupted. Retention does not authorize accepting a late final.
        if (invalidOuterBlock) return error('INVALID_RESPONSE_JSON');
        const payload = parseRelayResponse(response);
        if (
          payload &&
          typeof payload === 'object' &&
          !Array.isArray(payload) &&
          'kind' in payload &&
          payload.kind === 'final-review'
        ) {
          requireActive();
          await save(prefix + '-final.json', json(payload) + '\n');
          requireActive();
          frame = {
            kind: 'final-retained',
            turn,
            literal: receipt(literal),
            counts: { ...counts },
            modelArtifacts: { ...modelArtifacts },
          };
          await record('relay-frame', frame);
          requireActive();
          // Acceptance and close start synchronously after the last write/fence;
          // cancellation cannot interleave before close seals the summary.
          finalReceived = true;
          await close('final-review');
          return frame;
        }
        const requested =
          payload &&
          typeof payload === 'object' &&
          'requests' in payload &&
          Array.isArray(payload.requests)
            ? payload.requests.length
            : 0;
        counts.requested += requested;
        requestedThisTurn = requested;
        // Count retained request rows even after an interruption, then deny
        // them before validation/dispatch instead of silently losing attempts.
        requireActive();
        const validated = toolRequests.safeParse(payload);
        if (!validated.success) {
          counts.denied += requested;
          return error(
            requested > RELAY_LIMITS.requestsPerTurn
              ? 'REQUEST_BATCH_LIMIT'
              : 'INVALID_ACTION',
          );
        }
        const results = [];
        for (const request of validated.data.requests) {
          let denial: Code | undefined;
          if (!(actionNames as readonly string[]).includes(request.name))
            denial = 'TOOL_DENIED';
          else if (foreignSession(request.arguments, handle.sessionId))
            denial = 'SESSION_SCOPE_DENIED';
          else if (
            request.name === 'rai_review_next_batch' &&
            typeof request.arguments.maxBytes === 'number' &&
            request.arguments.maxBytes > RELAY_LIMITS.maxBatchBytes
          )
            denial = 'PARAGRAPH_BATCH_BYTE_LIMIT';
          else if (counts.dispatched >= RELAY_LIMITS.mcpCalls)
            denial = 'MCP_CALL_LIMIT';
          if (denial) {
            counts.denied++;
            const artifact = await record('request-denied', {
              turn,
              request,
              code: denial,
            });
            results.push({
              name: request.name,
              error: denial,
              artifact: receipt(artifact),
            });
            continue;
          }
          const result = await call(request.name, request.arguments, 'model');
          results.push(result);
          if ('result' in result && !result.result.isError) {
            if (request.name === 'rai_review_report')
              modelArtifacts.report = true;
            if (request.name === 'rai_review_export')
              modelArtifacts.export = true;
            if (request.name === 'rai_review_cited_report')
              modelArtifacts.citedReport = true;
          }
        }
        await reconcileUndispatched(
          control.signal.aborted ? stopCode() : 'MCP_CALL_FAILED',
        );
        frame = {
          kind: 'tool-results',
          turn,
          results,
          counts: { ...counts },
          modelArtifacts: { ...modelArtifacts },
        };
        await record('relay-frame', frame);
      } catch (cause) {
        const code: Code = interruption
          ? stopCode()
          : cause instanceof RelayError
            ? cause.code
            : control.signal.aborted
              ? stopCode()
              : 'RELAY_FAILED';
        await reconcileUndispatched(code);
        frame = { kind: 'relay-error', code, counts: { ...counts } };
        await record('relay-frame', frame);
      } finally {
        busy = false;
      }
      if (control.signal.aborted) await close(stopCode());
      else if (counts.turns >= RELAY_LIMITS.turns) await close('TURN_LIMIT');
      return frame;
    };
    busy = false;
    if (control.signal.aborted) await close(stopCode());
    const acceptLine = (line: string) => {
      if (busy) return Promise.reject(new RelayError('RELAY_BUSY'));
      const operation = submitLine(line);
      active = operation;
      void operation
        .finally(() => {
          if (active === operation) active = undefined;
        })
        .catch(() => undefined);
      return operation;
    };
    return Object.freeze({
      bootstrap: structuredClone(bootstrap),
      closed,
      submit: (capture: { response: string }) => acceptLine(json(capture)),
      submitLine: acceptLine,
      async close(reason?: string) {
        if (active && !stopped) {
          interrupt('CANCELLED');
          await active.catch(() => undefined);
        }
        return close(reason);
      },
    });
  } catch (cause) {
    busy = false;
    const code = interruption
      ? stopCode()
      : cause instanceof RelayError
        ? cause.code
        : control.signal.aborted
          ? stopCode()
          : 'RELAY_FAILED';
    await close(code);
    throw new RelayError(code);
  }
}

export async function runRelay(
  args = process.argv.slice(2),
  input: Readable = process.stdin,
  output: Writable = process.stdout,
  signal?: AbortSignal,
) {
  const values = new Map<string, string>();
  for (const arg of args) {
    const match =
      /^--(draft|source-snapshot|run-dir|condition|citation-command|deadline-ms|operator-deadline-epoch-ms)=(.+)$/u.exec(
        arg,
      );
    if (!match || values.has(match[1]!)) return error('INVALID_RELAY_OPTIONS');
    values.set(match[1]!, match[2]!);
  }
  if (
    !['draft', 'source-snapshot', 'run-dir', 'condition'].every((key) =>
      values.has(key),
    ) ||
    (values.has('citation-command') &&
      values.get('citation-command') !== 'cite')
  )
    return error('INVALID_RELAY_OPTIONS');
  const deadline = values.get('deadline-ms');
  const operatorDeadline = values.get('operator-deadline-epoch-ms');
  if (operatorDeadline !== undefined && !/^\d{13}$/u.test(operatorDeadline))
    return error('INVALID_RELAY_OPTIONS');
  if (
    deadline !== undefined &&
    (!/^[1-9]\d{0,6}$/u.test(deadline) || Number(deadline) > 3_600_000)
  )
    return error('INVALID_RELAY_OPTIONS');
  const deadlineMs =
    deadline === undefined ? RELAY_LIMITS.deadlineMs : Number(deadline);
  const draft = await boundedFile(
    values.get('draft')!,
    RELAY_LIMITS.draftBytes,
  );
  const source = await boundedFile(
    values.get('source-snapshot')!,
    RELAY_LIMITS.snapshotBytes,
  );
  let draftValue: unknown, snapshotValue: unknown;
  try {
    draftValue = JSON.parse(draft.text) as unknown;
    snapshotValue = JSON.parse(source.text) as unknown;
  } catch {
    return error('INVALID_HOST_INPUT');
  }
  const relay = await createRelay({
    draft: draftValue,
    sourceSnapshot: snapshotValue,
    runDir: values.get('run-dir')!,
    condition: values.get('condition')! as RelayCondition,
    deadlineMs,
    ...(operatorDeadline === undefined
      ? {}
      : { operatorDeadlineAt: Number(operatorDeadline) }),
    inputFileHashes: { draft: draft.sha256, sourceSnapshot: source.sha256 },
    ...(signal === undefined ? {} : { signal }),
    ...(values.has('citation-command')
      ? {
          template: {
            id: 'study-latex-cite@1',
            citationCommand: 'cite' as const,
            punctuation: 'before' as const,
            required: ['authors', 'year'] as const,
          },
        }
      : {}),
  });
  const emit = (frame: unknown) =>
    new Promise<void>((done, reject) =>
      output.write(json(frame) + '\n', (cause) =>
        cause ? reject(new RelayError('RELAY_FAILED')) : done(),
      ),
    );
  let buffer: Buffer = Buffer.alloc(0),
    completed = false;
  let endReason = 'input-ended';
  void relay.closed.then(() => {
    completed = true;
    input.destroy();
  });
  try {
    await emit(relay.bootstrap);
    for await (const chunk of input) {
      buffer = Buffer.concat([
        buffer,
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string),
      ]);
      for (;;) {
        const newline = buffer.indexOf(10);
        if (newline < 0) break;
        if (newline > RELAY_LIMITS.lineBytes)
          return error('CAPTURE_LINE_LIMIT');
        const line = new TextDecoder('utf-8', { fatal: true }).decode(
          buffer.subarray(0, newline),
        );
        buffer = buffer.subarray(newline + 1);
        await emit(await relay.submitLine(line));
        if (completed) return;
      }
      if (buffer.length > RELAY_LIMITS.lineBytes)
        return error('CAPTURE_LINE_LIMIT');
    }
    if (!completed && buffer.length)
      await emit(
        await relay.submitLine(
          new TextDecoder('utf-8', { fatal: true }).decode(buffer),
        ),
      );
  } catch (cause) {
    endReason = cause instanceof RelayError ? cause.code : 'RELAY_FAILED';
    if (!completed)
      await emit({
        kind: 'relay-error',
        code: endReason,
      });
  } finally {
    const summary = await relay.close(endReason);
    await emit({
      kind: 'relay-closed',
      reason: summary.reason,
      counts: summary.counts,
      finalReceived: summary.finalReceived,
      modelArtifacts: summary.modelArtifacts,
      ...(summary.persistenceError
        ? { persistenceError: summary.persistenceError }
        : {}),
    });
  }
}
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const hostStop = new AbortController();
  const stop = () => hostStop.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  void runRelay(
    process.argv.slice(2),
    process.stdin,
    process.stdout,
    hostStop.signal,
  )
    .catch((cause) => {
      process.stdout.write(
        json({
          kind: 'relay-error',
          code: cause instanceof RelayError ? cause.code : 'RELAY_FAILED',
        }) + '\n',
      );
      process.exitCode = 1;
    })
    .finally(() => {
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
    });
}
