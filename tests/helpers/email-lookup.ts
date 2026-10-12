import type { Email, EmailLookup } from '../../src/domain/email/lookup.js';

/** Explicit test double. Production storage will be PostgreSQL once #5 lands. */
export function memoryEmailLookup(
  rows: readonly { ownerId: string; projectId: string; email: Email }[] = [],
): EmailLookup {
  const stored = rows.map((row) => structuredClone(row));
  return {
    async getOwned(ownerId, projectId, emailId) {
      const row = stored.find(
        (candidate) =>
          candidate.ownerId === ownerId &&
          candidate.projectId === projectId &&
          candidate.email.id === emailId,
      );
      return row ? structuredClone(row.email) : undefined;
    },
  };
}
