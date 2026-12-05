import { loadCitationProjectConfig } from './config.js';
import { createCitationProjectReadiness } from './readiness.js';
import { ConfigurationError } from '../security/config.js';
import { assertNoReviewCredential } from '../security/review-credential.js';
import { createChatReviewService } from '../chatgpt-review/service.js';
import { createPostgresChatReviewStore } from '../chatgpt-review/store.js';
import { createPublicChatEvidence } from '../chatgpt-review/evidence.js';
import { createUiCapabilities } from '../chatgpt-review/capabilities.js';
import { createReviewDownloads } from '../chatgpt-review/downloads.js';
import { createGitHubIntake } from '../chatgpt-review/github-intake.js';
import { createGitHubFilesFetcher } from '../chatgpt-review/github-files.js';
import {
  createJsonlUsageSink,
  createUsageMetrics,
  deriveUsagePseudonymKey,
} from '../observability/usage-metrics.js';

async function main() {
  assertNoReviewCredential(process.env);
  const config = loadCitationProjectConfig(process.env);
  const [
    { createDatabase },
    { createLogger },
    { createCitationProjectApp },
    { createIdentityService },
    { createIdentityStore },
    { createSecretBox },
    { createOidcProvider },
    { createMcpAuthorization },
    { createMcpAuthorizationStore },
    { createPostgresCitationProjectRepository },
    { createCitationProjectService },
    { createCitationImportProcessor },
    { createSelectedFileFetcher },
    { createOwnedReviewBridge },
    { createPublicIndexEvidence },
    { createPostgresReviewJournal },
  ] = await Promise.all([
    import('../db/client.js'),
    import('../observability/logger.js'),
    import('./app.js'),
    import('../identity/service.js'),
    import('../db/repositories/identity.js'),
    import('../security/secret-box.js'),
    import('../identity/oidc.js'),
    import('../mcp/oauth.js'),
    import('../db/repositories/mcp-authorizations.js'),
    import('./postgres.js'),
    import('./service.js'),
    import('./processor.js'),
    import('./file-fetch.js'),
    import('./review-composition.js'),
    import('../review-ui/live-evidence.js'),
    import('./review-journal-postgres.js'),
  ]);
  const logger = createLogger(config.LOG_LEVEL);
  const database = createDatabase(
    config.DATABASE_URL,
    config.DB_TIMEOUT_MS,
    logger,
  );
  let closeApp: (() => Promise<void>) | undefined;
  let closeProcessor: (() => Promise<void>) | undefined;
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => {
      logger.fatal({ event: 'shutdown', errorCode: 'SHUTDOWN_TIMEOUT' });
      process.exit(1);
    }, config.SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    try {
      await closeProcessor?.();
      await closeApp?.();
      await database.close();
    } catch {
      logger.error({ event: 'shutdown', errorCode: 'SHUTDOWN_FAILED' });
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
    }
  }
  try {
    const identity = createIdentityService({
      store: createIdentityStore(database.db),
      box: createSecretBox(
        config.RAI_ACTIVE_KEY_ID,
        config.RAI_ENCRYPTION_KEYS,
      ),
      origin: config.RAI_PUBLIC_ORIGIN,
      provider: createOidcProvider({
        issuer: config.RAI_OIDC_ISSUER,
        clientId: config.RAI_OIDC_CLIENT_ID,
        clientSecret: config.RAI_OIDC_CLIENT_SECRET,
        origin: config.RAI_PUBLIC_ORIGIN,
      }),
    });
    const repository = createPostgresCitationProjectRepository(database.db);
    const service = createCitationProjectService(repository);
    const { createSupportingPaperService } =
      await import('./supporting-papers.js');
    const { createPostgresSupportingPapers } =
      await import('./supporting-papers-postgres.js');
    const papers =
      config.RAI_REVIEW_SUPPLIED_SOURCES === 'true'
        ? createSupportingPaperService({
            projects: repository,
            papers: createPostgresSupportingPapers(database.db),
          })
        : undefined;
    const reviews = createOwnedReviewBridge(repository, {
      suppliedSources: config.RAI_REVIEW_SUPPLIED_SOURCES === 'true',
      journal: createPostgresReviewJournal(database.db),
      ...(config.RAI_REVIEW_PUBLIC_METADATA === 'true'
        ? {
            evidence: createPublicIndexEvidence({
              maxRequests: config.RAI_REVIEW_PUBLIC_REQUESTS,
            }),
          }
        : {}),
      ...(config.RAI_CITATION_COMMAND
        ? {
            template: {
              id: `operator-generic-${config.RAI_CITATION_COMMAND}@1`,
              citationCommand: config.RAI_CITATION_COMMAND,
              punctuation: 'before' as const,
              required: ['authors', 'year'] as const,
            },
          }
        : {}),
    });
    const processor = createCitationImportProcessor({
      repository,
      onFailure: () =>
        logger.error({ event: 'job_error', errorCode: 'JOB_ERROR' }),
    });
    closeProcessor = () => processor.close();
    const scheduleImport: NonNullable<
      Parameters<typeof createCitationProjectApp>[0]['onImport']
    > = (actor, receipt) => processor.schedule(actor, receipt);
    const githubIntake =
      config.RAI_CHATGPT_UI === 'true'
        ? createGitHubIntake({ service, onImport: scheduleImport })
        : undefined;
    const chatReviews =
      config.RAI_CHATGPT_UI === 'true'
        ? createChatReviewService({
            snapshots: repository,
            store: createPostgresChatReviewStore(database.pool),
            ...(config.RAI_REVIEW_PUBLIC_METADATA === 'true'
              ? {
                  evidence: createPublicChatEvidence({
                    maxRequests: config.RAI_REVIEW_PUBLIC_REQUESTS,
                    ...(config.RAI_REVIEW_PUBLIC_WEB_HOSTS
                      ? { publicWebHosts: config.RAI_REVIEW_PUBLIC_WEB_HOSTS }
                      : {}),
                  }),
                }
              : {}),
            ...(githubIntake
              ? {
                  provenance: async (actor, ref) => {
                    const origin = githubIntake.getProvenance(
                      actor,
                      ref.projectId,
                      ref.snapshotId,
                    );
                    return origin
                      ? {
                          repository: origin.repository,
                          commit: origin.commit,
                          ...(origin.scope ? { scope: origin.scope } : {}),
                          ...(origin.limitations
                            ? { limitations: origin.limitations }
                            : {}),
                        }
                      : undefined;
                  },
                }
              : {}),
          })
        : undefined;
    const uiCapabilities = chatReviews
      ? createUiCapabilities({
          activeKeyId: config.RAI_ACTIVE_KEY_ID,
          keys: config.RAI_ENCRYPTION_KEYS,
        })
      : undefined;
    const reviewDownloads = chatReviews
      ? createReviewDownloads({ origin: config.RAI_PUBLIC_ORIGIN })
      : undefined;
    const usage = config.RAI_USAGE_METRICS_FILE
      ? createUsageMetrics({
          key: deriveUsagePseudonymKey(
            Buffer.from(
              config.RAI_ENCRYPTION_KEYS[config.RAI_ACTIVE_KEY_ID]!,
              'base64',
            ),
          ),
          sink: createJsonlUsageSink(config.RAI_USAGE_METRICS_FILE),
        })
      : undefined;
    const authorization = config.RAI_PUBLIC_ORIGIN.startsWith('https:')
      ? createMcpAuthorization({
          issuer: config.RAI_OIDC_ISSUER,
          resource: config.RAI_PUBLIC_ORIGIN + '/mcp',
          clientIds: config.RAI_MCP_CLIENT_IDS,
          store: createMcpAuthorizationStore(database.db),
        })
      : undefined;
    const requiredRuntimeTables = [
      'users',
      'user_identities',
      'browser_sessions',
      'login_transactions',
      'mcp_authorizations',
      'citation_projects',
      'citation_assets',
      'citation_document_snapshots',
      'citation_import_operations',
      'citation_import_keys',
      'citation_review_checkpoints',
      'citation_supporting_papers',
      ...(chatReviews ? ['citation_chat_reviews'] : []),
    ] as const;
    const readiness = createCitationProjectReadiness(
      database,
      requiredRuntimeTables,
      config.NODE_ENV === 'production',
    );
    const app = createCitationProjectApp({
      logger,
      readiness,
      identity,
      service,
      reviews,
      chatgptUi: config.RAI_CHATGPT_UI === 'true',
      ...(chatReviews ? { chatReviews } : {}),
      ...(uiCapabilities ? { uiCapabilities } : {}),
      ...(reviewDownloads ? { reviewDownloads } : {}),
      ...(githubIntake ? { githubIntake } : {}),
      ...(githubIntake ? { githubFiles: createGitHubFilesFetcher() } : {}),
      ...(papers ? { papers } : {}),
      ...(usage ? { usage } : {}),
      origin: config.RAI_PUBLIC_ORIGIN,
      trustProxyHops: config.RAI_TRUST_PROXY_HOPS as 0 | 1,
      publication: {
        policyApproved: config.RAI_PUBLICATION_POLICY_APPROVED === 'true',
        ...(config.RAI_APP_DOMAIN_CHALLENGE
          ? { domainChallenge: config.RAI_APP_DOMAIN_CHALLENGE }
          : {}),
        ...(config.RAI_PUBLICATION_BACKUP_RETENTION_DAYS !== undefined
          ? {
              backupRetentionDays: config.RAI_PUBLICATION_BACKUP_RETENTION_DAYS,
            }
          : {}),
        ...(config.RAI_PUBLICATION_LOG_RETENTION_DAYS !== undefined
          ? { logRetentionDays: config.RAI_PUBLICATION_LOG_RETENTION_DAYS }
          : {}),
      },
      ...(authorization ? { authorization } : {}),
      ...(config.RAI_PROJECT_FILE_HOSTS.length ||
      config.RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS === 'true'
        ? {
            fileFetcher: createSelectedFileFetcher({
              allowedHosts: config.RAI_PROJECT_FILE_HOSTS,
              allowNativeRegionalHosts:
                config.RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS === 'true',
            }),
          }
        : {}),
      onImport: scheduleImport,
    });
    closeApp = () => app.close();
    process.once('SIGINT', () => {
      void shutdown();
    });
    process.once('SIGTERM', () => {
      void shutdown();
    });
    await readiness.check();
    await app.listen({ host: config.HOST, port: config.PORT });
    logger.info({ event: 'startup' });
  } catch {
    await shutdown();
    throw new Error('STARTUP_FAILED');
  }
}
main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify(
      error instanceof ConfigurationError
        ? { event: 'startup', code: error.code, fields: error.fields }
        : { event: 'startup', code: 'STARTUP_FAILED' },
    ) + '\n',
  );
  process.exitCode = 1;
});
