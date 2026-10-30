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
import { createPostgresScoutRepository } from './db/repositories/scout.js';
import { createScoutWorkflow } from './scout/service.js';
import { loadOperatorPricing } from './scout/pricing.js';
import { createOpenAlexResearcherProvider } from './connectors/openalex/researcher-provider.js';
import { createOfflineResearcherProvider } from './connectors/openalex/researcher-offline.js';
import type { ResearcherProvider } from './connectors/researchers.js';
import {
  createBedrockScoutModelFromEnv,
  type ScoutModel,
} from './workflows/collaborator-scout/model.js';
import {
  createReplayModel,
  parseReplayJsonl,
  replayRecordSchema,
} from './workflows/collaborator-scout/replay.js';
import { statSync } from 'node:fs';
import { ApplicationError } from './domain/errors.js';
import type { MemoryService } from './domain/project-memory/service.js';
import { MemoryError } from './domain/project-memory/contracts.js';

export function composePlatform(
  database: ReturnType<typeof createDatabase>,
  config: Config,
  logger: Logger,
  overrides: {
    papers?: { live?: PaperProvider; offline: PaperProvider };
    model?: DraftModel;
    clock?: Clock;
    researchers?: { offline: ResearcherProvider; live: ResearcherProvider };
    scoutModel?: () => ScoutModel;
    scoutModelExecutionMode?: 'offline_replay' | 'live';
    memory?: MemoryService;
  } = {},
) {
  const projects = createProjectService(
    createPostgresProjectRepository(database.db),
  );
  const emails = createPostgresEmailRepository(database.db);
  const drafts = createPostgresDraftRepository(database.db, overrides.clock);
  const scoutRepository = createPostgresScoutRepository(database.db);
  const researchers = overrides.researchers ?? {
    offline: createOfflineResearcherProvider(
      JSON.parse(
        readFileSync(
          new URL(
            '../evals/fixtures/scout-demo-researchers.json',
            import.meta.url,
          ),
          'utf8',
        ),
      ),
    ),
    live: createOpenAlexResearcherProvider(
      config.OPENALEX_API_KEY ? { apiKey: config.OPENALEX_API_KEY } : {},
    ),
  };
  const scoutModel =
    overrides.scoutModel ??
    (config.SCOUT_REPLAY_FILE
      ? () => {
          if (statSync(config.SCOUT_REPLAY_FILE!).size > 65536)
            throw new ApplicationError('INVALID_INPUT');
          const text = readFileSync(config.SCOUT_REPLAY_FILE!, 'utf8');
          const first = replayRecordSchema.parse(
            JSON.parse(
              text.split(/\r?\n/).find((line) => line.trim()) ?? 'null',
            ),
          );
          const expected = {
            caseId: config.SCOUT_REPLAY_CASE,
            strategyVersion: '1',
            modelVersion: first.modelVersion,
            developmentCaseIds: new Set([config.SCOUT_REPLAY_CASE]),
          };
          return createReplayModel({
            ...expected,
            records: parseReplayJsonl(text, expected),
          });
        }
      : config.BEDROCK_SCOUT_MODEL_ID
        ? () =>
            createBedrockScoutModelFromEnv({
              BEDROCK_SCOUT_MODEL_ID: config.BEDROCK_SCOUT_MODEL_ID,
              AWS_REGION: config.AWS_REGION,
            })
        : undefined);
  const scoutWorkflow = createScoutWorkflow({
    repository: scoutRepository,
    researchers,
    ...(scoutModel ? { model: scoutModel } : {}),
    modelExecutionMode:
      overrides.scoutModelExecutionMode ??
      (config.SCOUT_REPLAY_FILE ? 'offline_replay' : 'live'),
    rates: loadOperatorPricing(
      config.SCOUT_PRICING_FILE,
      config.BEDROCK_SCOUT_MODEL_ID,
    ),
    meteredHttp: Boolean(config.OPENALEX_API_KEY),
    offlineAsOf: '2026-10-21',
  });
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
      workflowTimeoutMs: { scout: config.SCOUT_TIMEOUT_MS },
      scoutRepository,
      ...(overrides.memory
        ? {
            projectAuthority: async (
              ...args: Parameters<MemoryService['workflowProject']>
            ) => {
              try {
                return await overrides.memory!.workflowProject(...args);
              } catch (error) {
                if (error instanceof MemoryError)
                  throw new ApplicationError(
                    error.code === 'REVIEW_REQUIRED'
                      ? 'REVIEW_REQUIRED'
                      : error.code === 'VERSION_CONFLICT'
                        ? 'STALE_PROJECT'
                        : error.code === 'SOURCE_UNAVAILABLE'
                          ? 'SOURCE_UNAVAILABLE'
                          : 'STORAGE_UNAVAILABLE',
                  );
                throw error;
              }
            },
          }
        : {}),
      workflows: {
        scout: scoutWorkflow,
        radar: createRadarWorkflow(papers),
        importEmail: createEmailImportWorkflow(projects, emails),
        ...createInboxWorkflows(projects, emails, drafts, model),
      },
    }),
    authenticator: createAuthenticator(config.RAI_AUTH_TOKENS ?? []),
    drafts,
    scoutRepository,
  };
}
