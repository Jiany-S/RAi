import { expect, it } from 'vitest';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../../src/review-ui/demo.js';
import { parse } from '../../src/references/bibtex/index.js';
import { runCitationReview } from '../../src/mcp/citation-review-main.js';

it('keeps a new bibliography empty until the separate operator accepts the inspected proposal', async () => {
  const sessions = createSyntheticDemoSessions();
  try {
    const ref = await seedSyntheticDemo(sessions, { emptyBibliography: true });
    const before = sessions.export(ref);
    expect(before.draft.sources['refs.bib']).toBe('');
    expect(before.proposedSources['refs.bib']).toBe('');
    expect(before.report.coverage.status).toBe('complete');
    const preview = before.report.previews[0]!;
    expect(preview.edits.map((edit) => edit.file).sort()).toEqual([
      'main.tex',
      'refs.bib',
    ]);
    sessions.decide({
      ...ref,
      generation: before.report.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    });
    const reviewed = sessions.export(ref);
    const bibliography = parse(reviewed.proposedSources['refs.bib']!);
    expect(bibliography.ok).toBe(true);
    if (!bibliography.ok) throw new Error('EXPECTED_VALID_BIBLIOGRAPHY');
    expect(bibliography.document.entries.map((entry) => entry.key)).toEqual([
      preview.key,
    ]);
    expect(reviewed.proposedSources['main.tex']).toContain(
      '\\cite{' + preview.key + '}',
    );
    expect(reviewed.draft.sources['refs.bib']).toBe('');
  } finally {
    sessions.close();
  }
});

it('rejects mixing the uncited offline fixture with network or source-snapshot modes before reading files', async () => {
  await expect(
    runCitationReview(['--uncited-fixture', '--live']),
  ).rejects.toThrow('CONFLICTING_ARGUMENTS');
  await expect(
    runCitationReview(['--uncited-fixture', '--source-snapshot=NOT_OPENED']),
  ).rejects.toThrow('CONFLICTING_ARGUMENTS');
});
