import type { createDatabase } from './db/client.js';
import type { composeHosted } from './identity/composition.js';
import type { Config } from './security/config.js';
import { createPostgresDocumentRepository } from './documents/postgres.js';
import { createDocumentService } from './documents/service.js';
import { documentMemoryAuthority } from './documents/memory-authority.js';
import { createPostgresMemoryRepository } from './domain/project-memory/postgres.js';
import { createMemoryService } from './domain/project-memory/service.js';
import { createSyncRepository } from './sync/postgres.js';

export function composeConnected(
  database: ReturnType<typeof createDatabase>,
  config: Config,
  hosted: NonNullable<ReturnType<typeof composeHosted>>,
) {
  const repository = createPostgresDocumentRepository(database.pool);
  const documents = createDocumentService({
    repository,
    connections: hosted.connections,
    googleMode: 'live',
  });
  const authority = documentMemoryAuthority(repository);
  const memory = createMemoryService(
    createPostgresMemoryRepository(database.pool, {
      read: (...args) =>
        config.RAI_SOURCE_ACCESS_ENABLED
          ? authority.read(...args)
          : Promise.resolve(undefined),
    }),
  );
  return {
    repository,
    documents,
    memory,
    sync: createSyncRepository(database.pool),
  };
}
