import { z } from 'zod';
import { ConfigurationError } from '../security/config.js';

const json = <T>(schema: z.ZodType<T>) =>
  z
    .string()
    .transform((value, context): unknown => {
      try {
        return JSON.parse(value);
      } catch {
        context.addIssue({ code: 'custom', message: 'Invalid configuration' });
        return z.NEVER;
      }
    })
    .pipe(schema);
const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.enum(['127.0.0.1', '0.0.0.0', '::1']).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .url()
      .refine((value) =>
        ['postgres:', 'postgresql:'].includes(new URL(value).protocol),
      ),
    DB_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(5000),
    RAI_TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(1).default(0),
    RAI_PUBLIC_ORIGIN: z.url(),
    RAI_APP_DOMAIN_CHALLENGE: z
      .string()
      .regex(/^[\x21-\x7e]{1,512}$/u)
      .optional(),
    RAI_PUBLICATION_POLICY_APPROVED: z.enum(['true', 'false']).default('false'),
    RAI_PUBLICATION_BACKUP_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(365)
      .optional(),
    RAI_PUBLICATION_LOG_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(365)
      .optional(),
    RAI_OIDC_ISSUER: z.url(),
    RAI_OIDC_CLIENT_ID: z.string().min(1).max(512),
    RAI_OIDC_CLIENT_SECRET: z.string().min(16).max(4096),
    RAI_MCP_CLIENT_IDS: json(
      z.array(z.string().min(1).max(512)).min(1).max(20),
    ),
    RAI_ACTIVE_KEY_ID: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    RAI_ENCRYPTION_KEYS: json(
      z.record(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), z.string()),
    ).refine(
      (keys) =>
        Object.keys(keys).length > 0 &&
        Object.keys(keys).length <= 4 &&
        Object.values(keys).every((key) => {
          const bytes = Buffer.from(key, 'base64');
          return bytes.length === 32 && bytes.toString('base64') === key;
        }),
    ),
    // Exact hosts stay separate from the explicitly enabled native regional family.
    RAI_PROJECT_FILE_HOSTS: json(
      z
        .array(
          z
            .string()
            .regex(
              /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
            ),
        )
        .max(10),
    ).default([]),
    RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS: z
      .enum(['true', 'false'])
      .default('false'),
    RAI_REVIEW_PUBLIC_WEB_HOSTS: json(
      z
        .array(
          z
            .string()
            .regex(
              /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u,
            ),
        )
        .max(20),
    ).optional(),
    RAI_REVIEW_PUBLIC_METADATA: z.enum(['true', 'false']).default('false'),
    RAI_CHATGPT_UI: z.enum(['true', 'false']).default('false'),
    RAI_REVIEW_SUPPLIED_SOURCES: z.enum(['true', 'false']).default('false'),
    RAI_REVIEW_PUBLIC_REQUESTS: z.coerce
      .number()
      .int()
      .min(1)
      .max(250)
      .default(100),
    RAI_CITATION_COMMAND: z
      .enum(['cite', 'citep', 'parencite', 'autocite'])
      .optional(),
    /** Opt-in developer usage metrics: local JSONL path. Unset means no recording. */
    RAI_USAGE_METRICS_FILE: z
      .string()
      .min(1)
      .max(1024)
      .regex(/^[^\0]+$/u)
      .optional(),
    SHUTDOWN_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(60000)
      .default(10000),
  })
  .superRefine((config, context) => {
    const invalid = (field: string) =>
      context.addIssue({
        code: 'custom',
        path: [field],
        message: 'Invalid configuration',
      });
    const origin = new URL(config.RAI_PUBLIC_ORIGIN),
      issuer = new URL(config.RAI_OIDC_ISSUER);
    const local =
      config.NODE_ENV !== 'production' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) &&
      origin.protocol === 'http:';
    if (
      (!local && origin.protocol !== 'https:') ||
      config.RAI_PUBLIC_ORIGIN !== origin.origin ||
      origin.username ||
      origin.password
    )
      invalid('RAI_PUBLIC_ORIGIN');
    if (
      issuer.protocol !== 'https:' ||
      config.RAI_OIDC_ISSUER !== issuer.origin + '/' ||
      issuer.username ||
      issuer.password
    )
      invalid('RAI_OIDC_ISSUER');
    if (
      new Set(config.RAI_MCP_CLIENT_IDS).size !==
        config.RAI_MCP_CLIENT_IDS.length ||
      config.RAI_MCP_CLIENT_IDS.includes(config.RAI_OIDC_CLIENT_ID)
    )
      invalid('RAI_MCP_CLIENT_IDS');
    if (!config.RAI_ENCRYPTION_KEYS[config.RAI_ACTIVE_KEY_ID])
      invalid('RAI_ENCRYPTION_KEYS');
  });
export type CitationProjectConfig = z.infer<typeof schema>;

/** Separate hosted command; existing Auth0 deployment variables remain usable without exposing values. */
export function loadCitationProjectConfig(
  env: NodeJS.ProcessEnv,
): CitationProjectConfig {
  if (env.RAI_AUTH_TOKENS || env.RAI_MCP_TOKEN || env.RAI_REVIEW_TOKEN)
    throw new ConfigurationError([
      'RAI_AUTH_TOKENS/RAI_MCP_TOKEN/RAI_REVIEW_TOKEN',
    ]);
  const result = schema.safeParse({
    ...env,
    RAI_PUBLIC_ORIGIN: env.RAI_PUBLIC_ORIGIN ?? env.APP_BASE_URL,
    RAI_OIDC_ISSUER:
      env.RAI_OIDC_ISSUER ??
      (env.AUTH0_DOMAIN ? 'https://' + env.AUTH0_DOMAIN + '/' : undefined),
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
  if (!result.success)
    throw new ConfigurationError([
      ...new Set(
        result.error.issues.map((issue) =>
          String(issue.path[0] ?? 'configuration'),
        ),
      ),
    ]);
  return result.data;
}
