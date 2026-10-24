import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const digest = (data) => createHash('sha256').update(data).digest('hex');
export async function acquireSciFact(verify = false) {
  const manifest = JSON.parse(
    await readFile(
      resolve(root, 'evals/benchmarks/scifact/manifest.json'),
      'utf8',
    ),
  );
  const directory = resolve(root, '.tools/scifact/upstream');
  await mkdir(directory, { recursive: true });
  async function file(pin, name, maxBytes = pin.bytes ?? 65536) {
    const path = resolve(directory, name);
    const check = async () => {
      const size = (await stat(path)).size;
      if (size > maxBytes) throw new Error('SCIFACT_SIZE_MISMATCH');
      const data = await readFile(path);
      if (
        (pin.bytes !== undefined && data.length !== pin.bytes) ||
        digest(data) !== pin.sha256
      )
        throw new Error('SCIFACT_HASH_MISMATCH');
      return data;
    };
    try {
      return await check();
    } catch (error) {
      if (verify) throw error;
    }
    const url = new URL(pin.url);
    if (
      url.protocol !== 'https:' ||
      ![
        'scifact.s3-us-west-2.amazonaws.com',
        'raw.githubusercontent.com',
      ].includes(url.hostname)
    )
      throw new Error('INVALID_SCIFACT_SOURCE');
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok || !response.body)
      throw new Error('SCIFACT_DOWNLOAD_UNAVAILABLE');
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > maxBytes) throw new Error('SCIFACT_SIZE_MISMATCH');
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    if (
      (pin.bytes !== undefined && data.length !== pin.bytes) ||
      digest(data) !== pin.sha256
    )
      throw new Error('SCIFACT_HASH_MISMATCH');
    await writeFile(path, data);
    return data;
  }
  await file(manifest.objects[0], 'data.tar.gz');
  await file(manifest.objects[1], 'citances.jsonl');
  await file(manifest.license, 'LICENSE.md');
  const allowed = new Set([
    'data/claims_train.jsonl',
    'data/claims_dev.jsonl',
    'data/corpus.jsonl',
  ]);
  for (const pin of manifest.members) {
    if (!allowed.has(pin.path)) throw new Error('FORBIDDEN_SCIFACT_MEMBER');
    const target = resolve(directory, pin.path.slice(5));
    let data;
    if (verify) data = await readFile(target);
    else
      data = execFileSync(
        'tar',
        ['-xOf', resolve(directory, 'data.tar.gz'), pin.path],
        { maxBuffer: 10000000 },
      );
    if (data.length !== pin.bytes || digest(data) !== pin.sha256)
      throw new Error('SCIFACT_MEMBER_HASH_MISMATCH');
    if (!verify) await writeFile(target, data);
  }
  return {
    directory,
    objects: manifest.objects.length,
    members: manifest.members.length,
    finalMembersOpened: false,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['--acquire', '--verify'].includes(args[0]))
    throw new Error(
      'Usage: node scripts/acquire-scifact.mjs --acquire | --verify',
    );
  process.stdout.write(
    JSON.stringify(await acquireSciFact(args[0] === '--verify')) + '\n',
  );
}
