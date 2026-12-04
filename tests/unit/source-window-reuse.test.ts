import { expect, it, vi } from 'vitest';
import { createCorpusEvidencePort } from '../../src/review-ui/corpus-evidence.js';
import { createSnapshotSourceAccess } from '../../src/review-ui/source-snapshot.js';
import { draftRevision } from '../../src/references/audit/scan.js';
import type { Gap } from '../../src/references/audit/scan.js';

it('uses only the exact retained evidence window and skips the corpus search', async () => {
  const claim = 'The fixture supports prioritized updates.';
  const remainder = ' Later text is outside the inspected range.';
  const sourceText =
    'Context outside the received window. ' + claim + remainder;
  const work = 'arxiv:2401.01234v1';
  const access = createSnapshotSourceAccess({
    schemaVersion: 'rai-source-snapshot@1',
    documents: [
      {
        sourceId: 'fixture',
        work,
        authorization: 'operator-selected',
        kind: 'source-text',
        text: sourceText,
      },
    ],
    records: [
      {
        title: 'Fixture Update Mechanisms',
        authors: ['Demo, Alex'],
        year: 2024,
        venue: 'Synthetic proceedings',
        type: 'article',
        doi: null,
        arxivId: '2401.01234v1',
        version: 1,
        source: 'arxiv',
        sourceUrl: 'https://arxiv.org/abs/2401.01234v1',
        retrievedAt: '2026-12-03T00:00:00Z',
      },
    ],
  });
  const start = sourceText.indexOf(claim);
  const window = access.corpus.read({
    sourceId: 'fixture',
    start,
    maxBytes: Buffer.byteLength(claim),
  }).window!;
  const search = vi.spyOn(access.corpus, 'search');
  const selectedWindow = vi.fn(() => window);
  const draft = { root: 'main.tex', sources: { 'main.tex': claim } };
  const gap: Gap = {
    revision: draftRevision(draft),
    id: 'a'.repeat(64),
    file: 'main.tex',
    line: 1,
    column: 1,
    start: 0,
    end: claim.length,
    claim,
    kind: 'uncited-claim',
    reason: 'Fixture proposal.',
    ambiguous: false,
    citationKeys: [],
    contextHash: 'b'.repeat(64),
  };
  const selectionId = 'c'.repeat(64);
  const generation = 'd'.repeat(32);
  const signal = AbortSignal.timeout(1000);
  const selected = await createCorpusEvidencePort({
    ...access,
    selectedWindow,
  }).prepare(draft, gap, { selectionId }, signal, generation);
  expect(selectedWindow).toHaveBeenCalledExactlyOnceWith({
    generation,
    revision: gap.revision,
    selectionId,
  });
  expect(search).not.toHaveBeenCalled();
  expect(selected.candidates).toHaveLength(1);
  expect(selected.candidates[0]).toMatchObject({
    inspectedText: claim,
    inspectedWork: work,
    support: 'not-assessed',
    passage: {
      text: claim,
      locator:
        'Source fixture sha256 ' +
        window.sourceTextSha256 +
        ' UTF16 ' +
        start +
        ':' +
        (start + claim.length),
    },
  });
  await expect(
    createCorpusEvidencePort(access).prepare(
      draft,
      gap,
      { selectionId },
      signal,
      generation,
    ),
  ).rejects.toThrow('INVALID_INPUT');
  expect(search).not.toHaveBeenCalled();
});
