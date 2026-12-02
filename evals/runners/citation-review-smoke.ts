import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import type {
  ModelAdapter,
  CompletionResult,
} from '../../src/models/contracts.js';
import type {
  ResolvedRecord,
  ReferenceResolver,
} from '../../src/connectors/resolver.js';
import { scanCitationGaps } from '../../src/references/audit/scan.js';
import { findSourceEvidence } from '../../src/references/audit/evidence.js';
import { formatCitation } from '../../src/references/audit/format.js';

/** Synthetic workflow regression only: scripted answers, no model/network calls. */
export async function runCitationReviewSmoke() {
  const claim = 'The earlier synthetic experiment reduced latency';
  const draft = {
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        claim +
        '.\n\nWe report our own measurement.\n\\bibliography{refs}\n\\end{document}\n',
      'refs.bib': '% Synthetic empty bibliography\n',
    },
  };
  const before = JSON.stringify(draft);
  let scriptedCompletions = 0;
  const complete = (value: unknown): CompletionResult => ({
    status: 'completed',
    text: JSON.stringify(value),
    model: 'scripted-fixture@1',
    usd: 0,
    usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
  });
  const quote = (text: string) => ({ start: 0, end: text.length, text });
  const scripted: ModelAdapter = {
    async complete(request) {
      scriptedCompletions++;
      const data = z
        .object({
          paragraph: z.string().optional(),
          sentence: z.string().optional(),
          abstract: z.string().optional(),
          citationKeys: z.array(z.string()).optional(),
        })
        .parse(JSON.parse(request.messages[0]!.content));
      if (data.paragraph !== undefined)
        return complete({
          findings:
            data.paragraph.includes(claim) && !data.citationKeys?.length
              ? [
                  {
                    claim,
                    kind: 'uncited-claim',
                    reason: 'Synthetic prior-work attribution.',
                    ambiguous: false,
                  },
                ]
              : [],
        });
      assert(data.sentence?.startsWith(claim), 'SMOKE_SUPPORT_INPUT');
      assert(data.abstract?.startsWith(claim), 'SMOKE_SUPPORT_ABSTRACT');
      return complete({
        label: 'supported',
        explanation: 'Scripted exact claim overlap.',
        sentenceQuotes: [quote(claim)],
        abstractQuotes: [quote(claim)],
      });
    },
  };
  const record: ResolvedRecord = {
    title: 'Synthetic latency experiment',
    authors: ['Fixture Author'],
    year: 2020,
    type: 'journal-article',
    venue: 'Fixture Journal',
    doi: '10.1234/synthetic-fixture',
    arxivId: null,
    source: 'synthetic-fixture',
    sourceUrl: 'https://example.invalid/synthetic-fixture',
    retrievedAt: '2026-11-28T00:00:00Z',
    abstract: claim + ' in a controlled fixture.',
  };
  const resolver: ReferenceResolver = {
    async lookupByEntry() {
      return { status: 'not-found' };
    },
    async lookupById({ doi }) {
      return doi === record.doi
        ? { status: 'found', records: [record] }
        : { status: 'not-found' };
    },
  };
  const signal = new AbortController().signal;
  const scan = await scanCitationGaps(draft, scripted, signal);
  assert.equal(scan.status, 'complete', 'SMOKE_SCAN_COMPLETE');
  assert.equal(scan.findings.length, 1, 'SMOKE_EXACT_GAP');
  const gap = scan.findings[0]!;
  assert.equal(
    draft.sources['main.tex'].slice(gap.start, gap.end),
    claim,
    'SMOKE_EXACT_LOCATION',
  );
  const found = await findSourceEvidence(
    draft,
    gap,
    {
      model: scripted,
      selected: [
        {
          reference: {
            title: record.title,
            authors: record.authors,
            year: record.year!,
            doi: record.doi!,
          },
        },
      ],
      resolution: {
        resolvers: { crossref: resolver },
        cache: {
          async read() {
            return undefined;
          },
          async write() {},
        },
      },
    },
    signal,
  );
  const evidence = found.candidates[0];
  assert(evidence, 'SMOKE_EVIDENCE_PRESENT');
  assert.equal(evidence.identity, 'verified', 'SMOKE_IDENTITY');
  assert.equal(evidence.scope, 'abstract-only', 'SMOKE_SCOPE_REMAINS_ABSTRACT');
  assert(
    evidence.limitations.includes('full-text-unavailable'),
    'SMOKE_FULL_TEXT_LIMITATION',
  );
  const template = {
    id: 'synthetic-template@1',
    citationCommand: 'cite',
    punctuation: 'before',
    required: [],
  } as const;
  const proposed = formatCitation(draft, gap, evidence, template);
  assert.equal(proposed.status, 'proposed', 'SMOKE_PREVIEW_PROPOSED');
  if (proposed.status !== 'proposed') throw new Error('SMOKE_NO_PREVIEW');
  assert.equal(proposed.edits.length, 2, 'SMOKE_COORDINATED_PREVIEW');
  assert.equal(
    formatCitation(draft, gap, evidence).status,
    'review-needed',
    'SMOKE_TEMPLATE_GATE',
  );
  assert.equal(
    formatCitation(
      draft,
      gap,
      { ...evidence, support: 'not-enough-evidence' },
      template,
    ).status,
    'review-needed',
    'SMOKE_SUPPORT_GATE',
  );
  assert.equal(
    formatCitation(
      { sources: { ...draft.sources, 'refs.bib': '% Changed revision\n' } },
      gap,
      evidence,
      template,
    ).status,
    'review-needed',
    'SMOKE_STALE_GATE',
  );
  const exhausted: ModelAdapter = {
    async complete() {
      return { status: 'budget-exhausted' };
    },
  };
  assert.equal(
    (await scanCitationGaps(draft, exhausted, signal)).status,
    'partial',
    'SMOKE_BUDGET_PARTIAL',
  );
  assert.equal(
    (await scanCitationGaps(draft, scripted, AbortSignal.abort())).status,
    'partial',
    'SMOKE_CANCEL_PARTIAL',
  );
  assert.equal(JSON.stringify(draft), before, 'SMOKE_NO_DOCUMENT_MUTATION');
  return {
    schemaVersion: 'citation-review-workflow-smoke@1',
    fixture: 'synthetic-citation-review@1',
    split: 'synthetic-development',
    usageProvenance: 'scripted-no-inference',
    system: 'audit-tool-workflow',
    modelQualityMeasured: false,
    chatgptProductTested: false,
    checks: {
      exactGap: true,
      identityVerified: true,
      abstractScopePreserved: true,
      previewOnly: true,
      templateGate: true,
      supportGate: true,
      staleGate: true,
      budgetPartial: true,
      cancellationPartial: true,
      documentUnchanged: true,
    },
    scriptedCompletions,
    networkRequests: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  } as const;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.stdout.write(JSON.stringify(await runCitationReviewSmoke()) + '\n');
  } catch {
    process.stderr.write('CITATION_REVIEW_SMOKE_FAILED\n');
    process.exitCode = 1;
  }
}
