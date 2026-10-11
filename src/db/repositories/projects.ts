import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { createDatabase } from '../client.js';
import { projects } from '../schema/projects.js';
import { projectSchema } from '../../domain/project-profile/contracts.js';
import type { ProjectRepository } from '../../domain/project-profile/repository.js';

type Database = ReturnType<typeof createDatabase>['db'];
function toProject(row: typeof projects.$inferSelect) {
  return projectSchema.parse({
    ...row.profile,
    id: row.id,
    ownerId: row.ownerId,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
/** Every read/write predicate includes authenticated owner; no unscoped get/list/update exists. */
export function createPostgresProjectRepository(
  db: Database,
): ProjectRepository {
  return {
    async create(ownerId, profile) {
      const [row] = await db
        .insert(projects)
        .values({ id: randomUUID(), ownerId, profile })
        .returning();
      if (!row) throw new Error('PROJECT_INSERT_FAILED');
      return toProject(row);
    },
    async get(ownerId, projectId) {
      const [row] = await db
        .select()
        .from(projects)
        .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)))
        .limit(1);
      return row ? toProject(row) : undefined;
    },
    async list(ownerId, query) {
      const rows = await db
        .select()
        .from(projects)
        .where(
          and(
            eq(projects.ownerId, ownerId),
            query.after ? gt(projects.id, query.after) : undefined,
          ),
        )
        .orderBy(asc(projects.id))
        .limit(query.limit);
      return rows.map(toProject);
    },
    async update(ownerId, projectId, expectedVersion, profile) {
      const [row] = await db
        .update(projects)
        .set({
          profile,
          version: sql`${projects.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(projects.ownerId, ownerId),
            eq(projects.id, projectId),
            eq(projects.version, expectedVersion),
          ),
        )
        .returning();
      return row ? toProject(row) : undefined;
    },
  };
}
