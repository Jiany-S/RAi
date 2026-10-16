import type { Logger } from 'pino';
import type { createDatabase } from './db/client.js';
import { createPostgresProjectRepository } from './db/repositories/projects.js';
import { createProjectService } from './domain/project-profile/service.js';
import { loggerMetrics } from './observability/operation.js';
import { createPlatform } from './platform.js';
import { createAuthenticator } from './security/auth.js';
import type { Config } from './security/config.js';
import { createEmailImportWorkflow } from './email/service.js';
import { createPostgresEmailRepository } from './db/repositories/emails.js';
import { readFileSync } from 'node:fs';
import { createPostgresDraftRepository } from './db/repositories/drafts.js';
import { createInboxWorkflows } from './workflows/academic-inbox/workflows.js';
import { createBedrockDraftModelFromEnv } from './workflows/academic-inbox/bedrock.js';
import { createRadarWorkflow } from './workflows/research-radar/workflow.js';
import { createOpenAlexProvider } from './connectors/openalex/provider.js';
import { createOfflinePaperProvider } from './connectors/openalex/offline.js';
import type { PaperProvider } from './connectors/papers.js';
import type { DraftModel } from './workflows/academic-inbox/model.js';
import type { Clock } from './domain/approvals/clock.js';

export function composePlatform(
  database: ReturnType<typeof createDatabase>,
  config: Config,
  logger: Logger,
  overrides: {
    papers?: { live?: PaperProvider; offline: PaperProvider };
    model?: DraftModel;
    clock?: Clock;
  } = {},
) {
  const projects = createProjectService(
    createPostgresProjectRepository(database.db),
  );
  const emails = createPostgresEmailRepository(database.db);
  const drafts = createPostgresDraftRepository(database.db, overrides.clock);
  const model =
    overrides.model ??
    (config.BEDROCK_DRAFT_MODEL_ID
      ? createBedrockDraftModelFromEnv({
          BEDROCK_DRAFT_MODEL_ID: config.BEDROCK_DRAFT_MODEL_ID,
          AWS_REGION: config.AWS_REGION,
        })
      : undefined);
  const papers = overrides.papers ?? {
    live: createOpenAlexProvider({
      ...(config.OPENALEX_API_KEY ? { apiKey: config.OPENALEX_API_KEY } : {}),
    }),
    offline: createOfflinePaperProvider(
      JSON.parse(
        readFileSync(
          new URL('../evals/fixtures/openalex-synthetic.json', import.meta.url),
          'utf8',
        ),
      ),
    ),
  };
  return {
    platform: createPlatform(projects, {
      metrics: loggerMetrics(logger),
      timeoutMs: config.OPERATION_TIMEOUT_MS,
      workflows: {
        radar: createRadarWorkflow(papers),
        importEmail: createEmailImportWorkflow(projects, emails),
        ...createInboxWorkflows(projects, emails, drafts, model),
      },
    }),
    authenticator: createAuthenticator(config.RAI_AUTH_TOKENS ?? []),
    drafts,
  };
}
