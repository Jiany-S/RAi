import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createOfflinePaperProvider } from '../../src/connectors/openalex/offline.js';
import { createRadarWorkflow } from '../../src/workflows/research-radar/workflow.js';
import { alice, bob, context, harness, profile } from '../helpers/platform.js';

const fixture = JSON.parse(
  readFileSync(
    new URL('../../evals/fixtures/openalex-synthetic.json', import.meta.url),
    'utf8',
  ),
) as Parameters<typeof createOfflinePaperProvider>[0];
const offlineOnly = () =>
  harness({
    radar: createRadarWorkflow({
      offline: createOfflinePaperProvider(fixture),
    }),
  });

it('runs offline radar through the platform with fixture usage', async () => {
  const { platform, records } = offlineOnly();
  const project = await platform.create(context(), profile);
  const output = await platform.run(context(), 'radar', {
    projectId: project.id,
    mode: 'offline',
    limit: 5,
  });
  expect(output.mode).toBe('offline');
  expect(output.usage.provider).toBe('offline_fixture');
  expect(output.projectVersion).toBe(project.version);
  expect(output.recommendations.length).toBeGreaterThan(0);
  expect(output.recommendations[0]!.paper.id).toContain('W900000000000001');
  expect(records.find((record) => record.provider)).toMatchObject({
    operation: 'radar',
    outcome: 'success',
    provider: 'offline_fixture',
  });
});

it('hides other owners projects behind PROJECT_NOT_FOUND', async () => {
  const { platform } = offlineOnly();
  const project = await platform.create(context(alice), profile);
  await expect(
    platform.run(context(bob), 'radar', {
      projectId: project.id,
      mode: 'offline',
    }),
  ).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
});

it('reports WORKFLOW_UNAVAILABLE for live mode without a live provider', async () => {
  const { platform } = offlineOnly();
  const project = await platform.create(context(), profile);
  await expect(
    platform.run(context(), 'radar', {
      projectId: project.id,
      mode: 'live',
    }),
  ).rejects.toMatchObject({ code: 'WORKFLOW_UNAVAILABLE' });
});
