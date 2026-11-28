import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import {
  CitationProjectError,
  extractionBlockSchema,
  projectIdSchema,
  snapshotMetadataSchema,
} from './contracts.js';
import type { CitationProjectService } from './service.js';

export const projectTextInputSchema = z.strictObject({
  projectId: projectIdSchema,
  snapshotId: projectIdSchema,
  blockIndex: z.int().nonnegative().default(0),
  offset: z.int().nonnegative().default(0),
  maxBytes: z.int().min(1).max(8000).default(6000),
});
export const projectTextViewSchema = z.strictObject({
  projectId: projectIdSchema,
  documentId: projectIdSchema,
  snapshotId: projectIdSchema,
  rawHash: snapshotMetadataSchema.shape.rawHash,
  derivedHash: snapshotMetadataSchema.shape.rawHash,
  extractorVersion: z.string().min(1).max(120),
  extractorConfigHash: snapshotMetadataSchema.shape.rawHash,
  role: z.literal('draft'),
  scope: z.literal('extracted_text'),
  format: z.enum(['pdf', 'source_zip']),
  state: z.enum(['ready', 'partial']),
  blockIndex: z.int().nonnegative(),
  block: extractionBlockSchema,
  start: z.int().nonnegative(),
  end: z.int().positive(),
  text: z
    .string()
    .min(1)
    .max(8000)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 8000),
  limitations: snapshotMetadataSchema.shape.limitations,
  nextCursor: z
    .strictObject({
      blockIndex: z.int().nonnegative(),
      offset: z.int().nonnegative(),
    })
    .nullable(),
});
export type ProjectTextView = z.infer<typeof projectTextViewSchema>;

function aligned(text: string, index: number) {
  return !(
    index > 0 &&
    index < text.length &&
    text.charCodeAt(index - 1) >= 0xd800 &&
    text.charCodeAt(index - 1) <= 0xdbff &&
    text.charCodeAt(index) >= 0xdc00 &&
    text.charCodeAt(index) <= 0xdfff
  );
}

/** Exact stored extraction only; one located block, never a review/semantic judgment. */
export async function readCitationProjectText(
  service: Pick<CitationProjectService, 'getSnapshot'>,
  actor: Actor,
  raw: unknown,
  signal: AbortSignal,
): Promise<ProjectTextView> {
  const parsed = projectTextInputSchema.safeParse(raw);
  if (!parsed.success) throw new CitationProjectError('INVALID_INPUT');
  const input = parsed.data;
  // Existing service validates ownership, immutable IDs, extraction hash and snapshot consistency.
  const snapshot = await service.getSnapshot(
    actor,
    input.projectId,
    input.snapshotId,
    signal,
  );
  const extraction = snapshot.extraction;
  if (
    !extraction ||
    (snapshot.state !== 'ready' && snapshot.state !== 'partial')
  )
    throw new CitationProjectError('TEXT_UNAVAILABLE');
  const block = extraction.blocks[input.blockIndex];
  if (!block || input.offset >= block.end - block.start)
    throw new CitationProjectError('INVALID_INPUT');
  if (
    !aligned(extraction.text, block.start) ||
    !aligned(extraction.text, block.end)
  )
    throw new CitationProjectError('STORAGE_UNAVAILABLE');
  const start = block.start + input.offset;
  if (!aligned(extraction.text, start))
    throw new CitationProjectError('INVALID_INPUT');
  let end = start,
    bytes = 0;
  for (const character of extraction.text.slice(start, block.end)) {
    const width = Buffer.byteLength(character, 'utf8');
    if (bytes + width > input.maxBytes) break;
    end += character.length;
    bytes += width;
  }
  // A budget smaller than the next scalar must not produce an empty/nonadvancing page.
  if (end === start) throw new CitationProjectError('INVALID_INPUT');
  return {
    projectId: snapshot.projectId,
    documentId: snapshot.documentId,
    snapshotId: snapshot.id,
    rawHash: snapshot.rawHash,
    derivedHash: extraction.derivedHash,
    extractorVersion: extraction.extractorVersion,
    extractorConfigHash: extraction.extractorConfigHash,
    role: 'draft',
    scope: 'extracted_text',
    format: extraction.format,
    state: snapshot.state,
    blockIndex: input.blockIndex,
    block: { ...block },
    start,
    end,
    text: extraction.text.slice(start, end),
    limitations: [...extraction.limitations],
    nextCursor:
      end < block.end
        ? { blockIndex: input.blockIndex, offset: end - block.start }
        : input.blockIndex + 1 < extraction.blocks.length
          ? { blockIndex: input.blockIndex + 1, offset: 0 }
          : null,
  };
}
