import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

/** Disposable, explicitly synthetic fixture chain; no model, paid API, sending or hidden approval. */
export async function runScoutRehearsal({
  http,
  client,
  reconnect,
  otherToken,
}) {
  const profile = JSON.parse(
    readFileSync('evals/fixtures/scout-demo-profile.json', 'utf8'),
  );
  const created = await http('/v1/projects', { body: profile });
  assert.equal(created.status, 201);
  const projectId = created.body.id;
  const input = {
    projectId,
    expectedProjectVersion: 1,
    mode: 'offline',
    strategy: 'pretrained',
    limit: 1,
  };
  const { projectId: _projectId, ...body } = input;
  void _projectId;
  const generated = await http(`/v1/projects/${projectId}/scout`, {
    body,
    timeoutMs: 65000,
  });
  assert.equal(generated.status, 200);
  const output = generated.body;
  assert.equal(output.status, 'completed');
  assert.equal(output.executionMode, 'offline_replay');
  assert.equal(output.durable, true);
  const call = async (current, name, args) => {
    const result = await current.callTool(
      { name, arguments: args },
      undefined,
      { timeout: 65000 },
    );
    assert.notEqual(result.isError, true);
    assert.ok(result.structuredContent);
    return result.structuredContent;
  };
  const parity = await call(client, 'rai_collaborator_scout', input);
  assert.deepEqual(parity.recommendations, output.recommendations);
  assert.deepEqual(parity.evidence, output.evidence);
  assert.equal(parity.status, output.status);
  const baseline = await call(client, 'rai_collaborator_scout', {
    ...input,
    strategy: 'deterministic',
  });
  const scientific = (o) =>
    o.recommendations.map(
      ({ researcherId, rank, score, fit, priorContact, uncertainty }) => ({
        researcherId,
        rank,
        score,
        fit,
        priorContact,
        uncertainty,
      }),
    );
  assert.deepEqual(scientific(baseline), scientific(output));
  assert.equal(baseline.usage.modelAttempts, 0);
  const ref = { projectId, runId: output.runId };
  const before = await call(client, 'rai_scout_get', ref);
  assert.equal(before.responses[0].status, 'prepared');
  assert.equal(before.responses[0].transport, 'rest');
  assert.equal(before.exposures.length, 0);
  assert.equal(before.feedback.length, 0);
  assert.equal(before.outcomes.length, 0);
  const eventId = randomUUID();
  const presentation = {
    eventId,
    expectedProjectVersion: 1,
    recommendationIds: output.recommendations.map((r) => r.id),
    contentHash: output.contentHash,
    acknowledged: true,
    provenance: 'synthetic_fixture',
  };
  const shown = await http(
    `/v1/projects/${projectId}/scout/runs/${output.runId}/presentations`,
    { body: presentation },
  );
  assert.equal(shown.status, 200);
  await call(client, 'rai_scout_present', { ...ref, ...presentation });
  const feedbackId = randomUUID();
  const feedback = {
    ...ref,
    eventId: feedbackId,
    expectedProjectVersion: 1,
    exposureId: eventId,
    recommendationId: 'R-1',
    kind: 'rating',
    rating: 3,
    rubricVersion: 'synthetic-demo-v1',
    provenance: 'synthetic_fixture',
  };
  await call(client, 'rai_scout_feedback', feedback);
  await call(client, 'rai_scout_feedback', feedback);
  client = await reconnect();
  const reread = await call(client, 'rai_scout_get', ref);
  assert.equal(reread.exposures.length, 1);
  assert.equal(reread.feedback.length, 1);
  assert.equal(reread.outcomes.length, 0);
  assert.equal(reread.output.contentHash, output.contentHash);
  assert.equal(
    (
      await http(`/v1/projects/${projectId}/scout/runs/${output.runId}`, {
        method: 'GET',
        key: otherToken,
      })
    ).status,
    404,
  );
  const updated = await http(`/v1/projects/${projectId}`, {
    method: 'PUT',
    body: {
      ...profile,
      title: 'Synthetic revision after Scout',
      expectedVersion: 1,
    },
  });
  assert.equal(updated.status, 200);
  const historical = await call(client, 'rai_scout_get', ref);
  assert.equal(historical.stale, true);
  assert.equal(historical.status, 'completed');
  assert.equal(historical.projectVersion, 1);
  const stale = await http(
    `/v1/projects/${projectId}/scout/runs/${output.runId}/presentations`,
    {
      body: {
        ...presentation,
        eventId: randomUUID(),
        expectedProjectVersion: 2,
      },
    },
  );
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'STALE_PROJECT');
  assert.equal(output.usage.httpAttempts, 3);
  assert.equal(output.usage.modelAttempts, 3);
  assert.ok(output.usage.attempts.every((a) => a.networkRequests === 0));
  return {
    projectId,
    runId: output.runId,
    status: output.status,
    executionMode: output.executionMode,
    ranking: scientific(output),
    httpAttempts: output.usage.httpAttempts,
    logicalModelAttempts: output.usage.modelAttempts,
    realNetworkRequests: 0,
    steps: reread.steps.length,
    responses: reread.responses.length,
    explicitSyntheticExposures: reread.exposures.length,
    feedback: reread.feedback.length,
    verifiedOutcomes: reread.outcomes.length,
    reconnected: true,
    historicalStale: true,
    interpretation:
      'Synthetic development replay and engineering correctness only; ratings are not verified outcomes or research-quality evidence',
  };
}
