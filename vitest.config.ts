import { defineConfig } from 'vitest/config';
import { availableParallelism } from 'node:os';

export default defineConfig({
  test: {
    // Leave room for nested CLI/MCP processes and PostgreSQL on developer machines.
    maxWorkers: Math.min(4, availableParallelism()),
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
