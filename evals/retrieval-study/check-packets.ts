import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  digest,
  pinExact,
  pinMatches,
  pinSchema,
  readStudyJson,
  safeFile,
} from './study-pins.js';
import { worktree } from './workspace.js';

export const targetStatusPath =
  'evals/manifests/citation-review-retrieval-target-status-v1.json';
const manifestSchema = z.object({
  schemaVersion: z.literal('citation-review-retrieval-target-status@1'),
  selectionSha256: digest,
  families: z
    .array(
      z.object({
        familyId: z.string().min(1),
        files: z.array(pinSchema).min(1),
      }),
    )
    .min(1),
  evaluatorOnlyArtifacts: z.record(z.string(), pinSchema),
});

export function packetManifest(input: unknown) {
  const manifest = manifestSchema.parse(input);
  const rows = [
    ...manifest.families.flatMap((family) => family.files),
    ...Object.values(manifest.evaluatorOnlyArtifacts),
  ];
  if (
    !Object.keys(manifest.evaluatorOnlyArtifacts).length ||
    new Set(rows.map((row) => row.path.toLowerCase())).size !== rows.length
  ) {
    throw new Error('INVALID_PACKET_MANIFEST');
  }
  return { ...manifest, rows };
}

export async function checkPackets(input: unknown, root: string) {
  return checkPacketPins(packetManifest(input).rows, root);
}

export async function checkPacketPins(
  rows: ReturnType<typeof packetManifest>['rows'],
  root: string,
) {
  return Promise.all(
    rows.map(async (expected) => {
      try {
        const actual = await pinExact(root, expected.path);
        return { path: expected.path, pass: pinMatches(expected, actual) };
      } catch {
        return { path: expected.path, pass: false };
      }
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [packetRoot, manifest = targetStatusPath, ...extra] =
    process.argv.slice(2);
  try {
    if (extra.length) throw new Error('INVALID_ARGUMENTS');
    const root = packetRoot ? await safeFile(worktree, packetRoot) : worktree;
    const result = await checkPackets(
      await readStudyJson(worktree, manifest),
      root,
    );
    for (const row of result) console.log(row.path, row.pass ? 'PASS' : 'FAIL');
    process.exitCode = Number(result.some((row) => !row.pass));
  } catch {
    console.error('manifest FAIL');
    process.exitCode = 2;
  }
}
