import { createHash, randomUUID } from 'node:crypto';
import { extractCitationUpload } from '../../src/citation-projects/processor.js';
import type { CurrentReviewSnapshot } from '../../src/citation-projects/repository.js';
import { reviewOwner, sourceZip, sourceFiles } from './owned-review.js';
import { pdfFixture } from './document-extract.js';
import type { PreparedSource } from '../../src/chatgpt-review/preparation.js';

export const chatClaim = 'A borrowed method improves benchmark performance.';
export const chatEvidence: PreparedSource = {
  id: 'synthetic-source',
  title: 'Synthetic benchmark study',
  work: 'doi:10.0000/chat-fixture',
  text: 'In the synthetic benchmark, a borrowed method improves benchmark performance under fixed memory limits.',
  locator: {
    kind: 'web',
    url: 'https://example.invalid/synthetic-source',
    label: 'Synthetic evidence fixture',
  },
  access: 'abstract',
  identityOrigin: 'host-supplied',
  limitations: [
    'Synthetic engineering evidence; no human scientific acceptance.',
  ],
  record: {
    title: 'Synthetic benchmark study',
    authors: ['Researcher, Alex'],
    year: 2026,
    venue: 'Synthetic Fixture Journal',
    type: 'journal-article',
    doi: '10.0000/chat-fixture',
    arxivId: null,
    source: 'synthetic-fixture',
    sourceUrl: 'https://example.invalid/synthetic-source',
    retrievedAt: '2026-12-04T00:00:00Z',
  },
};
export async function chatAccess(
  format: 'pdf' | 'latex',
  files: Record<string, string | Uint8Array> = sourceFiles,
): Promise<CurrentReviewSnapshot> {
  const archive =
    format === 'pdf'
      ? pdfFixture([chatClaim, 'Our own result records runtime.'])
      : sourceZip(files);
  return chatAccessBytes(format, archive);
}
export async function chatAccessBytes(
  format: 'pdf' | 'latex',
  archive: Uint8Array,
): Promise<CurrentReviewSnapshot> {
  const projectId = randomUUID(),
    documentId = randomUUID(),
    snapshotId = randomUUID(),
    importId = randomUUID(),
    date = '2026-12-04T00:00:00Z';
  const snapshot = {
    id: snapshotId,
    importId,
    projectId,
    documentId,
    role: 'draft' as const,
    rawHash: createHash('sha256').update(archive).digest('hex'),
    byteLength: archive.byteLength,
    mediaType:
      format === 'pdf'
        ? ('application/pdf' as const)
        : ('application/zip' as const),
    filename: format === 'pdf' ? 'ordinary.pdf' : 'ordinary.zip',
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
  if (outcome.state !== 'ready' && outcome.state !== 'partial')
    throw Error('CHAT_FIXTURE_EXTRACTION_FAILED');
  return {
    sourceGeneration: 0,
    project: {
      id: projectId,
      ownerId: reviewOwner.subject,
      documentId,
      title: 'Synthetic chat review',
      version: 1,
      activeSnapshotId: snapshotId,
      createdAt: date,
      updatedAt: date,
    },
    snapshot: {
      ...snapshot,
      state: outcome.state,
      extraction: outcome.extraction,
      derivedHash: outcome.extraction.derivedHash,
      extractorVersion: outcome.extraction.extractorVersion,
      limitations: outcome.extraction.limitations,
    },
    archive,
  };
}
