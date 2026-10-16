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
    // Used only by the local human review command; must not be given to agent processes.
    RAI_REVIEW_TOKEN: z.preprocess(optionalValue, tokenSchema.optional()),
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
      !config.RAI_REVIEW_TOKEN ||
      config.RAI_AUTH_TOKENS?.some((c) => c.token === config.RAI_REVIEW_TOKEN),
    {
      path: ['RAI_REVIEW_TOKEN'],
      message: 'Unknown local credential',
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
