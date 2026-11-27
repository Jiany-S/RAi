import { defineConfig } from 'vitest/config';
import { availableParallelism } from 'node:os';

export default defineConfig({
  test: {
    // Windows child-process startup becomes unreliable when multiple test files
    // launch CLIs together. Explicit race tests still create their own concurrent
    // operations; Linux CI keeps its existing worker budget.
    maxWorkers:
      process.platform === 'win32' ? 1 : Math.min(4, availableParallelism()),
    projects: ['unit', 'integration', 'e2e', 'failures', 'security'].map(
      (name) => ({
        test: {
          name,
          include: [`tests/${name}/**/*.test.ts`],
          environment: 'node',
          testTimeout: name === 'integration' ? 60_000 : 15_000,
          hookTimeout: name === 'integration' ? 120_000 : 10_000,
        },
      }),
    ),
  },
});
