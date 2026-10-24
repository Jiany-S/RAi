import { expect, it } from 'vitest';
import { runScout } from '../../src/workflows/collaborator-scout/workflow.js';
import { runDeterministicBaseline } from '../../src/workflows/collaborator-scout/baseline.js';
import { createBudgetLedger } from '../../src/workflows/collaborator-scout/budget.js';
import { createBedrockScoutModel } from '../../src/workflows/collaborator-scout/model.js';
import { createMemoryStepRecorder } from '../../src/workflows/collaborator-scout/recorder.js';
import {
  scoutProject,
  researcher,
  authorWorks,
  fakeTools,
  source,
  asOf,
} from '../helpers/scout.js';
import {
  developmentModel,
  developmentSearch,
  developmentInspect,
  developmentWorks,
  developmentAbstain,
  devAuthorId,
} from '../helpers/scout-development.js';
import { projectSchema } from '../../src/domain/project-profile/contracts.js';

const ledger = () =>
  createBudgetLedger({ now: Date.now, deadlineAtMs: Date.now() + 30000 });
const common = () => ({
  project: scoutProject(),
  asOf,
  observedAt: `${asOf}T00:00:00Z`,
  signal: new AbortController().signal,
  limit: 1,
});

it.each(['deterministic', 'adaptive'] as const)(
  'bounds long derived fit evidence for valid project input (%s)',
  async (strategy) => {
    const terms = Array.from({ length: 100 }, (_, i) => `capability${i}`).join(
      ' ',
    );
    const project = projectSchema.parse(
      scoutProject({ aims: [{ text: terms, source }] }),
    );
    const fake = fakeTools({
      search: [
        researcher(devAuthorId, 'Synthetic One', {
          orcid: '0000-0000-9000-0701',
        }),
      ],
      works: {
        [devAuthorId]: authorWorks(devAuthorId, [
          {
            id: 'W701',
            title: 'Cell segmentation microscopy',
            abstract: terms,
            date: '2025-03-14',
          },
        ]),
      },
    });
    const input = { ...common(), project, tools: fake.tools, ledger: ledger() };
    const result =
      strategy === 'deterministic'
        ? await runDeterministicBaseline(input)
        : await runScout({
            ...input,
            model: developmentModel([
              developmentSearch,
              developmentInspect,
              developmentWorks,
              developmentAbstain,
            ]).model,
            now: Date.now,
            recorder: createMemoryStepRecorder(),
          });
    expect(result.status).toBe('completed');
    expect(result.recommendations).toHaveLength(1);
    expect(result.evidence.some((e) => e.kind === 'inferred_fit')).toBe(true);
    expect(result.evidence.every((e) => e.claim.text.length <= 1000)).toBe(
      true,
    );
  },
);

it.each(['microtask', 'timer'] as const)(
  'settles cancelled model usage before returning the immutable result (%s)',
  async (trigger) => {
    const controller = new AbortController();
    const budget = createBudgetLedger({
      now: Date.now,
      deadlineAtMs: Date.now() + 30000,
      rates: {
        version: 'synthetic-rates-v1',
        sha256: 'b'.repeat(64),
        model: {
          modelId: 'example-model',
          inputTokenBound: 'utf8-bytes-plus-128@1',
          inputUsdPerMillionTokens: 1,
          outputUsdPerMillionTokens: 1,
        },
      },
    });
    const model = createBedrockScoutModel({
      modelId: 'example-model',
      client: {
        send: () => {
          if (trigger === 'microtask') queueMicrotask(() => controller.abort());
          else setTimeout(() => controller.abort(), 5);
          return new Promise(() => {});
        },
      },
    });
    const result = await runScout({
      ...common(),
      signal: controller.signal,
      model,
      ledger: budget,
      tools: fakeTools({ search: [], works: {} }).tools,
      now: Date.now,
      recorder: createMemoryStepRecorder(),
    });
    expect(result.status).toBe('cancelled');
    expect(result.usage.model).toMatchObject({ attempts: 1, failed: 1 });
    expect(result.usage.tokens.pendingReserved).toBe(0);
    expect(result.usage.spendMicroUsd.pendingReserved).toBe(0);
    expect(result.usage.tokens.unknownReserved).toBeGreaterThan(0);
    expect(result.usage.unknownObservations).toBe(1);
    expect(result.usage).toEqual(budget.snapshot());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.usage).toEqual(budget.snapshot());
  },
);
