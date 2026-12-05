import type { createDatabase } from '../db/client.js';

/** Both native and browser-only intake can persist the larger source extraction. */
export function createCitationProjectReadiness(
  database: Pick<
    ReturnType<typeof createDatabase>,
    'checkSchema' | 'checkRuntimeRole'
  >,
  requiredTables: readonly string[],
  production: boolean,
) {
  return {
    async check() {
      // 0000 through 0015, including the expanded persisted extraction bound.
      await database.checkSchema(requiredTables, 16);
      if (production) await database.checkRuntimeRole(requiredTables);
    },
  };
}
