import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { createRelay } from '../../scripts/citation-review-relay.js';
import {
  readReviewerInputs,
  writeArmAAttachmentsFromInputs,
} from './arm-a-attachments.js';
import { decode, writeJson } from './capture.js';
import { DUAL_COPY_ROUTE } from './dual-copy-capture.js';
import { pinStudyConfiguration } from './freeze.js';
import {
  developmentPlan,
  isCli,
  limits,
  referenceToolHashes,
  selectionPath,
  studyEnvironment,
} from './freeze-config.js';
import { jsonHash, name, pinExact, pinLf } from './study-pins.js';
import { results, worktree } from './workspace.js';

export async function prepareDevelopment(
  reviewerDirectory: string,
  id: string,
) {
  name.parse(id);
  const selected = resolve(reviewerDirectory);
  if (
    basename(selected) !== developmentPlan.familyId ||
    !(await lstat(selected)).isDirectory()
  )
    throw new Error('PAPER_01_REVIEWER_DIRECTORY_REQUIRED');
  const environment = studyEnvironment(worktree);
  if (environment.dirty) throw new Error('CANDIDATE_TREE_DIRTY');
  const inputs = await readReviewerInputs(selected);
  const { assemblies, ...configuration } =
    await pinStudyConfiguration(worktree);
  const root = join(results, 'development-candidates');
  const prefix = 'results/retrieval-study/development-candidates/' + id;
  const directory = join(root, id);
  await mkdir(root, { recursive: true });
  await mkdir(directory);

  const bundle = await writeArmAAttachmentsFromInputs(
    inputs,
    join(directory, 'arm-a'),
  );
  const draft: unknown = JSON.parse(decode(inputs.draft));
  const sourceSnapshot: unknown = JSON.parse(decode(inputs.snapshot));
  const frames = [];
  for (const arm of ['B', 'C'] as const) {
    const relay = await createRelay({
      draft,
      sourceSnapshot,
      runDir: join(directory, 'reference-' + arm),
      condition: arm === 'B' ? 'mcp-generic' : 'mcp-rai',
      deadlineMs: limits.deadlineMs,
      template: limits.template,
      inputFileHashes: {
        draft: bundle.inputs.draft.sha256,
        sourceSnapshot: bundle.inputs.snapshot.sha256,
      },
    });
    try {
      const { catalog, actionSchema } = relay.bootstrap;
      const path = prefix + '/reference-' + arm + '-bootstrap.json';
      await writeFile(
        join(worktree, path),
        JSON.stringify(relay.bootstrap) + '\n',
        { flag: 'wx' },
      );
      frames.push({
        arm,
        ...(await pinExact(worktree, path)),
        catalog: jsonHash(catalog),
        actionSchema: jsonHash(actionSchema),
      });
    } finally {
      await relay.close('candidate-reference');
    }
  }
  const [b, c] = frames;
  if (!b || !c || b.catalog !== c.catalog || b.actionSchema !== c.actionSchema)
    throw new Error('CANDIDATE_TOOL_PIN_MISMATCH');
  for (const [arm, text] of Object.entries(assemblies)) {
    await writeFile(join(directory, 'instructions-' + arm + '.txt'), text, {
      flag: 'wx',
    });
  }
  const candidate = {
    kind: 'citation-review-development-candidate@1',
    measuredFreezeCleared: false,
    environment,
    developmentPlan,
    limits,
    capture: DUAL_COPY_ROUTE,
    settings: {
      temporaryChat: true,
      reasoningEffort: 'Medium',
      personalization: 'off',
      web: 'off',
      research: 'off',
    },
    reviewerInputs: bundle.inputs,
    armAAttachments: bundle.attachments,
    armAManifest: await pinExact(worktree, prefix + '/arm-a/manifest.json'),
    ...configuration,
    selection: await pinLf(worktree, selectionPath),
    tools: {
      previous: referenceToolHashes,
      effective: { catalog: b.catalog, actionSchema: b.actionSchema },
      referenceFrames: frames,
    },
    pending: [
      'confirmed visible settings',
      'route and actual-session preflight receipts',
      'upload authorization',
      'scoring agreement and adjudication',
      'tool approval',
      'evaluator packet verification and measured freeze',
    ],
  };
  await writeJson(join(directory, 'candidate.json'), candidate);
  return { path: prefix + '/candidate.json', candidate };
}

if (isCli(import.meta.url)) {
  const [reviewerDirectory, id, ...extra] = process.argv.slice(2);
  try {
    if (!reviewerDirectory || !id || extra.length)
      throw new Error(
        'USAGE: prepare-development.ts <paper-01-reviewer-directory> <new-id>',
      );
    const { path, candidate } = await prepareDevelopment(reviewerDirectory, id);
    console.log(
      JSON.stringify(
        {
          path,
          commit: candidate.environment.commit,
          tools: candidate.tools.effective,
          files: candidate.armAAttachments.length,
          sizes: candidate.armAAttachments.map(({ bytes }) => bytes),
          measuredFreezeCleared: false,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    const message = (error as Error).message;
    console.error(
      'FAIL',
      /^[A-Z_]+(?:\s|$)/u.test(message)
        ? message.split('\n')[0]
        : 'CANDIDATE_INPUT_OR_BUILD_ERROR',
    );
    process.exitCode = 1;
  }
}
