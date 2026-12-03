import { expect, it } from 'vitest';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../../src/review-ui/demo.js';
import { startCitationReviewPanel } from '../../src/review-ui/server.js';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';
import { sourceProposalZip } from '../../src/review-ui/source-proposal-zip.js';

it('keeps distinct source files with the same basename in one archive', async () => {
  const source = {
    'intro/section.tex': 'Introduction edit.',
    'methods/section.tex': 'Methods edit.',
    'refs.bib': '@misc{reference,title={A work}}',
  };
  const archive = await readManualProjectZip(sourceProposalZip(source));
  expect(archive.files.map(({ path }) => path)).toEqual(Object.keys(source));
});

it('serves a runnable panel and exports only explicitly accepted, revision-bound source proposals', async () => {
  const sessions = createSyntheticDemoSessions(),
    ref = await seedSyntheticDemo(sessions);
  const panel = await startCitationReviewPanel(sessions);
  try {
    const home = await fetch(panel.origin);
    const cookie = home.headers.get('set-cookie')!.split(';')[0]!;
    expect(home.headers.get('content-security-policy')).toContain(
      "frame-ancestors 'none'",
    );
    const html = await home.text();
    expect(html).toContain('id="coverage-meter"');
    expect(html).toContain('id="accepted-count"');
    expect(html).toContain('id="host-assessment"');
    const bootstrap = (await (
      await fetch(panel.origin + '/api/bootstrap', {
        headers: { Cookie: cookie },
      })
    ).json()) as { csrf: string; mcpEnabled: boolean };
    expect(bootstrap.mcpEnabled).toBe(false);
    async function post(path: string, body: unknown) {
      const response = await fetch(panel.origin + '/api/' + path, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: panel.origin,
          'X-RAi-CSRF': bootstrap.csrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      return {
        response,
        data: (await response.json()) as {
          status: string;
          code?: string;
          result: ReturnType<typeof sessions.export>;
        },
      };
    }
    const initial = await post('export', ref);
    expect(initial.data.result.proposedSources).toEqual(
      initial.data.result.draft.sources,
    );
    const rawSource = sessions.draft(ref).sources['main.tex']!;
    const reader = await post('reading', ref);
    const reading = reader.data.result as unknown as Record<string, string>;
    expect(reading['main.tex']).toHaveLength(rawSource.length);
    expect(reading['main.tex']).not.toContain('\\documentclass');
    const { start, end, claim } = sessions.report(ref).findings[0]!.gap;
    expect(reading['main.tex']!.slice(start, end)).toBe(claim);
    const report = sessions.report(ref),
      preview = report.previews[0]!;
    const decision = {
      ...ref,
      generation: report.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    };
    const forged = await post('decision', { ...decision, humanApproved: true });
    expect(forged.data.code).toBe('INVALID_INPUT');
    const accepted = await post('decision', decision);
    expect(accepted.response.status).toBe(200);
    const result = await post('export', ref);
    expect(result.data.result.proposedSources['main.tex']).toContain(
      '\\cite{synthetic}',
    );
    expect(result.data.result.draft.sources['main.tex']).not.toContain(
      '\\cite{synthetic}',
    );
    expect(result.data.result.report.resolution).toMatchObject({
      accepted: 1,
      unresolved: 0,
    });
    const download = await fetch(panel.origin + '/api/source-download', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: panel.origin,
        'X-RAi-CSRF': bootstrap.csrf,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(ref),
    });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/zip');
    const downloaded = await readManualProjectZip(
      new Uint8Array(await download.arrayBuffer()),
    );
    expect(downloaded.files.map(({ path }) => path).sort()).toEqual(
      Object.entries(result.data.result.proposedSources)
        .filter(
          ([path, text]) => result.data.result.draft.sources[path] !== text,
        )
        .map(([path]) => path)
        .sort(),
    );
    expect(JSON.stringify(result.data)).not.toContain(bootstrap.csrf);
    const applied = await post('apply-accepted', {
      ...ref,
      generation: report.generation,
    });
    expect(applied.response.status).toBe(200);
    const appliedReport = applied.data.result as unknown as ReturnType<
      typeof sessions.report
    >;
    expect(appliedReport.revision).not.toBe(ref.revision);
    expect(appliedReport.coverage).toMatchObject({
      status: 'partial',
      assessed: 0,
      remaining: 1,
    });
    expect(appliedReport.staleDecisions).toHaveLength(1);
    expect(appliedReport.previews).toEqual([]);
    expect(sessions.report({ sessionId: ref.sessionId }).revision).toBe(
      appliedReport.revision,
    );
    const nextRef = {
      sessionId: ref.sessionId,
      revision: appliedReport.revision,
    };
    expect(sessions.draft(nextRef).sources['main.tex']).toContain(
      '\\cite{synthetic}',
    );
    const batch = sessions.nextBatch(nextRef)!;
    expect(batch.paragraphs[0]!.citationKeys).toContain('synthetic');
    const oldApply = await post('apply-accepted', {
      ...ref,
      generation: report.generation,
    });
    expect(oldApply.response.status).toBe(409);
    const oldDraft = sessions.draft(nextRef);
    const edited = await post('edit', {
      ...nextRef,
      generation: appliedReport.generation,
      draft: {
        ...oldDraft,
        sources: {
          ...oldDraft.sources,
          'main.tex': oldDraft.sources['main.tex'] + '\nA new paragraph.',
        },
      },
    });
    expect(edited.response.status).toBe(200);
    const stale = await post('decision', decision);
    expect(stale.response.status).toBe(409);
    expect(stale.data.code).toBe('STALE_REVISION');
    const changed = sessions.report({ sessionId: ref.sessionId });
    const second = sessions.open({
      ...oldDraft,
      sources: { ...oldDraft.sources, 'unused.tex': 'An unreferenced file.' },
    });
    const target = { sessionId: changed.sessionId, revision: changed.revision };
    const staleDelete = await post('delete-draft', {
      ...target,
      generation: appliedReport.generation,
    });
    expect(staleDelete.data.code).toBe('STALE_PROPOSAL');
    const deleted = await post('delete-draft', {
      ...target,
      generation: changed.generation,
    });
    expect(deleted.data.result).toEqual({ deleted: true });
    expect((await post('report', target)).data.code).toBe('SESSION_NOT_FOUND');
    expect(sessions.list().map((draft) => draft.sessionId)).toEqual([
      second.sessionId,
    ]);
    const fileRef = {
      sessionId: second.sessionId,
      revision: second.revision,
      generation: second.generation,
    };
    expect(
      (await post('change-file', { ...fileRef, file: 'refs.bib' })).data.code,
    ).toBe('FILE_REFERENCED');
    expect(
      (await post('change-file', { ...fileRef, file: 'main.tex' })).data.code,
    ).toBe('ROOT_FILE_REQUIRED');
    const rename = await post('change-file', {
      ...fileRef,
      file: 'main.tex',
      name: 'paper.tex',
    });
    expect(rename.response.status).toBe(200);
    const renamed = sessions.report({ sessionId: second.sessionId });
    expect(renamed.revision).not.toBe(second.revision);
    expect(sessions.listForPanel()[0]).toMatchObject({
      root: 'paper.tex',
      files: expect.arrayContaining(['paper.tex', 'refs.bib']),
    });
    const removedFile = await post('change-file', {
      sessionId: renamed.sessionId,
      revision: renamed.revision,
      generation: renamed.generation,
      file: 'unused.tex',
    });
    expect(removedFile.response.status).toBe(200);
    expect(sessions.listForPanel()[0]?.files).not.toContain('unused.tex');
    const javascript = await (await fetch(panel.origin + '/panel.js')).text();
    expect(javascript).toContain('textContent');
    expect(javascript).not.toMatch(/innerHTML|document\.write|eval\(/);
    expect(await (await fetch(panel.origin + '/panel.css')).text()).toContain(
      '@media',
    );
  } finally {
    await panel.close();
    sessions.close();
  }
});

it('rejects a source independently of paragraph coverage and gap resolution', async () => {
  const sessions = createSyntheticDemoSessions(),
    ref = await seedSyntheticDemo(sessions);
  try {
    const preview = sessions.report(ref).previews[0]!;
    const report = sessions.decide({
      ...ref,
      generation: sessions.report(ref).generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      action: 'reject',
    });
    expect(report.coverage.status).toBe('complete');
    expect(report.resolution).toEqual({
      accepted: 0,
      rejected: 1,
      unresolved: 1,
    });
    expect(report.unresolvedFindings).toHaveLength(1);
    expect(() =>
      sessions.previewCitation({
        ...ref,
        claimId: preview.claimId,
        evidenceId: preview.evidenceId,
        templateId: preview.template,
      }),
    ).toThrow('PREVIOUSLY_REJECTED');
    expect(sessions.export(ref).proposedSources).toEqual(
      sessions.draft(ref).sources,
    );
  } finally {
    sessions.close();
  }
});
