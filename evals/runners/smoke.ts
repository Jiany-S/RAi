import { syntheticParity } from '../baselines/synthetic.js';
import { smokeCases } from '../fixtures/smoke.js';
import { accuracy } from '../metrics/accuracy.js';
import { evaluate } from './evaluate.js';
import { createRunContext } from '../../src/observability/context.js';

const results = await evaluate(
  syntheticParity,
  smokeCases,
  { ...createRunContext(), signal: new AbortController().signal },
  (actual, expected) => actual === expected,
);
const metric = accuracy(results);
process.stdout.write(
  `${JSON.stringify({ strategy: syntheticParity.id, version: syntheticParity.version, fixture: 'synthetic-smoke-v1', metric, usageProvenance: 'synthetic', inputTokens: 0, outputTokens: 0, costUsd: 0 })}\n`,
);
if (metric.value !== 1) process.exitCode = 1;
