import { parseArgs } from 'node:util';
import { createDatabase } from '../db/client.js';
import { createLogger } from '../observability/logger.js';
import { loadConfig } from '../security/config.js';
import { adoptLegacyOwner } from '../identity/adopt-legacy.js';

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error('OPERATOR_TTY_REQUIRED');
  const config = loadConfig(process.env);
  if (config.RAI_AUTH_MODE !== 'oidc') throw Error('HOSTED_IDENTITY_REQUIRED');
  const { values } = parseArgs({
    options: {
      subject: { type: 'string' },
      'current-user': { type: 'string' },
      'legacy-owner': { type: 'string' },
      'confirm-legacy-owner': { type: 'string' },
      'services-stopped': { type: 'boolean' },
    },
  });
  if (!values['services-stopped']) throw Error('QUIESCED_SERVICES_REQUIRED');
  const database = createDatabase(
    config.DATABASE_URL,
    config.DB_TIMEOUT_MS,
    createLogger('silent'),
  );
  try {
    await adoptLegacyOwner(database.db, {
      issuer: config.RAI_OIDC_ISSUER,
      subject: values.subject,
      currentUserId: values['current-user'],
      legacyOwnerId: values['legacy-owner'],
      confirmLegacyOwnerId: values['confirm-legacy-owner'],
    });
    process.stdout.write(
      'Explicit legacy identity adoption completed. Existing project records were unchanged; sign in again.\n',
    );
  } finally {
    await database.close();
  }
}
main().catch(() => {
  process.stderr.write(
    'Legacy adoption refused or failed. No private identifiers or provider details are printed.\n',
  );
  process.exitCode = 1;
});
