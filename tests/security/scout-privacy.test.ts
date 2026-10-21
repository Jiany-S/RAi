import { expect, it } from 'vitest';
import { parseAction } from '../../src/workflows/collaborator-scout/actions.js';
import { prepareSearchRequest } from '../../src/workflows/collaborator-scout/query.js';
import type { ScoutTools } from '../../src/workflows/collaborator-scout/tools.js';
import { createBudgetLedger } from '../../src/workflows/collaborator-scout/budget.js';
import { scoutProject } from '../helpers/scout.js';

// Distinct private-field sentinels. None may ever reach the public author search.
const sentinels = {
  title: 'zebraquartz',
  aims: 'aimsentinelwombat',
  context: 'contextsentinelquokka',
  email: 'emailsentinelfalcon',
  priorContact: 'contactsentinelotter',
  rationale: 'rationalesentinelheron',
};
const project = scoutProject({
  context: [
    {
      text: `private context ${sentinels.context}`,
      source: scoutProject().keywords[0]!.source,
    },
  ],
});
const everySentinel = Object.values(sentinels);

/** A recording transport: the only place a query can leave the process. */
function transport() {
  const sent: { query: string; limit: number }[] = [];
  const tools: Pick<ScoutTools, 'searchAuthors'> = {
    async searchAuthors(_context, input) {
      sent.push({ query: input.query, limit: input.limit });
      return { authors: [], retrieval: { status: 'complete', warnings: [] } };
    },
  };
  return { sent, tools };
}
const gate = () =>
  createBudgetLedger({ now: () => 0, deadlineAtMs: 1_000_000 }).httpGate();

/** The core path from a model action to the transport: validate, build the query, call the tool. */
async function dispatch(raw: unknown, t = transport()) {
  const action = parseAction(raw);
  if (action.action !== 'search_authors') throw new Error('not a search');
  const request = prepareSearchRequest(project, action);
  if (!request.ok) throw new Error(request.reason);
  await t.tools.searchAuthors(
    { signal: new AbortController().signal },
    { query: request.query, limit: request.limit, gate: gate() },
  );
  return t.sent;
}
const base = {
  action: 'search_authors',
  keywordIndexes: [0, 1],
  methodIndexes: [0],
  limit: 10,
  rationale: 'need uncertainty expertise',
};

it('sends exactly the selected keyword and method terms and the clamped limit', async () => {
  expect(await dispatch(base)).toEqual([
    { query: 'cell segmentation microscopy deep learning', limit: 10 },
  ]);
});

it('does not read the model rationale or evidence IDs into the query', async () => {
  const sent = await dispatch({
    ...base,
    rationale: `search for ${everySentinel.join(' ')}`,
    evidenceIds: [],
  });
  expect(sent).toEqual([
    { query: 'cell segmentation microscopy deep learning', limit: 10 },
  ]);
});

it('rejects an injected arbitrary query before anything reaches the transport', async () => {
  const t = transport();
  for (const injected of [
    { ...base, query: `${sentinels.title} ${sentinels.aims}` },
    { ...base, q: sentinels.context },
    { ...base, url: `https://evil.example/?x=${sentinels.email}` },
    { ...base, keywords: [sentinels.priorContact] },
    { ...base, rationale: undefined, query: sentinels.rationale },
  ])
    await expect(dispatch(injected, t)).rejects.toMatchObject({
      code: 'OUTPUT_INVALID',
    });
  expect(t.sent).toEqual([]);
});

it('cannot reach aims, context or title through fact indexes', async () => {
  const t = transport();
  // Indexes address only keywords (3) and methods (2); anything else is out of range.
  for (const [keywordIndexes, methodIndexes] of [
    [[3], []],
    [[], [2]],
    [[49], [19]],
    [[0, 5], [0]],
  ] as const)
    await expect(
      dispatch({ ...base, keywordIndexes, methodIndexes }, t),
    ).rejects.toThrow('INDEX_OUT_OF_RANGE');
  expect(t.sent).toEqual([]);
});

it('never puts any private sentinel in a query for any valid selection', async () => {
  const t = transport();
  const subsets = (n: number) =>
    Array.from({ length: 1 << n }, (_, mask) =>
      Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i)),
    );
  const allowed = new Set(
    [...project.keywords, ...project.methods]
      .flatMap((fact) => fact.text.split(/\s+/))
      .map((word) => word.toLowerCase()),
  );
  let combinations = 0;
  for (const keywordIndexes of subsets(3))
    for (const methodIndexes of subsets(2)) {
      if (keywordIndexes.length + methodIndexes.length === 0) continue;
      combinations += 1;
      await dispatch({ ...base, keywordIndexes, methodIndexes }, t);
    }
  expect(t.sent).toHaveLength(combinations);
  expect(combinations).toBe(31);
  for (const { query } of t.sent) {
    for (const sentinel of everySentinel) expect(query).not.toContain(sentinel);
    for (const token of query.split(' ')) expect(allowed.has(token)).toBe(true);
    expect(query.length).toBeLessThanOrEqual(200);
  }
});

it('keeps the query independent of the order the model listed the indexes in', async () => {
  const a = await dispatch({
    ...base,
    keywordIndexes: [2, 0],
    methodIndexes: [1, 0],
  });
  const b = await dispatch({
    ...base,
    keywordIndexes: [0, 2],
    methodIndexes: [0, 1],
  });
  expect(a[0]!.query).toBe(b[0]!.query);
  expect(a[0]!.query).toBe(
    'cell segmentation low contrast deep learning image analysis',
  );
});

it('refuses an empty selection without calling the transport', async () => {
  const t = transport();
  await expect(
    dispatch({ ...base, keywordIndexes: [], methodIndexes: [] }, t),
  ).rejects.toThrow('EMPTY_SELECTION');
  expect(t.sent).toEqual([]);
});
