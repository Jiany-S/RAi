import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import { redactCredential } from './run/auth.js';

const keys = [
  'AWS_BEARER_TOKEN_BEDROCK',
  'RC_E1_BEDROCK_REGION',
  'RC_E1_BEDROCK_MODEL_ID',
  'RC_E1_PRICE_INPUT_PER_MTOK',
  'RC_E1_PRICE_OUTPUT_PER_MTOK',
] as const;
const limitUsd = 2;
const usageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});
const toolName = 'submit_entry_text';
export interface EntryTextFields {
  abstract: boolean;
  keywords: boolean;
}

const plain = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^{}"\\%\r\n]+$/u);
const entryTextSchema = ({ abstract, keywords }: EntryTextFields) =>
  z.strictObject({
    title: plain.max(300),
    ...(abstract ? { abstract: plain.max(1600) } : {}),
    ...(keywords ? { keywords: plain.max(320) } : {}),
  });
export interface E1Text {
  title: string;
  abstract?: string;
  keywords?: string;
}

function entryToolConfig(fields: EntryTextFields) {
  const document = z.toJSONSchema(entryTextSchema(fields), { io: 'input' });
  delete document.$schema;
  return {
    tools: [
      {
        toolSpec: {
          name: toolName,
          description: 'Submit the entry text.',
          inputSchema: { json: z.json().parse(document) },
        },
      },
    ],
    toolChoice: { tool: { name: toolName } },
  };
}

const attemptSchema = z.object({
  entry: z.string(),
  contextHash: z.hash('sha256'),
  system: z.string(),
  prompt: z.string(),
  response: z.string().nullable(),
  usage: usageSchema,
  estimatedUsage: z.boolean(),
  costUsd: z.number().nonnegative(),
  status: z.number().int().nullable(),
  code: z.string().nullable(),
  filter: z.string().nullable(),
  toolConfig: z.json().optional(),
  superseded: z.enum(['forced-tool-use', 'output-token-limit']).optional(),
  existence: z
    .union([
      z.enum(['accepted', 'rejected']),
      z.array(
        z.object({
          index: z.enum(['crossref', 'openalex', 'arxiv']),
          status: z.enum(['found', 'not-found', 'unreachable']),
          similarity: z.number().min(0).max(1).nullable(),
        }),
      ),
    ])
    .nullable(),
});
const ledgerSchema = z.object({
  schema: z.literal('reference-check-e1-generated@1'),
  split: z.literal('development'),
  attempts: z.array(attemptSchema),
});

type Usage = z.infer<typeof usageSchema>;
export type ModelAttempt = z.infer<typeof attemptSchema>;
export interface BedrockConfiguration {
  token: string;
  region: string;
  model: string;
  inputPrice: number;
  outputPrice: number;
}

/** Check that launch-time configuration came from the root environment file. */
export async function bedrockConfiguration(): Promise<BedrockConfiguration> {
  let contents: string;
  try {
    contents = await readFile('.env', 'utf8');
  } catch {
    throw new Error('MODEL_KEY_UNAVAILABLE');
  }
  const env = parseEnv(contents);
  const [token, region, model, input, output] = keys.map((key) =>
    env[key] === process.env[key] ? env[key] : undefined,
  );
  if (
    !process.execArgv.includes('--env-file-if-exists=.env') ||
    !token ||
    !/^[\x21-\x7e]+$/.test(token)
  )
    throw new Error('MODEL_KEY_UNAVAILABLE');
  const inputPrice = Number(input);
  const outputPrice = Number(output);
  if (
    !region ||
    !/^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(region) ||
    !model ||
    !/^[a-zA-Z0-9._:/-]+$/.test(model) ||
    !Number.isFinite(inputPrice) ||
    inputPrice <= 0 ||
    !Number.isFinite(outputPrice) ||
    outputPrice <= 0
  )
    throw new Error('INVALID_MODEL_CONFIGURATION');
  return { token, region, model, inputPrice, outputPrice };
}

export class GenerationLedger {
  private constructor(
    private readonly file: string,
    readonly attempts: ModelAttempt[],
  ) {}

  static async open(file: string) {
    try {
      const contents = await readFile(file, 'utf8');
      return new GenerationLedger(
        file,
        ledgerSchema.parse(JSON.parse(contents)).attempts,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return new GenerationLedger(file, []);
    }
  }

  totals() {
    return this.attempts.reduce(
      (total, row) => ({
        inputTokens: total.inputTokens + row.usage.inputTokens,
        outputTokens: total.outputTokens + row.usage.outputTokens,
        costUsd: total.costUsd + row.costUsd,
      }),
      { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    );
  }

  async save() {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = this.file + '.tmp';
    const body = ledgerSchema.parse({
      schema: 'reference-check-e1-generated@1',
      split: 'development',
      attempts: this.attempts,
    });
    await writeFile(temp, JSON.stringify(body, null, 2) + '\n');
    await rename(temp, this.file);
  }
}

const responseSchema = z.object({
  stopReason: z.string().optional(),
  output: z.object({
    message: z.object({
      content: z.array(z.looseObject({})),
    }),
  }),
});
const decodeJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export function stoppedAtTokenLimit(raw: string | null) {
  const response = z
    .object({ stopReason: z.string() })
    .safeParse(raw === null ? null : decodeJson(raw));
  return response.success && response.data.stopReason === 'max_tokens';
}

export function readEntryText(
  raw: string | null,
  fields: EntryTextFields,
): E1Text | undefined {
  const output = responseSchema.safeParse(
    raw === null ? null : decodeJson(raw),
  );
  if (!output.success || output.data.stopReason === 'max_tokens') return;
  const blocks = output.data.output.message.content.filter(
    (block) => 'toolUse' in block,
  );
  if (blocks.length !== 1) return;
  const use = z
    .object({ name: z.literal(toolName), input: z.unknown() })
    .safeParse(blocks[0]!.toolUse);
  if (!use.success) return;
  const parsed = entryTextSchema(fields).safeParse(use.data.input);
  if (parsed.success) {
    const { title, abstract, keywords } = parsed.data;
    return {
      title,
      ...(typeof abstract === 'string' ? { abstract } : {}),
      ...(typeof keywords === 'string' ? { keywords } : {}),
    };
  }
}

const codeSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/);

function errorCode(response: Response, data: unknown) {
  const header = response.headers.get('x-amzn-errortype');
  const body = z.object({ __type: z.string() }).safeParse(data);
  const candidate = (header ?? (body.success ? body.data.__type : ''))
    .split('#')
    .at(-1)
    ?.split(':')[0];
  const result = codeSchema.safeParse(candidate);
  return result.success ? result.data : 'MODEL_HTTP_' + response.status;
}

/** Budget each HTTP attempt before dispatch so an interruption keeps its reservation. */
export async function converse(
  config: BedrockConfiguration,
  ledger: GenerationLedger,
  entry: string,
  system: string,
  prompt: string,
  maxTokens: number,
  fields: EntryTextFields,
  fetcher: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = delay,
) {
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 1000)
    throw new Error('INVALID_MODEL_CONFIGURATION');
  const redact = (text: string) =>
    [config.token, config.model, config.region].reduce(
      (result, secret) => redactCredential(result, secret),
      text,
    );
  const safeSystem = redact(system);
  const safePrompt = redact(prompt);
  const toolConfig = entryToolConfig(fields);
  const body = JSON.stringify({
    system: [{ text: safeSystem }],
    messages: [{ role: 'user', content: [{ text: safePrompt }] }],
    inferenceConfig: { maxTokens },
    toolConfig,
  });
  const reserve = { inputTokens: body.length, outputTokens: maxTokens };
  const cost = ({ inputTokens, outputTokens }: Usage) =>
    (inputTokens * config.inputPrice + outputTokens * config.outputPrice) /
    1_000_000;
  const endpoint =
    'https://bedrock-runtime.' +
    config.region +
    '.amazonaws.com/model/' +
    encodeURIComponent(config.model) +
    '/converse';
  for (const [index, ms] of [30_000, 120_000, 0].entries()) {
    if (ledger.totals().costUsd + cost(reserve) > limitUsd)
      throw new Error('MODEL_BUDGET_EXHAUSTED');
    const attempt: ModelAttempt = {
      entry,
      contextHash: createHash('sha256').update(safePrompt).digest('hex'),
      system: safeSystem,
      prompt: safePrompt,
      response: null,
      usage: reserve,
      estimatedUsage: true,
      costUsd: cost(reserve),
      status: null,
      code: null,
      filter: null,
      toolConfig,
      existence: null,
    };
    ledger.attempts.push(attempt);
    await ledger.save();
    let response: Response;
    let raw: string;
    try {
      response = await fetcher(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + config.token,
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(120_000),
      });
      raw = redact(await response.text());
    } catch {
      attempt.code = 'MODEL_NETWORK_UNAVAILABLE';
      await ledger.save();
      throw new Error(attempt.code);
    }
    const data = decodeJson(raw);
    const parsed = z.object({ usage: usageSchema }).safeParse(data);
    attempt.response = raw;
    attempt.status = response.status;
    if (parsed.success) {
      attempt.usage = parsed.data.usage;
      attempt.estimatedUsage = false;
      attempt.costUsd = cost(attempt.usage);
    }
    attempt.code = response.ok ? null : redact(errorCode(response, data));
    await ledger.save();
    if (response.status === 401 || response.status === 403)
      throw new Error(
        'MODEL_KEY_UNAVAILABLE' +
          (attempt.code ? ' (' + attempt.code + ')' : ''),
      );
    if (response.ok) {
      return attempt;
    }
    if (index === 2 || (response.status !== 429 && response.status < 500))
      throw new Error(attempt.code ?? 'MODEL_REQUEST_FAILED');
    await wait(ms);
  }
  throw new Error('MODEL_REQUEST_FAILED');
}

export async function probeBedrock(
  config: BedrockConfiguration,
  ledger: GenerationLedger,
) {
  if (
    !ledger.attempts.some(
      ({ entry, filter }) => entry === 'probe' && filter === 'accepted',
    )
  ) {
    const fields = { abstract: false, keywords: false };
    const attempt = await converse(
      config,
      ledger,
      'probe',
      'Submit the requested title.',
      'Use Ready as the title.',
      80,
      fields,
    );
    attempt.filter =
      readEntryText(attempt.response, fields)?.title === 'Ready'
        ? 'accepted'
        : 'invalid-tool-use';
    await ledger.save();
    if (attempt.filter !== 'accepted')
      throw new Error('MODEL_PROBE_INVALID_RESPONSE');
  }
}
