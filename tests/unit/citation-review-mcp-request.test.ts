import { createContext, Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { panelScript } from '../../src/review-ui/view.js';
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
  return (report: unknown) =>
    new Script('mcpReviewRequest(input)').runInContext(
      Object.assign(context, { input: report }),
    ) as string;
}

describe('Review with MCP request', () => {
  it('walks the host through search, verification, quoted support and preview', async () => {
    const sessions = createSyntheticDemoSessions();
    try {
      const ref = await seedSyntheticDemo(sessions);
      const report = sessions.report(ref);
      const build = requestBuilder();
      const request = build({
        ...report,
        capabilities: { ...report.capabilities, evidence: true },
        template: { id: 'operator-latex-cite@1' },
      });
      expect(request).toContain(JSON.stringify(ref));
      expect(request).toContain('"discoveryOnly":true');
      expect(request).toContain('"candidateId"');
      expect(request).toContain('only the verified record');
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
