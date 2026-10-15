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

export function composePlatform(
  database: ReturnType<typeof createDatabase>,
  config: Config,
  logger: Logger,
) {
  const projects = createProjectService(
    createPostgresProjectRepository(database.db),
  );
  return {
    platform: createPlatform(projects, {
      metrics: loggerMetrics(logger),
      timeoutMs: config.OPERATION_TIMEOUT_MS,
      workflows: {
        importEmail: createEmailImportWorkflow(
          projects,
          createPostgresEmailRepository(database.db),
        ),
      },
    }),
    authenticator: createAuthenticator(config.RAI_AUTH_TOKENS ?? []),
  };
}
