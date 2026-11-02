import { createWorkspaceFixture } from './fixture.js';
import { createOpenAlexProvider } from '../connectors/openalex/provider.js';
import { assertNoReviewCredential } from '../security/review-credential.js';

async function main() {
  assertNoReviewCredential(process.env);
  const args = process.argv.slice(2);
  const liveRadar = args.includes('--live-radar');
  const rest = args.filter((a) => a !== '--live-radar');
  if (rest[0] !== '--fixture' || rest.length > 2)
    throw new Error('EXPLICIT_FIXTURE_FLAG_REQUIRED');
  const port = Number(rest[1] ?? 4317);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('INVALID_PORT');
  const origin = `http://127.0.0.1:${port}`;
  const { app } = createWorkspaceFixture(
    origin,
    undefined,
    liveRadar
      ? {
          liveRadar: {
            provider: createOpenAlexProvider({
              ...(process.env.OPENALEX_API_KEY
                ? { apiKey: process.env.OPENALEX_API_KEY }
                : {}),
            }),
            cachePath: '.tools/live-radar-cache.json',
          },
        }
      : {},
  );
  await app.listen({ host: '127.0.0.1', port });
  process.stdout.write(
    liveRadar
      ? `Synthetic users, real papers (live Research Radar): ${origin}/workspace\n`
      : `Synthetic workspace only: ${origin}/workspace\n`,
  );
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      void app.close();
    });
}
main().catch(() => {
  process.stderr.write('WORKSPACE_FIXTURE_START_FAILED\n');
  process.exitCode = 1;
});
