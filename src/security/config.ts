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
    RAI_AUTH_MODE: z.enum(['local', 'oidc']).default('local'),
    RAI_WORKSPACE_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    RAI_SOURCE_ACCESS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    RAI_WORKER_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    RAI_GOOGLE_CLIENT_ID: z.string().min(1).max(512).optional(),
    RAI_GOOGLE_CLIENT_SECRET: z.string().min(16).max(8192).optional(),
    RAI_MCP_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    RAI_MCP_CLIENT_IDS: z.string().max(4096).optional(),
    RAI_TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
    RAI_DEPLOYMENT: z.enum(['local', 'staging', 'production']).optional(),
    RAI_PUBLIC_ORIGIN: z.url().optional(),
    RAI_OIDC_ISSUER: z.url().optional(),
    RAI_OIDC_CLIENT_ID: z.string().min(1).max(512).optional(),
    RAI_OIDC_CLIENT_SECRET: z
      .string()
      .min(16)
      .max(4096)
      .refine(
        (value) =>
          !value.includes('MASKED') &&
          !value.startsWith('REPLACE_') &&
          !/^\*+$/.test(value),
      )
      .optional(),
    RAI_ACTIVE_KEY_ID: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
    RAI_ENCRYPTION_KEYS: z.string().max(4096).optional(),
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
  .superRefine((config, ctx) => {
    const invalid = (field: string) =>
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: 'Invalid hosted authentication configuration',
      });
    if (
      (config.RAI_WORKSPACE_ENABLED ||
        config.RAI_SOURCE_ACCESS_ENABLED ||
        config.RAI_WORKER_ENABLED) &&
      config.RAI_AUTH_MODE !== 'oidc'
    )
      invalid('RAI_AUTH_MODE');
    if (config.RAI_WORKER_ENABLED && !config.RAI_SOURCE_ACCESS_ENABLED)
      invalid('RAI_WORKER_ENABLED');
    if (
      Boolean(config.RAI_GOOGLE_CLIENT_ID) !==
      Boolean(config.RAI_GOOGLE_CLIENT_SECRET)
    )
      invalid('RAI_GOOGLE_CLIENT_ID');
    if (
      config.RAI_GOOGLE_CLIENT_ID &&
      (!config.RAI_SOURCE_ACCESS_ENABLED ||
        !config.RAI_PUBLIC_ORIGIN?.startsWith('https://'))
    )
      invalid('RAI_GOOGLE_CLIENT_ID');
    if (config.RAI_MCP_ENABLED) {
      if (
        config.RAI_AUTH_MODE !== 'oidc' ||
        !config.RAI_PUBLIC_ORIGIN?.startsWith('https://')
      )
        invalid('RAI_MCP_ENABLED');
      try {
        const ids = z
          .array(z.string().min(1).max(512))
          .min(1)
          .max(20)
          .parse(JSON.parse(config.RAI_MCP_CLIENT_IDS ?? ''));
        if (
          new Set(ids).size !== ids.length ||
          ids.includes(config.RAI_OIDC_CLIENT_ID ?? '')
        )
          invalid('RAI_MCP_CLIENT_IDS');
      } catch {
        invalid('RAI_MCP_CLIENT_IDS');
      }
    }
    if (config.RAI_AUTH_MODE === 'local') {
      if (config.RAI_DEPLOYMENT && config.RAI_DEPLOYMENT !== 'local')
        invalid('RAI_AUTH_MODE');
      if (
        config.RAI_DEPLOYMENT !== 'local' &&
        (config.NODE_ENV === 'production' ||
          !['127.0.0.1', 'localhost', '::1'].includes(config.HOST))
      )
        invalid('RAI_DEPLOYMENT');
    } else {
      for (const field of [
        'RAI_PUBLIC_ORIGIN',
        'RAI_OIDC_ISSUER',
        'RAI_OIDC_CLIENT_ID',
        'RAI_OIDC_CLIENT_SECRET',
        'RAI_ACTIVE_KEY_ID',
        'RAI_ENCRYPTION_KEYS',
      ] as const)
        if (!config[field]) invalid(field);
      for (const field of ['RAI_PUBLIC_ORIGIN', 'RAI_OIDC_ISSUER'] as const) {
        const value = config[field];
        if (value) {
          const url = new URL(value);
          const localBrowser =
            field === 'RAI_PUBLIC_ORIGIN' &&
            config.RAI_DEPLOYMENT === 'local' &&
            config.NODE_ENV !== 'production' &&
            ['127.0.0.1', 'localhost', '::1'].includes(config.HOST) &&
            url.origin === 'http://localhost:3000';
          if (
            (url.protocol !== 'https:' && !localBrowser) ||
            url.username ||
            url.password ||
            url.search ||
            url.hash ||
            (field === 'RAI_PUBLIC_ORIGIN' && value !== url.origin)
          )
            invalid(field);
          if (field === 'RAI_OIDC_ISSUER' && value !== url.origin + '/')
            invalid(field);
        }
      }
      if (
        config.RAI_AUTH_TOKENS ||
        config.RAI_MCP_TOKEN ||
        config.RAI_REVIEW_SUBJECT ||
        config.RAI_REVIEW_TOKEN_SHA256
      )
        invalid('RAI_AUTH_TOKENS');
      try {
        const keys = z
          .record(z.string(), z.string())
          .parse(JSON.parse(config.RAI_ENCRYPTION_KEYS ?? ''));
        if (
          !config.RAI_ACTIVE_KEY_ID ||
          !keys[config.RAI_ACTIVE_KEY_ID] ||
          Object.keys(keys).length > 4 ||
          Object.entries(keys).some(
            ([id, value]) =>
              !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
              Buffer.from(value, 'base64').length !== 32 ||
              Buffer.from(value, 'base64').toString('base64') !== value,
          )
        )
          invalid('RAI_ENCRYPTION_KEYS');
      } catch {
        invalid('RAI_ENCRYPTION_KEYS');
      }
    }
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
  // Quickstart aliases are consumed only by the application, never returned to clients/logs.
  const result = schema.safeParse({
    ...env,
    RAI_PUBLIC_ORIGIN: env.RAI_PUBLIC_ORIGIN ?? env.APP_BASE_URL,
    RAI_OIDC_ISSUER:
      env.RAI_OIDC_ISSUER ??
      (env.AUTH0_DOMAIN ? `https://${env.AUTH0_DOMAIN}/` : undefined),
    RAI_OIDC_CLIENT_ID: env.RAI_OIDC_CLIENT_ID ?? env.AUTH0_CLIENT_ID,
    RAI_OIDC_CLIENT_SECRET:
      env.RAI_OIDC_CLIENT_SECRET ?? env.AUTH0_CLIENT_SECRET,
    RAI_ACTIVE_KEY_ID:
      env.RAI_ACTIVE_KEY_ID ?? (env.AUTH0_SECRET ? 'v1' : undefined),
    RAI_ENCRYPTION_KEYS:
      env.RAI_ENCRYPTION_KEYS ??
      (env.AUTH0_SECRET && /^[a-f0-9]{64}$/i.test(env.AUTH0_SECRET)
        ? JSON.stringify({
            v1: Buffer.from(env.AUTH0_SECRET, 'hex').toString('base64'),
          })
        : undefined),
  });
  if (!result.success) {
    throw new ConfigurationError([
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ]);
  }
  return result.data;
}
