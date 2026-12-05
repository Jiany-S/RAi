import type { ExactPassage, ReviewFinding, ReviewPanel } from './contracts.js';
import {
  hasCorrection,
  missingSourceChangeReason,
  unchangedCorrectionReason,
} from './correction.js';
import {
  findingGroup,
  findingLabel,
  preparedCoverage,
  publicSourceUrl,
  sourceNotes,
} from './presentation.js';
import { presentReviewProgress } from './progress-presentation.js';
import { reviewReportStyles } from './report-styles.js';

const escape = (value: string) =>
  value.replace(
    /[&<>"']/gu,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );

const statuses = {
  pending: 'Awaiting decision',
  accepted: 'Accepted',
  rejected: 'Rejected / dismissed',
  unresolved: 'Needs follow-up',
} as const;
const accessLabels = {
  'fulltext-window': 'Inspected passage',
  abstract: 'Abstract only',
  metadata: 'Metadata only',
  unavailable: 'Text unavailable',
} as const;
const identityLabels = {
  supplied: 'Supplied identity',
  retrieved: 'Retrieved identity',
  'host-supplied': 'Host-supplied identity',
} as const;

function anchor(finding: ReviewFinding, index: number): string {
  const locator = finding.manuscript.locator;
  return locator.kind === 'pdf'
    ? `page-${locator.physicalPage}-finding-${index + 1}`
    : `finding-${index + 1}`;
}

function location(
  locator: ExactPassage['locator'],
  findingAnchor?: string,
): string {
  switch (locator.kind) {
    case 'pdf':
      return `${escape(locator.filename)} · ${findingAnchor ? `<a href="#${findingAnchor}">PDF page ${locator.physicalPage}</a>` : `PDF page ${locator.physicalPage}`}`;
    case 'tex':
      return `${escape(locator.file)} · ${locator.startLine === locator.endLine ? `Line ${locator.startLine}` : `Lines ${locator.startLine}–${locator.endLine}`}`;
    case 'web':
      return `${escape(locator.label)} · ${escape(locator.url)}`;
  }
}

function quote(value: string, complete = false): string {
  return `<blockquote dir="auto"${complete ? ' class="complete-passage" tabindex="0" aria-label="Complete inspected source passage"' : ''}>${escape(value)}</blockquote>`;
}

function evidence(source: ReviewFinding['evidence'][number]): string {
  const passage = source.passage;
  const prefix = 'Exact selected evidence quote: ';
  let selected = '',
    promoted = -1;
  if (passage) {
    for (let i = source.limitations.length - 1; i >= 0; i--) {
      const item = source.limitations[i]!;
      if (!item.startsWith(prefix)) continue;
      const candidate = item.slice(prefix.length),
        at = passage.text.indexOf(candidate);
      if (
        candidate &&
        at >= 0 &&
        passage.text.indexOf(candidate, at + 1) === -1
      ) {
        selected = candidate;
        promoted = i;
        break;
      }
    }
  }
  const notes = sourceNotes(source.limitations, promoted);
  const href = source.sourceLink && publicSourceUrl(source.sourceLink.url);
  const link = href
    ? `<p><a href="${escape(href)}" rel="noopener noreferrer" referrerpolicy="no-referrer">${escape(source.sourceLink!.label)}</a></p>`
    : '';
  const text = passage
    ? `${selected ? `<h4>Selected evidence quote</h4>${quote(selected)}` : ''}${selected && selected !== passage.text ? '<h4>Complete inspected passage</h4>' : ''}${selected === passage.text ? '' : quote(passage.text, true)}`
    : '<p class="muted">No source passage was available for this finding.</p>';
  return `<section class="source"><p class="source-title">${escape(source.title)}</p><p class="source-scope">${accessLabels[source.access]} · ${identityLabels[source.identityOrigin]}</p>${passage ? `<p class="location">${location(passage.locator)}</p>` : ''}${link}${text}${notes.assessments.map((item) => `<p class="source-assessment"><strong>Assistant assessment: ${escape(item.verdict)}</strong>${escape(item.reason)}</p>`).join('')}${notes.qualifications.length ? `<div class="source-notes"><h4>Evidence limits</h4><ul>${notes.qualifications.map((item) => `<li>${escape(item)}</li>`).join('')}</ul></div>` : ''}<details class="technical"><summary>Source details</summary><pre>${escape(JSON.stringify({ locator: passage?.locator, limitations: source.limitations }, null, 2))}</pre></details></section>`;
}

function changes(before: string, after: string): string {
  return `<div class="changes"><section class="change"><h4>Original</h4><pre dir="auto">${escape(before)}</pre></section><section class="change after"><h4>Recommendation</h4><pre dir="auto">${escape(after)}</pre></section></div>`;
}

function recommendation(
  finding: ReviewFinding,
  format: ReviewPanel['manuscript']['format'],
): string {
  const proposal = finding.proposal;
  if (!proposal || !hasCorrection(proposal, format))
    return `<section class="recommendation"><h4>No correction available</h4><p class="muted">${escape(proposal?.blockedReason || (proposal ? (format === 'latex' ? missingSourceChangeReason : unchangedCorrectionReason) : 'No supported correction was recorded for this concern.'))}</p>${proposal ? `<details class="technical"><summary>Recorded proposal text</summary><h4>Recorded original</h4><pre>${escape(proposal.before)}</pre><h4>Recorded wording</h4><pre>${escape(proposal.after)}</pre></details>` : ''}</section>`;
  const edits = (proposal.edits ?? []).filter(
    (edit) => edit.before !== edit.after,
  );
  const wording =
    proposal.before !== proposal.after &&
    !edits.some(
      (edit) =>
        edit.before === proposal.before && edit.after === proposal.after,
    );
  return `<section class="recommendation"><h4>${finding.decision === 'accepted' ? 'Accepted recommendation' : 'Proposed recommendation'}</h4>${!proposal.canAccept ? `<p class="blocked">${escape(proposal.blockedReason || 'This suggestion needs more evidence before it can be accepted.')}</p>` : ''}${wording ? changes(proposal.before, proposal.after) : ''}${edits.map((edit) => `<p class="location">Source change · ${escape(edit.file)}</p>${changes(edit.before, edit.after)}`).join('')}${proposal.before === proposal.after ? `<details class="technical"><summary>Unchanged proposal wording</summary><pre>${escape(proposal.after)}</pre></details>` : ''}</section>`;
}

function findingSection(
  finding: ReviewFinding,
  index: number,
  panel: ReviewPanel,
): string {
  const id = anchor(finding, index);
  return `<article class="finding" id="${id}"><header class="finding-header"><div><div class="finding-number">Finding ${index + 1}</div><h3>${escape(findingLabel(finding.kind))}</h3></div><span class="status ${finding.decision}">${statuses[finding.decision]}</span></header><p class="location">${location(finding.manuscript.locator, id)}</p><section class="reason"><h4>Why this was flagged</h4><p>${escape(finding.reason)}</p></section><div class="passages"><section><h4>Manuscript passage</h4>${quote(finding.manuscript.text)}</section><section><h4>Source evidence</h4>${finding.evidence.length ? finding.evidence.map(evidence).join('') : '<p class="muted">No inspected source passage was saved for this concern.</p>'}</section></div>${recommendation(finding, panel.manuscript.format)}<details class="technical"><summary>Finding details</summary><p>Recorded category: ${escape(finding.kind)}</p><pre>${escape(JSON.stringify(finding.manuscript.locator, null, 2))}</pre></details><nav class="finding-footer" aria-label="Finding ${index + 1} navigation"><a href="#report-index">Back to findings index</a>${index + 1 < panel.findings.length ? `<a href="#${anchor(panel.findings[index + 1]!, index + 1)}">Next finding</a>` : ''}</nav></article>`;
}

/** Pure presentation: the same saved panel produces identical bytes, with no data writes or I/O. */
export function renderReviewReport(panel: ReviewPanel): string {
  const origin = panel.manuscript.origin;
  const provenance = origin
    ? `<p class="metadata">Repository <code>${escape(origin.repository)}</code> · Commit <code>${escape(origin.commit)}</code>${origin.scope === 'selected-files' ? ' · Selected files only' : origin.scope === 'repository-archive' ? ' · Repository archive' : ''}</p>`
    : '';
  const coverage = preparedCoverage(panel.progress);
  const summary = presentReviewProgress(panel, {
    snapshotOnly: false,
    blocked: null,
  });
  const total = Object.values(panel.counts).reduce(
    (sum, count) => sum + count,
    0,
  );
  const entries = panel.findings.map((finding, index) => ({
    finding,
    index,
    group: findingGroup(finding, panel.manuscript.format),
  }));
  const ready = entries.filter(
    (item) =>
      item.group === 'corrections' && item.finding.decision === 'pending',
  ).length;
  const savedAt = panel.saved.at;
  const savedLabel = savedAt?.replace(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z$/u,
    '$1 at $2 UTC',
  );
  const groups = [
    {
      key: 'corrections',
      title: 'Corrections with a proposed edit',
      description:
        'These findings include a validated edit. The saved decision beside each finding records whether it was accepted, rejected or left for follow-up.',
    },
    {
      key: 'review',
      title: 'Concerns needing review',
      description:
        'These concerns have no supported correction ready to accept. A concern is a question for review, not a verified error.',
    },
  ] as const;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>RAi citation review — ${escape(panel.manuscript.name)}</title><style>${reviewReportStyles}</style></head><body><main id="report-top"><header class="report-header"><div class="eyebrow">RAi · Citation review report</div><h1>${escape(panel.manuscript.name)}</h1><p class="subtitle">${escape(summary.decisions.headline)}</p><div class="snapshot metadata">${savedAt ? `<span>Saved <time datetime="${escape(savedAt)}">${escape(savedLabel!)}</time></span>` : ''}<span>Review version ${panel.ref.version}</span></div>${provenance}<p class="metadata">${panel.manuscript.format === 'pdf' ? 'PDF text recommendations; the original PDF has not been rewritten.' : 'Accepted changes are available separately as project source copies.'}</p></header><section class="panel" aria-label="Review summary"><dl class="metrics"><div><dt>Text units inspected</dt><dd>${panel.progress.assessed} / ${coverage.prepared ?? panel.progress.total}</dd></div><div><dt>Concerns recorded</dt><dd>${total}</dd></div><div><dt>Corrections ready</dt><dd>${ready}</dd></div><div><dt>Needs follow-up</dt><dd>${panel.counts.unresolved}</dd></div></dl><p>${escape(summary.text.headline)}</p>${summary.text.scope ? `<p class="scope-note">${escape(summary.text.scope)}</p>` : ''}<div class="decision-counts"><span>${panel.counts.pending} awaiting decision</span><span>${panel.counts.accepted} accepted</span><span>${panel.counts.rejected} rejected / dismissed</span><span>${panel.counts.unresolved} needing follow-up</span></div><p class="scope-note muted">Inspection coverage, citation support and researcher decisions are separate. Recorded concerns are not automatically verified errors.</p></section><nav id="report-index" class="panel report-index" aria-label="Findings index"><details><summary>Findings index · ${panel.findings.length} ${panel.findings.length === 1 ? 'finding' : 'findings'}</summary><ol>${entries.map(({ finding, index }) => `<li value="${index + 1}"><a href="#${anchor(finding, index)}">${escape(findingLabel(finding.kind))}<small>${statuses[finding.decision]} · ${escape(finding.manuscript.locator.kind === 'pdf' ? `PDF page ${finding.manuscript.locator.physicalPage}` : finding.manuscript.locator.kind === 'tex' ? finding.manuscript.locator.file : finding.manuscript.locator.label)}</small></a></li>`).join('')}</ol></details><a href="#findings">Read findings</a></nav><div id="findings">${groups
    .map((group) => {
      const findings = entries.filter((item) => item.group === group.key);
      return findings.length
        ? `<section aria-label="${group.title}"><header class="section-heading"><h2>${group.title} · ${findings.length}</h2><p>${group.description}</p></header>${findings.map(({ finding, index }) => findingSection(finding, index, panel)).join('')}</section>`
        : '';
    })
    .join(
      '',
    )}${entries.length ? '' : '<section class="panel"><h2>No concerns recorded</h2><p>No concerns were recorded in the inspected text. Review the coverage and scope limits above.</p></section>'}</div><section class="panel limits"><h2>Review scope and limitations</h2><ul>${panel.limitations.map((item) => `<li>${escape(item)}</li>`).join('')}</ul></section><footer class="report-footer">Saved review snapshot. Exact manuscript passages, inspected evidence, proposals and recorded decisions are retained in this report. Long source passages scroll on screen and expand when printed.</footer></main></body></html>`;
}
