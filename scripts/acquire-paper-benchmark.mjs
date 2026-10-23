import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(
  await readFile(
    new URL(
      '../evals/benchmarks/paper-relevance/manifest.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const args = new Set(process.argv.slice(2));
if ([...args].some((arg) => !['--verify', '--noncommercial'].includes(arg))) {
  throw new Error(
    'Usage: node scripts/acquire-paper-benchmark.mjs --noncommercial [--verify]',
  );
}
if (!args.has('--noncommercial'))
  throw new Error(
    'This dataset is CC-BY-NC-4.0; supply --noncommercial for local academic evaluation. See docs/paper-benchmark.md.',
  );
const directory = resolve(root, '.tools/paper-benchmark/upstream');
await mkdir(directory, { recursive: true });

/** Hash both original bytes and UTF-8 text with CRLF/lone CR normalized to LF. */
async function hashes(path) {
  const raw = createHash('sha256');
  const lf = createHash('sha256');
  let carry = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for await (const chunk of createReadStream(path)) {
    raw.update(chunk);
    let text = carry + decoder.decode(chunk, { stream: true });
    carry = text.endsWith('\r') ? '\r' : '';
    if (carry) text = text.slice(0, -1);
    lf.update(text.replace(/\r\n?/g, '\n'));
  }
  lf.update((carry + decoder.decode()).replace(/\r\n?/g, '\n'));
  return { sha256: raw.digest('hex'), lfSha256: lf.digest('hex') };
}

for (const file of manifest.files) {
  const target = resolve(directory, file.path);
  const local = relative(directory, target);
  if (local.startsWith('..') || isAbsolute(local))
    throw new Error('INVALID_MANIFEST_PATH');
  let exists = false;
  try {
    await stat(target);
    exists = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!exists && !args.has('--verify')) {
    await mkdir(dirname(target), { recursive: true });
    const response = await fetch(
      `${manifest.source}/resolve/${manifest.revision}/${file.path}`,
      { signal: AbortSignal.timeout(600_000) },
    );
    if (!response.ok || !response.body)
      throw new Error(`DOWNLOAD_HTTP_${response.status}`);
    let bytes = 0;
    const bound = new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        callback(
          bytes > file.bytes ? new Error('DOWNLOAD_SIZE_EXCEEDED') : null,
          chunk,
        );
      },
    });
    const temporary = `${target}.part`;
    try {
      await pipeline(
        Readable.fromWeb(response.body),
        bound,
        createWriteStream(temporary, { flags: 'wx' }),
      );
      const digest = await hashes(temporary);
      if (
        bytes !== file.bytes ||
        digest.sha256 !== file.sha256 ||
        digest.lfSha256 !== file.lfSha256
      )
        throw new Error('DOWNLOAD_HASH_MISMATCH');
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }
  const digest = await hashes(target);
  if (
    (await stat(target)).size !== file.bytes ||
    digest.sha256 !== file.sha256 ||
    digest.lfSha256 !== file.lfSha256
  )
    throw new Error(`PIN_MISMATCH: ${file.path}`);
  process.stdout.write(
    `${JSON.stringify({ file: file.path, bytes: file.bytes, ...digest, verified: true })}\n`,
  );
}
process.stdout.write(
  `${JSON.stringify({ source: manifest.source, revision: manifest.revision, license: manifest.license, attribution: manifest.attribution, directory })}\n`,
);
