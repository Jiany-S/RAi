import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DUAL_COPY_ROUTE } from './dual-copy-capture.js';
import { digest, name, safePath } from './study-pins.js';

export const limits = {
  responses: 10,
  calls: 60,
  requestsPerResponse: 6,
  deadlineMs: 3600000,
  template: {
    id: 'study-latex-cite@1',
    citationCommand: 'cite',
    punctuation: 'before',
    required: ['authors', 'year'],
  },
  batchParagraphs: 20,
  batchBytes: 40000,
} as const;
export const developmentPlan = {
  familyId: 'paper-01',
  slots: [1, 2, 3],
  gatesDueUtc: '2026-12-03T13:00:00Z',
  validation: 'NOT RUN',
} as const;

export const armOrder = [
  ['A', 'B', 'C'],
  ['B', 'C', 'A'],
  ['C', 'A', 'B'],
] as const;
export const referenceToolHashes = {
  catalog: 'cb7a9cd6f4a9e78328941a7a8e5f0ddb036ffe0506c589ea34234de68473609f',
  actionSchema:
    '9b56dffd5d42bb51fafbd47100bfff6ee9e8f490322570e436ac68938d99a1a9',
} as const;
const prompts = 'evals/prompts/citation-review-retrieval-v1/';
const skill = 'plugins/rai-citation-review/skills/review-citations/';
const b = [prompts + 'common.md', prompts + 'mcp-generic.md'];
export const instructionParts = {
  A: [prompts + 'common.md', prompts + 'raw-generic.md'],
  B: b,
  C: [
    ...b,
    prompts + 'mcp-rai.md',
    ...[
      'SKILL.md',
      'references/policy.md',
      'references/tools.md',
      'references/source-review.md',
    ].map((file) => skill + file),
  ],
};
export const selectionPath =
  'evals/manifests/citation-review-retrieval-selection-v1.json';
export const protocolPaths = {
  protocol: 'docs/citation-review-retrieval-study.md',
  amendments: 'docs/citation-review-retrieval-run-amendments.md',
  assemblyRecipe: prompts + 'README.md',
};
export const rulePaths = [
  'docs/retrieval-study/RUNBOOK.md',
  'docs/retrieval-study/DUAL-COPY-CAPTURE-PROTOTYPE.md',
  'docs/retrieval-study/REHEARSAL-AND-FREEZE.md',
  'docs/retrieval-study/REAL-SESSION-CHECK.md',
  'docs/retrieval-study/PROPOSED-CLIPBOARD-AMENDMENT.md',
  'docs/retrieval-study/OBSERVATIONS.md',
  'docs/retrieval-study/SCORING.md',
  'docs/retrieval-study/run-pack/README.md',
  'docs/retrieval-study/run-pack/RECORD-TEMPLATES.md',
  ...[
    '01-paper-01-a',
    '02-paper-01-b',
    '03-paper-01-c',
    '04-paper-02-b',
    '05-paper-02-c',
    '06-paper-02-a',
    '07-paper-03-c',
    '08-paper-03-a',
    '09-paper-03-b',
  ].map((sheet) => 'docs/retrieval-study/run-pack/' + sheet + '.md'),
  'evals/benchmarks/citation-review/score.ts',
  'evals/benchmarks/citation-review/schema.ts',
];
export const recipeSchema = z.strictObject({
  mode: z.enum(['rehearsal', 'measured']),
  scope: z.literal('development-only').optional(),
  settings: z.strictObject({
    model: z.string().min(1),
    visibleMode: z.string().min(1),
    reasoningEffort: z.string().min(1),
    temporaryChat: z.boolean(),
    personalization: z.enum(['off', 'unknown']),
    web: z.enum(['off', 'unknown']),
    research: z.enum(['off', 'unknown']),
  }),
  routes: z.strictObject({
    capture: z.enum([
      'undecided',
      'native-exact',
      'clipboard-exact',
      'clipboard-crlf-approved',
      DUAL_COPY_ROUTE,
    ]),
    delivery: z.enum(['undecided', 'paste', 'attach']),
    captureEvidence: safePath.optional(),
    captureApproval: safePath.optional(),
    deliveryEvidence: safePath.optional(),
    uploadAuthorization: safePath.optional(),
  }),
  scoring: z.strictObject({
    status: z.enum(['unagreed', 'agreed']),
    agreement: safePath.optional(),
  }),
  families: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9][a-z0-9.-]+$/iu),
        draft: safePath,
        inventory: safePath,
        snapshot: safePath,
        armAManifest: safePath.optional(),
      }),
    )
    .min(1)
    .max(3),
  attempts: z
    .array(
      z.strictObject({
        id: name,
        familyId: z.string(),
        arm: z.enum(['A', 'B', 'C']),
      }),
    )
    .min(1)
    .max(9),
  toolFrames: z
    .array(
      z.strictObject({
        familyId: z.string(),
        arm: z.enum(['B', 'C']),
        path: safePath,
      }),
    )
    .min(1)
    .max(6),
  replies: z.array(safePath).default([]),
  scoringInputs: z.strictObject({
    targets: safePath,
    citedPairs: safePath,
    operatorPlan: safePath,
    adjudication: safePath.optional(),
  }),
  toolApproval: z
    .strictObject({ catalog: digest, actionSchema: digest, record: safePath })
    .optional(),
  packetRoot: safePath.optional(),
});
export type Recipe = z.infer<typeof recipeSchema>;

export type StudyEnvironment = {
  commit: string;
  dirty: boolean;
  runtime: {
    node: string;
    python: string;
    pypdf: string;
    platform: string;
    arch: string;
  };
};

export function studyEnvironment(root: string): StudyEnvironment {
  const git = (args: string[]) =>
    execFileSync('git', ['--no-optional-locks', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
  const commit = git(['rev-parse', 'HEAD']);
  if (!digest.safeParse(commit).success && !/^[a-f0-9]{40}$/u.test(commit))
    throw new Error('INVALID_HEAD');
  const versions = execFileSync(
    'python',
    [
      '-B',
      '-c',
      'import platform; from importlib.metadata import version; print(platform.python_version()); print(version("pypdf"))',
    ],
    { cwd: root, encoding: 'utf8' },
  )
    .trim()
    .split(/\r?\n/u);
  if (versions.length !== 2) throw new Error('INVALID_PYTHON_RUNTIME');
  return {
    commit,
    dirty: !!git(['status', '--porcelain', '--untracked-files=all']),
    runtime: {
      node: process.version,
      python: versions[0]!,
      pypdf: versions[1]!,
      platform: process.platform,
      arch: process.arch,
    },
  };
}

export const isCli = (url: string) => process.argv[1] === fileURLToPath(url);
