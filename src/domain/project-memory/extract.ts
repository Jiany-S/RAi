import { createHash, randomUUID } from 'node:crypto';
import {
  selectedDocumentSchema,
  type FactProposal,
  type SelectedDocument,
} from './contracts.js';

export const hashMemory = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export function extractFacts(
  document: SelectedDocument,
  version: number,
  now: string,
): FactProposal[] {
  const doc = selectedDocumentSchema.parse(document);
  const result: FactProposal[] = [],
    seen = new Set<string>();
  let field: FactProposal['field'] | undefined;
  const fields: Record<string, FactProposal['field']> = {
    aim: 'aims',
    aims: 'aims',
    method: 'methods',
    methods: 'methods',
    keyword: 'keywords',
    keywords: 'keywords',
    context: 'context',
  };
  const lines = doc.content.split(/\r?\n/);
  for (let index = 0; index < lines.length && result.length < 30; index++) {
    const line = lines[index]!.trim();
    const heading =
      /^(?:#{1,6}\s+)?(aims?|methods?|keywords?|context)\s*:\s*(.*)$/i.exec(
        line,
      ) ??
      /^#{1,6}\s+(aims?|methods?|keywords?|context)\s*$/i.exec(line) ??
      /^\\(?:sub)?section\{(aims?|methods?|keywords?|context)\}\s*$/i.exec(
        line,
      );
    let text: string;
    if (heading) {
      field = fields[heading[1]!.toLowerCase()];
      text = heading[2]?.trim() ?? '';
    } else {
      if (/^#{1,6}\s|^\\(?:sub)?section\{/.test(line)) field = undefined;
      text = line.replace(/^(?:[-*+]\s+|\d+[.)]\s+|\\item\s+)/, '');
    }
    if (!field || !text || text.length > (field === 'keywords' ? 100 : 4000))
      continue;
    const fingerprint = hashMemory(
      JSON.stringify([
        doc.projectId,
        doc.id,
        doc.revision,
        doc.epoch,
        doc.contentHash,
        field,
        text.normalize('NFC'),
      ]),
    );
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    result.push({
      id: randomUUID(),
      ownerId: doc.ownerId,
      projectId: doc.projectId,
      documentId: doc.id,
      sourceRevision: doc.revision,
      sourceEpoch: doc.epoch,
      contentHash: doc.contentHash,
      fingerprint,
      field,
      text,
      classification: 'source',
      source: {
        kind: 'document',
        reference: `document:${doc.id}@${doc.revision}`,
        recordedAt: doc.observedAt,
        locator: `L${index + 1}`,
      },
      extractorVersion: 'structured-text@1',
      modelVersion: null,
      expectedProjectVersion: version,
      state: 'proposed',
      createdAt: now,
      reviewedAt: null,
    });
  }
  return result;
}
