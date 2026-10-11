import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { createOpenAlexProvider } from './provider.js';
import { createOfflinePaperProvider } from './offline.js';
import { ApplicationError, safeError } from '../../domain/errors.js';
import { validated } from '../../domain/project-profile/service.js';

async function main() {
  const [mode, query, limit = '5', ...extra] = process.argv.slice(2);
  if (!['--live', '--offline'].includes(mode ?? '') || extra.length)
    throw new ApplicationError('INVALID_INPUT');
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    const provider =
      mode === '--live'
        ? createOpenAlexProvider({
            ...(process.env.OPENALEX_API_KEY
              ? { apiKey: process.env.OPENALEX_API_KEY }
              : {}),
          })
        : createOfflinePaperProvider(
            validated(
              z.strictObject({
                id: z.string(),
                recordedAt: z.string(),
                works: z.array(z.unknown()).max(500),
              }),
              JSON.parse(
                await readFile(
                  'evals/fixtures/openalex-synthetic.json',
                  'utf8',
                ),
              ),
            ),
          );
    const result = await provider.search(
      { signal: controller.signal },
      { query: query ?? '', limit: Number(limit) },
    );
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result.status === 'partial') process.exitCode = 2;
  } finally {
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
  }
}
main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify({ status: 'error', code: safeError(error).code }) + '\n',
  );
  process.exitCode = 1;
});
