import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import {
  candidatesView,
  contextBytes,
  exportView,
  listNames,
  reportView,
} from '../../evals/agents/citation-review-views.js';
import {
  syntheticPaper,
  syntheticPaperShapes,
} from '../../evals/fixtures/synthetic-paper.js';
import { runCapacityRehearsal } from '../../evals/runners/citation-review-capacity.js';

// Offline only: scripted driver, fake OpenRouter transport, no inference/cost.
describe('whole-paper context capacity (synthetic, offline)', () => {
  it('builds deterministic papers of conference and journal size', () => {
    const conference = syntheticPaper('conference'),
      journal = syntheticPaper('journal');
    expect(syntheticPaper('conference').stats.sha256).toBe(
      conference.stats.sha256,
    );
    expect(conference.stats.sourceBytes).toBeGreaterThan(45_000);
    expect(journal.stats.sourceBytes).toBeGreaterThan(120_000);
    expect(journal.stats.files).toBe(
      syntheticPaperShapes.journal.sections.length + 2,
    );
    for (const paper of [conference, journal])
      expect(prepareCitationParagraphs(paper.draft).limitations).toEqual([]);
  });

  it('stops both instruction modes at the same paragraph under the default 24KB cap, with honest partial coverage', async () => {
    const [generic, rai] = await Promise.all([
      runCapacityRehearsal({
        shape: 'conference',
        mode: 'generic',
        profile: 'default',
      }),
      runCapacityRehearsal({
        shape: 'conference',
        mode: 'rai',
        profile: 'default',
      }),
    ]);
    for (const run of [generic, rai]) {
      expect(run.metrics).toMatchObject({
        status: 'stopped',
        reason: 'context-limit',
        coverage: { status: 'partial' },
        paidCalls: 0,
      });
      expect(run.metrics.coverage!.remaining).toBeGreaterThan(0);
      expect(Math.max(...run.details.wireBytes)).toBeLessThanOrEqual(32_000);
      expect(run.metrics.context.maxRequestBytes).toBeLessThanOrEqual(24_000);
    }
    // The longer RAi instruction costs fixed bytes, never observation room.
    expect(rai.metrics.context.fixedRequestBytes).toBeGreaterThan(
      generic.metrics.context.fixedRequestBytes + 10_000,
    );
    expect(rai.metrics.coverage).toEqual(generic.metrics.coverage);
    expect(rai.details.observations).toEqual(generic.details.observations);
  });

  it.each(['conference', 'journal'] as const)(
    'reviews a whole %s paper under an explicit 40KB profile with identical views in both modes',
    async (shape) => {
      const [generic, rai] = await Promise.all([
        runCapacityRehearsal({
          shape,
          mode: 'generic',
          profile: 'whole-paper-40k',
        }),
        runCapacityRehearsal({
          shape,
          mode: 'rai',
          profile: 'whole-paper-40k',
        }),
      ]);
      const paper = syntheticPaper(shape);
      const prepared = prepareCitationParagraphs(paper.draft);
      for (const run of [generic, rai]) {
        expect(run.metrics).toMatchObject({
          status: 'finished',
          reason: 'finished',
          coverage: { status: 'complete', remaining: 0 },
          controllerErrors: 0,
          viewErrors: 0,
        });
        expect(run.details.result.finalReportRead).toBe(true);
        // Pagination was needed to reach findings beyond the first page.
        expect(run.metrics.viewCalls).toBeGreaterThan(0);
        expect(run.metrics.evidence).toBeGreaterThan(0);
        // Every paragraph was shown exactly once, byte-for-byte.
        expect(run.details.batchTexts).toEqual(
          prepared.paragraphs.map((paragraph) => paragraph.text),
        );
        expect(run.metrics.context.maxRequestBytes).toBeLessThanOrEqual(40_000);
        expect(Math.max(...run.details.wireBytes)).toBeLessThanOrEqual(48_000);
        const calls = run.details.toolResults.map((call) => call.name);
        expect(calls).toContain('rai_review_export');
        expect(calls).toContain('rai_review_preview_citation');
        // Traces are content-free.
        expect(JSON.stringify(run.details.result.trace)).not.toContain(
          prepared.paragraphs[3]!.text.slice(0, 60),
        );
      }
      expect(rai.details.observations).toEqual(generic.details.observations);
      expect(rai.metrics.modelSteps).toBe(generic.metrics.modelSteps);
    },
  );

  it('keeps an exact server claim in every report view finding', async () => {
    const run = await runCapacityRehearsal({
      shape: 'conference',
      mode: 'rai',
      profile: 'whole-paper-40k',
    });
    const report = z
      .object({
        findings: z.array(
          z.object({
            gap: z.object({
              id: z.string(),
              file: z.string(),
              start: z.number(),
              end: z.number(),
              claim: z.string(),
            }),
          }),
        ),
      })
      .parse(run.details.result.report);
    const sources = run.details.paper.draft.sources;
    for (const { gap } of report.findings)
      expect(sources[gap.file]!.slice(gap.start, gap.end)).toBe(gap.claim);
    const view = reportView(run.details.result.report, 6_000);
    const shown = z
      .object({
        findings: z.array(z.object({ gap: z.object({ claim: z.string() }) })),
      })
      .parse(view).findings;
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.map(({ gap }) => gap.claim)).toEqual(
      report.findings.slice(0, shown.length).map(({ gap }) => gap.claim),
    );
  });
});

describe('typed citation-review views', () => {
  const finding = (index: number) => ({
    gap: {
      id: index.toString(16).padStart(64, '0'),
      revision: 'f'.repeat(64),
      file: 'main.tex',
      line: index,
      column: 1,
      start: index * 100,
      end: index * 100 + 40,
      claim: `Exact claim number ${index} with unshortened text.`.padEnd(
        40,
        '.',
      ),
      kind: 'uncited-claim',
      reason: 'Synthetic.',
      ambiguous: false,
      citationKeys: [],
      contextHash: 'c'.repeat(64),
    },
    attribution: { host: 'h', model: 'm' },
    batchId: 'b'.repeat(64),
    status: 'proposed',
  });
  const report = {
    sessionId: 'a'.repeat(32),
    revision: 'f'.repeat(64),
    coverage: { status: 'complete', assessed: 3, total: 3, remaining: 0 },
    findings: Array.from({ length: 120 }, (_, index) => finding(index)),
    unresolvedFindings: [],
    staleFindings: [],
    evidence: [],
    previews: [],
    decisions: [],
    contexts: [],
    limitations: [],
  };

  it('pages every list exactly, in order, within the byte budget', () => {
    for (const list of listNames) expect(list).toBeTypeOf('string');
    const collected: unknown[] = [];
    let offset: number | null = 0,
      pages = 0;
    while (offset !== null) {
      const view = reportView(report, 3_000, { list: 'findings', offset });
      expect(view).not.toBeNull();
      expect(contextBytes(view)).toBeLessThanOrEqual(3_000);
      const page = z
        .object({
          findings: z.array(z.unknown()),
          pages: z.object({
            findings: z.object({
              offset: z.number(),
              shown: z.number(),
              total: z.number(),
              nextOffset: z.number().nullable(),
            }),
          }),
        })
        .parse(view);
      expect(page.pages.findings).toMatchObject({ offset, total: 120 });
      expect(page.findings.length).toBeGreaterThan(0);
      collected.push(...page.findings);
      offset = page.pages.findings.nextOffset;
      pages++;
    }
    expect(pages).toBeGreaterThan(1);
    expect(
      collected.map((item) => (item as { gap: { claim: string } }).gap.claim),
    ).toEqual(report.findings.map((item) => item.gap.claim));
  });

  it('returns null rather than a shortened view when the fixed part cannot fit', () => {
    expect(reportView(report, 200)).toBeNull();
    const candidates = {
      status: 'complete',
      limitations: [],
      candidates: [
        {
          id: 'e'.repeat(64),
          claimId: 'd'.repeat(64),
          identity: 'verified',
          scope: 'abstract-only',
          support: 'not-assessed',
          inspectedText: 'Exact source text. '.repeat(200),
          limitations: [],
        },
      ],
    };
    const view = candidatesView(candidates, 2_000);
    expect(view).toMatchObject({
      complete: [],
      notShownInFull: ['e'.repeat(64)],
    });
    expect(JSON.stringify(view)).not.toContain('Exact source text.');
    expect(candidatesView(candidates, 200)).toBeNull();
    const full = candidatesView(candidates, 20_000)!;
    expect(full.complete).toEqual([
      expect.objectContaining({
        inspectedText: candidates.candidates[0]!.inspectedText,
      }),
    ]);
  });

  it('refuses a zero-progress page without shortening a 2000-character claim or 600-character reason', () => {
    const oversized = finding(0);
    oversized.gap.claim = 'x'.repeat(2_000);
    oversized.gap.reason = 'y'.repeat(600);
    const exact = { ...report, findings: [oversized] };
    expect(
      reportView(exact, 2_000, { list: 'findings', offset: 0 }),
    ).toBeNull();
    expect(reportView(exact, 2_000)).toBeNull();
    expect(oversized.gap.claim).toBe('x'.repeat(2_000));
    expect(oversized.gap.reason).toBe('y'.repeat(600));
    const full = reportView(exact, 10_000, { list: 'findings', offset: 0 });
    expect(full).toMatchObject({
      findings: [
        { gap: { claim: oversized.gap.claim, reason: oversized.gap.reason } },
      ],
      pages: { findings: { shown: 1, deferred: false, nextOffset: null } },
    });
  });

  it('marks deferred lists explicitly and advances every nonterminal page', () => {
    const mixed = {
      ...report,
      evidence: [{ id: 'e'.repeat(64), claimId: 'd'.repeat(64) }],
    };
    const first = z
      .object({
        pages: z.record(
          z.string(),
          z.object({
            offset: z.number(),
            shown: z.number(),
            total: z.number(),
            nextOffset: z.number().nullable(),
            deferred: z.boolean(),
          }),
        ),
      })
      .parse(reportView(mixed, 3_000));
    expect(first.pages.evidence).toMatchObject({
      offset: 0,
      shown: 0,
      total: 1,
      nextOffset: null,
      deferred: true,
    });
    for (const meta of Object.values(first.pages))
      if (meta.nextOffset !== null)
        expect(meta.nextOffset).toBeGreaterThan(meta.offset);
    expect(
      reportView(mixed, 3_000, { list: 'evidence', offset: 0 }),
    ).toMatchObject({
      evidence: [{ id: 'e'.repeat(64) }],
      pages: { evidence: { shown: 1, deferred: false, nextOffset: null } },
    });
    expect(
      reportView(mixed, 3_000, { list: 'findings', offset: 120 }),
    ).toMatchObject({
      findings: [],
      pages: {
        findings: { offset: 120, shown: 0, deferred: false, nextOffset: null },
      },
    });
    for (const offset of [-1, 0.5, NaN, Infinity, 121])
      expect(reportView(mixed, 3_000, { list: 'findings', offset })).toBeNull();
    expect(reportView(mixed, 3_000, { offset: 1 })).toBeNull();
  });

  it('summarizes exports by hashes without draft text', () => {
    const view = exportView({
      schemaVersion: 'rai-citation-review-export@1',
      status: 'unreviewed-proposal',
      report,
      draft: { sources: { 'main.tex': 'Private draft sentence.' } },
      proposedSources: { 'main.tex': 'Private draft sentence.~\\cite{x}' },
      limitations: [],
    });
    expect(view.files).toEqual([
      expect.objectContaining({ file: 'main.tex', changed: true }),
    ]);
    expect(JSON.stringify(view)).not.toContain('Private draft');
  });
});
