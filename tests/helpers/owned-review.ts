import { createHash, randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { extractCitationUpload } from '../../src/citation-projects/processor.js';
import type { CurrentReviewSnapshot } from '../../src/citation-projects/repository.js';
export const reviewOwner = { subject: '10000000-0000-4000-8000-000000000001' };
export const otherReviewOwner = {
  subject: '10000000-0000-4000-8000-000000000002',
};
export const sourceFiles = {
  'main.tex':
    '\\documentclass{article}\r\n\\begin{document}\r\n\\input{sections/method}\r\n\\bibliography{references}\r\n\\end{document}\r\n',
  'sections/method.tex':
    'A borrowed method improves benchmark performance.\r\n\r\nAnother external result needs attribution.\r\n',
  'references.bib':
    '@article{known, title={Known reference}, author={Researcher, A}, year={2024}}\r\n',
};
/** Accepted boundary fixture: forty long paths with complete parser warnings. */
export function warningHeavySources(): Record<string, string> {
  const root = 'r'.repeat(223) + 'main.tex';
  const children = Array.from(
    { length: 39 },
    (_, index) => String(index).padStart(2, '0') + 'x'.repeat(225) + '.tex',
  );
  const warnings =
    '\n\\input{missing}\n\\bibliography{missing}\n\\input{\\dynamic}\n';
  return {
    [root]:
      '\\documentclass{article}\n\\begin{document}\nRoot claim.\n' +
      children.map((path) => '\\input{' + path + '}').join('\n') +
      warnings +
      '\\end{document}',
    ...Object.fromEntries(
      children.map((path) => [
        path,
        'A source claim needs attribution.\n' + warnings,
      ]),
    ),
  };
}
/** Ordinary stored ZIP entries; a fixture producer, not a source parser. */
export function sourceZip(
  sources: Record<string, string | Uint8Array>,
): Buffer {
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(sources)) {
    const name = Buffer.from(path),
      data =
        typeof content === 'string'
          ? Buffer.from(content)
          : Buffer.from(content),
      crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x800, 6);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x800, 8);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += head.length + name.length + data.length;
  }
  const index = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}
/** Real source intake/extraction, with synthetic files and immutable IDs. */
export async function sourceReviewAccess(
  sources: Record<string, string> = sourceFiles,
  owner = reviewOwner,
): Promise<CurrentReviewSnapshot> {
  const archive = sourceZip(sources),
    projectId = randomUUID(),
    documentId = randomUUID(),
    snapshotId = randomUUID(),
    importId = randomUUID(),
    date = '2026-11-28T00:00:00Z';
  const snapshot = {
    id: snapshotId,
    importId,
    projectId,
    documentId,
    role: 'draft' as const,
    rawHash: createHash('sha256').update(archive).digest('hex'),
    byteLength: archive.length,
    mediaType: 'application/zip' as const,
    filename: 'source.zip',
    state: 'processing' as const,
    createdAt: date,
    derivedHash: null,
    extractorVersion: null,
    limitations: [],
  };
  const outcome = await extractCitationUpload(
    {
      snapshot,
      bytes: archive,
      claimToken: randomUUID(),
      leaseExpiresAt: date,
      receipt: {
        id: importId,
        projectId,
        documentId,
        snapshotId,
        state: 'processing',
        createdAt: date,
        updatedAt: date,
        errorCode: null,
      },
    },
    new AbortController().signal,
  );
  if (outcome.state !== 'partial')
    throw Error('UNEXPECTED_SOURCE_FIXTURE_EXTRACTION');
  return {
    project: {
      id: projectId,
      ownerId: owner.subject,
      documentId,
      title: 'Synthetic source draft',
      version: 1,
      activeSnapshotId: snapshotId,
      createdAt: date,
      updatedAt: date,
    },
    snapshot: {
      ...snapshot,
      state: 'partial',
      derivedHash: outcome.extraction.derivedHash,
      extractorVersion: outcome.extraction.extractorVersion,
      limitations: outcome.extraction.limitations,
      extraction: outcome.extraction,
    },
    archive,
  };
}
