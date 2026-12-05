import { expect, it } from 'vitest';
import { reportPanelFixture as panel } from '../helpers/chatgpt-review-report.js';
import { renderReviewReport } from '../../src/chatgpt-review/report.js';

it('prints escaped manuscript provenance in the report header when available', () => {
  const value = panel();
  expect(renderReviewReport(value)).not.toContain('Repository <code>');
  value.manuscript.origin = {
    repository: 'https://example.invalid/draft?<tag>&ref="selected"',
    commit: 'a'.repeat(40),
    scope: 'selected-files',
  };
  const html = renderReviewReport(value);
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  expect(header).toContain(
    'Repository <code>https://example.invalid/draft?&lt;tag&gt;&amp;ref=&quot;selected&quot;</code>',
  );
  expect(header).toContain(`Commit <code>${'a'.repeat(40)}</code>`);
  expect(header).toContain('Selected files only');
  expect(header).not.toContain('<tag>');
  expect(header).not.toContain('href=');
});

it('renders every saved finding, decision, exact passage and correction deterministically without mutating the input', () => {
  const value = panel(),
    before = structuredClone(value);
  const html = renderReviewReport(value);
  expect(renderReviewReport(value)).toBe(html);
  expect(value).toEqual(before);
  for (const finding of value.findings) {
    expect(html).toContain(finding.manuscript.text);
    expect(html).toContain(finding.reason);
  }
  expect(html).toContain(value.findings[0]!.evidence[0]!.passage!.text);
  expect(html).toContain('Original</h4>');
  expect(html).toContain('Recommendation</h4>');
  expect(html).toContain('Accepted recommendation');
  expect(html).toContain('Awaiting decision');
  expect(html).toContain('Rejected / dismissed');
  expect(html).toContain('Needs follow-up');
  expect(html).toContain('id="page-1-finding-1"');
  expect(html).toContain('href="#page-1-finding-1">PDF page 1</a>');
  expect(html).toContain('physicalPage'); // The exact locator remains in the trace details.
  expect(html).toContain('the original PDF has not been rewritten');
  for (const privateValue of [
    'private-review-handle',
    'private-manuscript-receipt',
    'private-source-receipt',
    'private-finding-one',
    'private-proposal-id',
    'private-evidence-id',
  ])
    expect(html).not.toContain(privateValue);
});

it('escapes manuscript, explanation, evidence, locator and proposal HTML, and links only admitted public targets', () => {
  const value = panel(),
    hostile =
      '<img src="https://evil.invalid/pixel" onerror="alert(1)"><script>bad()</script>';
  value.manuscript.name = hostile;
  const finding = value.findings[0]!;
  finding.kind = hostile;
  finding.reason = hostile;
  finding.manuscript.text = hostile;
  finding.manuscript.locator = {
    kind: 'tex',
    file: hostile,
    startLine: 1,
    endLine: 2,
  };
  finding.proposal!.after = hostile;
  const source = finding.evidence[0]!;
  source.title = hostile;
  source.passage!.text = hostile;
  source.passage!.locator = {
    kind: 'web',
    label: hostile,
    url: 'javascript:alert(1)',
  };
  source.sourceLink = { url: 'https://evil.invalid/pixel', label: hostile };
  source.limitations = [hostile];
  value.limitations = [hostile];
  const html = renderReviewReport(value);
  expect(html).toContain('&lt;img src=&quot;https://evil.invalid/pixel&quot;');
  expect(html).not.toMatch(/<(?:script|img|iframe|object|embed|link|form)\b/iu);
  expect(html).not.toMatch(/href="(?:javascript:|https:\/\/evil\.invalid)/iu);
  expect(html).toContain("default-src 'none'");
  expect(html).toContain('name="referrer" content="no-referrer"');
  const safe = renderReviewReport(panel());
  expect(safe).toContain('href="https://arxiv.org/pdf/1706.03762v7#page=4"');
});

it.each(['missing', 'ambiguous'] as const)(
  'does not invent a focused source quote when the recorded selection is %s',
  (kind) => {
    const value = panel(),
      source = value.findings[0]!.evidence[0]!;
    source.passage!.text =
      kind === 'ambiguous'
        ? 'Repeated quote. Repeated quote.'
        : 'A different complete source passage.';
    source.limitations = ['Exact selected evidence quote: Repeated quote.'];
    const html = renderReviewReport(value);
    expect(html).not.toContain('<h4>Selected evidence quote</h4>');
    expect(html).toContain(source.passage!.text);
  },
);

it('shows inspected scope and provisional concerns separately from corrections and preserves unavailable-source limits', () => {
  const value = panel();
  value.state = 'reviewing';
  value.progress = { assessed: 1, prepared: 2, total: 5, unit: 'text units' };
  value.findings = [value.findings[1]!];
  value.counts = { pending: 1, accepted: 0, rejected: 0, unresolved: 0 };
  value.findings[0]!.evidence = [
    {
      id: 'unavailable',
      title: 'Metadata record only',
      access: 'metadata',
      identityOrigin: 'retrieved',
      limitations: ['The abstract alone cannot establish this claim.'],
    },
  ];
  const html = renderReviewReport(value);
  expect(html).toContain('3 text units were not available');
  expect(html).toContain('Inspection is still running.');
  expect(html).not.toContain('All available text inspected');
  expect(html).toContain('<dt>Corrections ready</dt><dd>0</dd>');
  expect(html).toContain('Metadata only');
  expect(html).toContain('No source passage was available');
  expect(html).toContain('The abstract alone cannot establish this claim.');
  expect(html).toContain('not automatically verified errors');
});

it('retains source-only LaTeX changes, line locations and their exact before/after text', () => {
  const value = panel(),
    finding = value.findings[0]!;
  value.manuscript.format = 'latex';
  finding.manuscript.locator = {
    kind: 'tex',
    file: 'sections/results.tex',
    startLine: 21,
    endLine: 24,
  };
  finding.proposal!.before =
    'Unchanged recorded wording outside the selected claim.';
  finding.proposal!.after = finding.proposal!.before;
  finding.proposal!.edits = [
    { file: 'references.bib', before: 'year={2020}', after: 'year={2021}' },
  ];
  const html = renderReviewReport(value);
  expect(html).toContain('sections/results.tex · Lines 21–24');
  expect(html).toContain('Source change · references.bib');
  expect(html).toContain('year={2020}');
  expect(html).toContain('year={2021}');
  expect(html).toContain(
    'Unchanged recorded wording outside the selected claim.',
  );
  expect(html).toContain('Accepted changes are available separately');
});

it('retains blocked and unchanged proposals without calling them ready corrections', () => {
  const value = panel(),
    finding = value.findings[0]!;
  finding.decision = 'pending';
  value.counts.accepted = 0;
  value.counts.pending = 2;
  finding.proposal!.canAccept = false;
  finding.proposal!.blockedReason = 'Additional inspected evidence is needed.';
  let html = renderReviewReport(value);
  expect(html).toContain('Additional inspected evidence is needed.');
  expect(html).toContain('<dt>Corrections ready</dt><dd>0</dd>');
  finding.proposal!.canAccept = true;
  finding.proposal!.before =
    'Recorded no-op wording beyond the selected passage.';
  finding.proposal!.after = finding.proposal!.before;
  html = renderReviewReport(value);
  expect(html).not.toContain('Proposed recommendation');
  expect(html).toContain('No correction available');
  expect(html).toContain('Recorded no-op wording beyond the selected passage.');
});

it('retains unvalidated LaTeX wording as recorded text without presenting a usable source correction', () => {
  const value = panel(),
    finding = value.findings[0]!;
  value.manuscript.format = 'latex';
  finding.proposal!.before =
    'Recorded original context beyond the selected claim.';
  finding.proposal!.after = 'Unvalidated replacement wording.';
  finding.proposal!.edits = [];
  const html = renderReviewReport(value);
  expect(html).toContain(finding.proposal!.before);
  expect(html).toContain(finding.proposal!.after);
  expect(html).toContain('No correction available');
  expect(html).not.toContain('Proposed recommendation');
});

it('includes every finding at the supported limit and retains long text without truncation', () => {
  const value = panel(),
    template = value.findings[1]!;
  value.findings = Array.from({ length: 200 }, (_, index) => ({
    ...structuredClone(template),
    id: `note-${index}`,
    reason: `Recorded question ${index + 1}.`,
  }));
  value.counts = { pending: 200, accepted: 0, rejected: 0, unresolved: 0 };
  value.findings[199]!.manuscript.text =
    'Exact long passage. '.repeat(1500) + 'END OF COMPLETE PASSAGE';
  const html = renderReviewReport(value);
  expect(html.match(/<article class="finding"/gu)).toHaveLength(200);
  expect(html).toContain('Recorded question 200.');
  expect(html).toContain(value.findings[199]!.manuscript.text);
});

it('keeps an empty review honest about inspected scope', () => {
  const value = panel();
  value.findings = [];
  value.counts = { pending: 0, accepted: 0, rejected: 0, unresolved: 0 };
  const html = renderReviewReport(value);
  expect(html).toContain('No concerns recorded');
  expect(html).toContain('No concerns were recorded in the inspected text.');
  expect(html).toContain('Review scope and limitations');
});
