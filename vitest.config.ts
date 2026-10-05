import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
