import { createContext, Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { panelScript } from '../../src/review-ui/view.js';
import { createCorpusEvidencePort } from '../../src/review-ui/corpus-evidence.js';
import { createSnapshotSourceAccess } from '../../src/review-ui/source-snapshot.js';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../../src/review-ui/demo.js';

// The request is plain text built from the report; evaluate just that function in isolation.
function requestBuilder() {
  const start = panelScript.indexOf('function mcpReviewRequest(');
  const end = panelScript.indexOf('const mcpReviewDialog', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const context = createContext({ JSON });
  new Script(panelScript.slice(start, end)).runInContext(context);
  return (report: unknown, publicIndex = false) =>
    new Script('mcpReviewRequest(input, publicIndex)').runInContext(
      Object.assign(context, { input: report, publicIndex }),
    ) as string;
}

describe('Review with MCP request', () => {
  it('walks the host through search, verification, quoted support and preview', async () => {
    const sessions = createSyntheticDemoSessions();
    try {
      const ref = await seedSyntheticDemo(sessions);
      const report = sessions.report(ref);
      const build = requestBuilder();
      const request = build(
        {
          ...report,
          capabilities: { ...report.capabilities, evidence: true },
          template: { id: 'operator-latex-cite@1' },
        },
        true,
      );
      expect(request).toContain(JSON.stringify(ref));
      expect(request).toContain('"discoveryOnly":true');
      expect(request).toContain('"candidateId"');
      expect(request).toContain('only a verified record');
      expect(request).toContain('Ask me once before sending');
      expect(request).toContain('rai_review_record_evidence_assessment');
      expect(request).toContain('"abstractQuotes"');
      expect(request).toContain('templateId = "operator-latex-cite@1"');
      expect(request).toContain('public-index-budget-exhausted');
      expect(request).toContain('Do not accept or reject anything');
      // Order matters: verification comes before support and preview.
      expect(request.indexOf('"candidateId"')).toBeLessThan(
        request.indexOf('rai_review_record_evidence_assessment'),
      );
      expect(
        request.indexOf('rai_review_record_evidence_assessment'),
      ).toBeLessThan(request.indexOf('rai_review_preview_citation'));
    } finally {
      sessions.close();
    }
  });

  it('generates a search payload that the local snapshot adapter accepts', async () => {
    const sessions = createSyntheticDemoSessions();
    try {
      const ref = await seedSyntheticDemo(sessions);
      const report = sessions.report(ref);
      const request = requestBuilder()(report);
      expect(request).toContain('configured local evidence');
      expect(request).not.toMatch(
        /discoveryOnly|candidateId|public index|sourceUsage/,
      );
      expect(request).toContain('rai_review_record_evidence_assessment');
      expect(request).toContain('rai_review_preview_citation');
      const search =
        /rai_review_inspect_evidence with input (\{[^\n]+?\})/u.exec(request);
      expect(search).not.toBeNull();
      const adapter = createCorpusEvidencePort(
        createSnapshotSourceAccess({
          schemaVersion: 'rai-source-snapshot@1',
          documents: [],
          records: [],
        }),
      );
      const response = await adapter.prepare(
        sessions.draft(ref),
        report.findings[0]!.gap,
        JSON.parse(search![1]!),
        new AbortController().signal,
      );
      expect(response.limitations).toContain('source-corpus-only');
    } finally {
      sessions.close();
    }
  });

  it('stops at the support label without a template and at findings without evidence', async () => {
    const sessions = createSyntheticDemoSessions();
    try {
      const report = sessions.report(await seedSyntheticDemo(sessions));
      const build = requestBuilder();
      const noTemplate = build({
        ...report,
        capabilities: { ...report.capabilities, evidence: true },
        template: null,
      });
      expect(noTemplate).toContain('No citation template is configured');
      expect(noTemplate).not.toContain('rai_review_preview_citation');
      const noEvidence = build({
        ...report,
        capabilities: { ...report.capabilities, evidence: false },
      });
      expect(noEvidence).toContain('No evidence source is configured');
      expect(noEvidence).not.toContain('"candidateId"');
    } finally {
      sessions.close();
    }
  });
});
