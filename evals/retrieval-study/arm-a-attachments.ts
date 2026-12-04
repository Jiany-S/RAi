import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELAY_LIMITS } from '../../scripts/citation-review-relay.js';
import { draftInput } from '../../src/review-ui/contracts.js';
import {
  ABSTRACT_ACCESS_LIMITATION,
  SOURCE_CATALOG_LIMITATIONS,
} from '../../src/review-ui/source-review.js';
import {
  createSnapshotSourceAccess,
  SOURCE_SNAPSHOT_LIMITS,
} from '../../src/review-ui/source-snapshot.js';
import { decode, receipt } from './capture.js';
import { pinExact, pinMatches, safeFile, safePath } from './study-pins.js';

type Inputs = { draft: string; inventory: string; snapshot: string };
const inputFiles = {
  draft: 'draft.json',
  inventory: 'paragraph-inventory.json',
  snapshot: 'source-snapshot.json',
};
const inventoryBytes = 4_000_000;
const jsonBytes = (value: unknown) =>
  Buffer.from(JSON.stringify(value, null, 2) + '\n');

async function readInputs(paths: Inputs) {
  async function read(path: string, limit: number) {
    const info = await lstat(path);
    if (!info.isFile() || info.size > limit)
      throw new Error('ARM_A_INVALID_INPUT_FILE');
    const bytes = await readFile(path);
    if (bytes.length > limit) throw new Error('ARM_A_INVALID_INPUT_FILE');
    return bytes;
  }
  return {
    draft: await read(paths.draft, RELAY_LIMITS.draftBytes),
    inventory: await read(paths.inventory, inventoryBytes),
    snapshot: await read(paths.snapshot, RELAY_LIMITS.snapshotBytes),
  };
}

function buildAttachments(inputs: Awaited<ReturnType<typeof readInputs>>) {
  const draft = draftInput.safeParse(JSON.parse(decode(inputs.draft)));
  if (!draft.success) throw new Error('ARM_A_INVALID_DRAFT');
  const filenames = Object.keys(draft.data.sources).sort();
  const directories = new Map<string, string>();
  const files = new Set(filenames.map((file) => file.toLowerCase()));
  if (files.size !== filenames.length)
    throw new Error('ARM_A_INVALID_DRAFT_PATH');
  const sections = filenames.map((file) => {
    if (!safePath.safeParse(file).success)
      throw new Error('ARM_A_INVALID_DRAFT_PATH');
    const parts = file.split('/');
    for (const [index, part] of parts.entries()) {
      if (/\.$|^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu.test(part))
        throw new Error('ARM_A_INVALID_DRAFT_PATH');
      if (index === parts.length - 1) break;
      const directory = parts.slice(0, index + 1).join('/');
      const key = directory.toLowerCase();
      if (
        files.has(key) ||
        (directories.has(key) && directories.get(key) !== directory)
      )
        throw new Error('ARM_A_INVALID_DRAFT_PATH');
      directories.set(key, directory);
    }
    const text = draft.data.sources[file]!;
    const bytes = Buffer.from(text);
    if (decode(bytes) !== text || text.includes('\0'))
      throw new Error('ARM_A_INVALID_DRAFT_TEXT');
    return [
      Buffer.from(
        'FILE ' + JSON.stringify({ path: file, bytes: bytes.length }) + '\n',
      ),
      bytes,
      Buffer.from('\n'),
    ];
  });
  const draftBytes = Buffer.concat([
    Buffer.from(
      "Report the path from the FILE header as file, never combined-draft.txt, and count offsets from the start of that file's content in UTF-16 code units.\n\nCITATION-REVIEW-DRAFT 2\n",
    ),
    Buffer.from('ROOT ' + JSON.stringify(draft.data.root ?? null) + '\n'),
    ...sections.flat(),
  ]);
  const access = createSnapshotSourceAccess(
    JSON.parse(decode(inputs.snapshot)),
  );
  const payload = [
    { path: 'combined-draft.txt', bytes: draftBytes },
    { path: inputFiles.inventory, bytes: inputs.inventory },
    {
      path: 'source-corpus.json',
      bytes: jsonBytes({
        kind: 'citation-review-arm-a-source-corpus@1',
        snapshot: {
          mode: access.mode,
          limitations: access.limitations,
          lookupLimits: SOURCE_SNAPSHOT_LIMITS,
          records: access.metadataRecords,
        },
        catalog: access.corpus.metadata(),
        catalogLimitations: SOURCE_CATALOG_LIMITATIONS,
        limitations: [
          'supplied-corpus-only-no-external-url-fetch-or-live-discovery',
          'read-offsets-utf16-and-reference-offsets-unit-local',
          'search-result-limit-applies-when-more-hits-are-ranked',
          'no-lexical-hit-is-not-source-wide-absence',
          'metadata-lookup-over-result-cap-is-unreachable',
          'inspect-uses-only-authorized-excerpts-or-available-metadata',
          'excerpt-silence-is-not-contradiction',
          'host-judgment-required',
        ],
        units: access.corpus.exportUnits().map((unit) => ({
          ...unit,
          limitations:
            unit.kind === 'abstract'
              ? [...unit.limitations, ABSTRACT_ACCESS_LIMITATION]
              : unit.limitations,
        })),
      }),
    },
  ];
  const manifest = {
    kind: 'citation-review-arm-a-attachments@2',
    draftRoot: draft.data.root ?? null,
    inputs: {
      draft: receipt(inputs.draft),
      inventory: receipt(inputs.inventory),
      snapshot: receipt(inputs.snapshot),
    },
    attachments: payload.map(({ path, bytes }) => ({
      path,
      ...receipt(bytes),
    })),
  };
  return { manifest, payload };
}

export async function readReviewerInputs(reviewerDirectory: string) {
  const directory = await realpath(reviewerDirectory);
  return readInputs({
    draft: join(directory, inputFiles.draft),
    inventory: join(directory, inputFiles.inventory),
    snapshot: join(directory, inputFiles.snapshot),
  });
}

export async function writeArmAAttachments(
  reviewerDirectory: string,
  out: string,
) {
  return writeArmAAttachmentsFromInputs(
    await readReviewerInputs(reviewerDirectory),
    out,
  );
}

export async function writeArmAAttachmentsFromInputs(
  inputs: Awaited<ReturnType<typeof readReviewerInputs>>,
  out: string,
) {
  const { manifest, payload } = buildAttachments(inputs);
  await mkdir(out);
  for (const { path, bytes } of payload) {
    const destination = join(out, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes, { flag: 'wx' });
  }
  await writeFile(join(out, 'manifest.json'), jsonBytes(manifest), {
    flag: 'wx',
  });
  return manifest;
}

export async function verifyArmAAttachments(
  root: string,
  path: string,
  input: Inputs,
) {
  const expected = buildAttachments(
    await readInputs({
      draft: await safeFile(root, input.draft),
      inventory: await safeFile(root, input.inventory),
      snapshot: await safeFile(root, input.snapshot),
    }),
  ).manifest;
  const same = async (file: string, wanted: ReturnType<typeof receipt>) => {
    const actual = await pinExact(root, file).catch(() => undefined);
    if (!actual || !pinMatches(actual, { path: file, ...wanted }))
      throw new Error('ARM_A_ATTACHMENT_DRIFT');
    return actual;
  };
  const manifest = await same(path, receipt(jsonBytes(expected)));
  const files = await Promise.all(
    expected.attachments.map((item) =>
      same(posix.join(posix.dirname(path), item.path), item),
    ),
  );
  return { manifest, files };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [reviewerDirectory, out, ...extra] = process.argv.slice(2);
  try {
    if (!reviewerDirectory || !out || extra.length)
      throw new Error('INVALID_ARGUMENTS');
    const manifest = await writeArmAAttachments(reviewerDirectory, out);
    const sizes = manifest.attachments.map(({ bytes }) => bytes);
    console.log(
      JSON.stringify({
        files: sizes.length,
        bytes: sizes.reduce((sum, size) => sum + size, 0),
        sizes,
        status: 'PASS',
      }),
    );
  } catch {
    console.log('FAIL');
    process.exitCode = 1;
  }
}
