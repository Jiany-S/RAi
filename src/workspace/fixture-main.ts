import { createWorkspaceFixture } from './fixture.js';
import { assertNoReviewCredential } from '../security/review-credential.js';

async function main() {
  assertNoReviewCredential(process.env);
  const args = process.argv.slice(2);
  if (args[0] !== '--fixture' || args.length > 2)
    throw new Error('EXPLICIT_FIXTURE_FLAG_REQUIRED');
  const port = Number(args[1] ?? 4317);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('INVALID_PORT');
  const origin = `http://127.0.0.1:${port}`;
  const { app } = createWorkspaceFixture(origin);
  await app.listen({ host: '127.0.0.1', port });
  process.stdout.write(`Synthetic workspace only: ${origin}/workspace\n`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      void app.close();
    });
}
main().catch(() => {
  process.stderr.write('WORKSPACE_FIXTURE_START_FAILED\n');
  process.exitCode = 1;
});
