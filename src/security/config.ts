import { z } from 'zod';
import { credentialsSchema, tokenSchema } from './auth.js';

const optionalValue = (value: unknown) => (value === '' ? undefined : value);
const credentialConfig = z
  .string()
  .transform((value, ctx): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid credential configuration',
      });
      return z.NEVER;
    }
  })
  .pipe(credentialsSchema);

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string()
      .url()
      .refine((value) => {
        if (!URL.canParse(value)) return false;
        const protocol = new URL(value).protocol;
        return protocol === 'postgres:' || protocol === 'postgresql:';
      }),
    DB_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(2000),
    RAI_AUTH_TOKENS: z.preprocess(optionalValue, credentialConfig.optional()),
    RAI_MCP_TOKEN: z.preprocess(optionalValue, tokenSchema.optional()),
    // RAI_REVIEW_TOKEN is the secret, read only by the local review command from the separate
    // ignored .env.review file; REST and MCP servers refuse to start when it is present. The SHA-256
    // and the subject are not secret and live in .env so the command can verify the token.
    RAI_REVIEW_TOKEN: z.preprocess(optionalValue, tokenSchema.optional()),
    RAI_REVIEW_TOKEN_SHA256: z.preprocess(
      optionalValue,
      z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    ),
    RAI_REVIEW_SUBJECT: z.preprocess(optionalValue, z.uuid().optional()),
    OPENALEX_API_KEY: z.preprocess(
      optionalValue,
      z
        .string()
        .trim()
        .min(1)
        .max(512)
        .regex(/^[A-Za-z0-9._-]+$/)
        .optional(),
    ),
    AWS_REGION: z.preprocess(
      optionalValue,
      z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[a-z0-9-]+$/)
        .optional(),
    ),
    BEDROCK_DRAFT_MODEL_ID: z.preprocess(
      optionalValue,
      z.string().trim().min(1).max(128).regex(/^\S+$/).optional(),
    ),
    BEDROCK_SCOUT_MODEL_ID: z.preprocess(
      optionalValue,
      z.string().trim().min(1).max(128).regex(/^\S+$/).optional(),
    ),
    SCOUT_PRICING_FILE: z.preprocess(
      optionalValue,
      z.string().min(1).max(1024).optional(),
    ),
    SCOUT_REPLAY_FILE: z.preprocess(
      optionalValue,
      z.string().min(1).max(1024).optional(),
    ),
    SCOUT_REPLAY_CASE: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,64}$/)
      .default('scout-demo'),
    SCOUT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(120000)
      .default(60000),
    OPERATION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(30_000)
      .default(10_000),
    SHUTDOWN_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(60_000)
      .default(10_000),
  })
  .refine(
    (config) =>
      !config.RAI_MCP_TOKEN ||
      config.RAI_AUTH_TOKENS?.some((c) => c.token === config.RAI_MCP_TOKEN),
    {
      path: ['RAI_MCP_TOKEN'],
      message: 'Unknown local credential',
    },
  )
  .refine(
    (config) =>
      !config.RAI_REVIEW_SUBJECT ||
      config.RAI_AUTH_TOKENS?.some(
        (c) => c.subject === config.RAI_REVIEW_SUBJECT,
      ),
    {
      path: ['RAI_REVIEW_SUBJECT'],
      message: 'Unknown local subject',
    },
  );

export type Config = z.infer<typeof schema>;

export class ConfigurationError extends Error {
  readonly code = 'INVALID_CONFIGURATION';
  constructor(readonly fields: readonly string[]) {
    super(`Invalid configuration fields: ${fields.join(', ')}`);
    this.name = 'ConfigurationError';
  }
}

/** Deliberately reports field names only; Zod issues can otherwise expose inputs. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new ConfigurationError([
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ]);
  }
  return result.data;
}
