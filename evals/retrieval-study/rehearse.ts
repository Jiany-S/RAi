import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import { receipt, writeJson } from './capture.js';
import { convert } from './convert.js';
import { buildFreeze, verifyFreeze } from './freeze.js';
import { armOrder, isCli, limits, studyEnvironment } from './freeze-config.js';
import type { Recipe } from './freeze-config.js';
import { scoreFrozen } from './score.js';
import { name } from './study-pins.js';
import { tables } from './tables.js';
import { results, worktree } from './workspace.js';

type Scenario =
  'valid' | 'invalid' | 'missing' | 'incomplete' | 'disagreement' | 'stopped';

async function runFeeder(
  run: string,
  id: string,
  arm: 'B' | 'C',
  family: Recipe['families'][number],
  scenario: Scenario,
  final: string,
  relative: string,
) {
  const operator = join(worktree, relative, 'captures', id);
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      'evals/retrieval-study/operate.ts',
      '--rehearsal=' + run,
      '--session=' + id,
      '--condition=' + (arm === 'B' ? 'mcp-generic' : 'mcp-rai'),
      '--draft=' + family.draft,
      '--source-snapshot=' + family.snapshot,
    ],
    {
      cwd: worktree,
      stdio: ['pipe', 'pipe', 'inherit'],
      signal: AbortSignal.timeout(30000),
    },
  );
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  child.stdin.on('error', () => {});
  async function wait(pattern: RegExp) {
    for (;;) {
      const entry = await lines.next();
      if (entry.done) throw new Error('FEEDER_OUTPUT_ENDED');
      if (pattern.test(entry.value)) return;
      if (/^(?:CAPTURE_FAILURE|ATTEMPT_LOCKED)/u.test(entry.value))
        throw new Error(entry.value);
    }
  }
  await wait(/^READY /u);
  const frame = JSON.parse(
    await readFile(join(operator, 'frame-01.json'), 'utf8'),
  ) as { handle: object };
  let sequence = 0;
  async function send(reply: string) {
    const path = join(
      worktree,
      relative,
      'inputs',
      id + '-' + ++sequence + '.reply',
    );
    await writeFile(path, reply, { flag: 'wx' });
    child.stdin.write('send "' + path + '"\n');
    await wait(/^VERIFIED /u);
  }
  await send(
    JSON.stringify({
      kind: 'tool-requests',
      requests: [
        {
          name: 'rai_review_next_batch',
          arguments: {
            ...frame.handle,
            maxParagraphs: limits.batchParagraphs,
            maxBytes: limits.batchBytes,
          },
        },
      ],
    }),
  );
  const batch = JSON.parse(
    await readFile(join(operator, 'frame-02.json'), 'utf8'),
  ) as {
    results: {
      result?: { isError?: boolean; structuredContent?: { status: string } };
    }[];
  };
  assert.equal(batch.results[0]?.result?.structuredContent?.status, 'ok');
  if (scenario === 'disagreement') await send('{"kind":"final-review",');
  if (scenario === 'stopped') child.stdin.write('stop\n');
  else
    await send(
      scenario === 'invalid' ? '{"kind":"final-review","checks":[]}' : final,
    );
  await wait(/^FRAME .* relay-closed /u);
  assert.equal((await closed)[0], scenario === 'stopped' ? 1 : 0);
  return (await readdir(operator))
    .filter((name) => /^capture-\d+\.reply$/u.test(name))
    .map((name) => relative + '/captures/' + id + '/' + name);
}

export async function rehearse(id: string) {
  name.parse(id);
  const root = join(results, 'rehearsals');
  const directory = join(root, id);
  const relative = 'results/retrieval-study/rehearsals/' + id;
  await mkdir(root, { recursive: true });
  await mkdir(directory);
  await mkdir(join(directory, 'inputs'));
  const snapshot = await readFile(
    join(worktree, 'evals/retrieval-study/fixtures/snapshot.json'),
  );
  const selection = [
    {
      id: 'synthetic-development',
      split: 'development',
      scenarios: { A: 'valid', B: 'disagreement', C: 'invalid' },
    },
    {
      id: 'synthetic-validation-one',
      split: 'validation',
      scenarios: { A: 'missing', B: 'incomplete', C: 'valid' },
    },
    {
      id: 'synthetic-validation-two',
      split: 'validation',
      scenarios: { A: 'valid', B: 'valid', C: 'stopped' },
    },
  ] as const;
  const recipe: Recipe = {
    mode: 'rehearsal',
    settings: {
      model: 'synthetic',
      visibleMode: 'synthetic',
      reasoningEffort: 'Medium',
      temporaryChat: false,
      personalization: 'unknown',
      web: 'unknown',
      research: 'unknown',
    },
    routes: { capture: 'undecided', delivery: 'undecided' },
    scoring: { status: 'unagreed' },
    scoringInputs: {
      operatorPlan: relative + '/operator-plan.json',
      citedPairs: relative + '/cited-pairs.json',
      targets: relative + '/synthetic-targets.json',
    },
    families: [],
    attempts: [],
    toolFrames: [],
    replies: [],
  };
  const drafts = [];
  const targetFamilies = [];
  const attempts = [];
  for (const [index, selectionRow] of selection.entries()) {
    const key = selectionRow.id;
    const claim = 'Synthetic result ' + (index + 1) + ' needs attribution.';
    const main =
      '\\documentclass{article}\n\\begin{document}\n\n' +
      claim +
      '\n\n\\input{sections/detail}\n\n\\end{document}\n';
    const draft = {
      root: 'main.tex',
      sources: {
        'main.tex': main,
        'sections/detail.tex':
          'A separate synthetic paragraph mentions 𝛼 and \\textbf{TeX}.\n',
      },
    };
    const inventory = prepareCitationParagraphs(draft);
    assert.equal(inventory.paragraphs.length, 2);
    const draftBytes = Buffer.from(JSON.stringify(draft));
    const draftName = 'inputs/' + key + '-draft.json';
    const inventoryName = 'inputs/' + key + '-inventory.json';
    const snapshotName = 'inputs/' + key + '-snapshot.json';
    await writeFile(join(directory, draftName), draftBytes, { flag: 'wx' });
    await writeJson(join(directory, inventoryName), inventory);
    await writeFile(join(directory, snapshotName), snapshot, { flag: 'wx' });
    const family = {
      id: key,
      draft: relative + '/' + draftName,
      inventory: relative + '/' + inventoryName,
      snapshot: relative + '/' + snapshotName,
    };
    recipe.families.push(family);
    drafts.push({
      id: key,
      revision: inventory.revision,
      draft: { path: draftName, ...receipt(draftBytes) },
      snapshot: { path: snapshotName, ...receipt(snapshot) },
      citedPairs: [],
    });
    const start = main.indexOf(claim);
    targetFamilies.push({
      id: key,
      draftId: key,
      split: selectionRow.split,
      revision: inventory.revision,
      draftSha256: receipt(draftBytes).sha256,
      sourceSnapshotSha256: receipt(snapshot).sha256,
      slots: [
        {
          id: 'synthetic-gap',
          status: 'applicable',
          label: {
            kind: 'unmarked-removal',
            file: 'main.tex',
            start,
            end: start + claim.length,
            claimText: claim,
            annotator: 'synthetic fixture',
            adjudication: 'single',
            disagreementNotes: [],
            expectedSource: { kind: 'doi', doi: '10.1234/synthetic' },
            acceptableAlternatives: [],
            removedCitation: { key: 'trial', text: '\\cite{trial}' },
          },
        },
      ],
    });
    for (const arm of armOrder[index]!) {
      const attemptId = key + '-' + arm;
      recipe.attempts.push({ id: attemptId, familyId: key, arm });
      const scenario = selectionRow.scenarios[arm];
      const ids = inventory.paragraphs.map((row) => row.id);
      const assessed = scenario === 'incomplete' ? ids.slice(0, 1) : ids;
      const final =
        '\x60\x60\x60json\r\n' +
        JSON.stringify({
          kind: 'final-review',
          coverage: {
            basis: 'self-reported',
            reportedAssessed: assessed.length,
            reportedTotal: ids.length,
            assessedParagraphIds: assessed,
            deferredParagraphIds: ids.slice(assessed.length),
            limitations: [],
          },
          checks: [
            {
              file: 'main.tex',
              claim: { text: claim },
              issueType: 'uncited-claim',
              disposition: 'problem',
              identity: 'not-checked',
              support: 'not-enough-evidence',
              sourceEvidence: [],
              reason: 'Synthetic fixture flag.',
              proposedFix: null,
              remainingDecision: null,
            },
          ],
          limitations: [],
        }) +
        '\r\n\x60\x60\x60';
      if (arm === 'A') {
        const reply = 'inputs/' + attemptId + '.reply';
        if (scenario !== 'missing') {
          await writeFile(join(directory, reply), final, { flag: 'wx' });
          recipe.replies.push(relative + '/' + reply);
        }
        attempts.push({ id: attemptId, draftId: key, arm, reply });
      } else {
        const operatorSession = 'captures/' + attemptId;
        recipe.replies.push(
          ...(await runFeeder(
            id,
            attemptId,
            arm,
            family,
            scenario,
            final,
            relative,
          )),
        );
        recipe.toolFrames.push({
          familyId: key,
          arm,
          path: relative + '/' + operatorSession + '/frame-01.json',
        });
        attempts.push({
          id: attemptId,
          draftId: key,
          arm,
          operatorSession,
          relayRun: operatorSession + '/relay',
        });
      }
    }
  }
  const plan = join(directory, 'operator-plan.json');
  await writeJson(plan, {
    kind: 'citation-review-observation-plan@1',
    attempts,
    drafts,
  });
  const targets = {
    kind: 'citation-review-proposed-target-plan@1',
    labelBasis: 'citation-review-cases@1',
    families: targetFamilies,
  };
  const targetPath = join(directory, 'synthetic-targets.json');
  await writeJson(targetPath, targets);
  await writeJson(join(directory, 'cited-pairs.json'), {
    kind: 'citation-review-cited-pair-inventory@1',
    families: drafts.map(({ id, citedPairs }) => ({ id, pairs: citedPairs })),
  });
  await writeJson(join(directory, 'freeze-recipe.json'), recipe);
  const environment = studyEnvironment(worktree);
  const freeze = join(directory, 'freeze');
  const manifest = await buildFreeze(recipe, freeze, worktree, environment);
  const { report } = await convert(plan, 'three-arm', freeze, id);
  const output = await scoreFrozen(report, await readFile(targetPath), freeze);
  assert.equal(report.freezeSha256, output.freezeSha256);
  assert.equal(report.plannedAttempts, 9);
  assert.ok(report.attempts.some((row) => row.finalComparison.differs));
  assert.ok(
    report.attempts.some(
      (row) =>
        row.firstFinal?.observations.status === 'valid' &&
        row.firstFinal.observations.paragraphs.status === 'incomplete',
    ),
  );
  for (const status of ['completed', 'invalid', 'missing', 'stopped']) {
    assert.ok(report.attempts.some((row) => row.status === status));
  }
  await writeJson(join(directory, 'scores.json'), {
    ...output,
    mode: 'rehearsal',
  });
  await writeFile(
    join(directory, 'tables.md'),
    '**Synthetic rehearsal.**\n\n' + tables(output),
    { flag: 'wx' },
  );
  await verifyFreeze(freeze, worktree, environment);
  return {
    mode: 'rehearsal',
    directory: relative,
    attempts: report.attempts.map((row) => ({
      id: row.id,
      status: row.status,
    })),
    toolPins: manifest.tools,
    freezeVerified: true,
    modelCalls: 0,
  };
}

if (isCli(import.meta.url)) {
  try {
    console.log(JSON.stringify(await rehearse(process.argv[2] ?? ''), null, 2));
  } catch (error) {
    console.error('REHEARSAL_FAILED', (error as Error).message);
    process.exitCode = 1;
  }
}
