import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import type {
  ResolvedRecord,
  ReferenceResolver,
} from '../../../src/connectors/resolver.js';
import type {
  CompletionResult,
  ModelAdapter,
} from '../../../src/models/contracts.js';
import type { EvidenceDependencies } from '../../../src/references/audit/evidence.js';
import type { SourceEvidence } from '../../../src/references/audit/evidence.js';
import { formatCitation } from '../../../src/references/audit/format.js';
import type { CitationPreview } from '../../../src/references/audit/format.js';
import type { Gap } from '../../../src/references/audit/scan.js';
import {
  assessSourceEvidence,
  findSourceEvidence,
  prepareSourceEvidence,
} from '../../../src/references/audit/evidence.js';
import {
  draftRevision,
  scanCitationGaps,
} from '../../../src/references/audit/scan.js';
import { createCitationAuditServer } from '../../../src/mcp/tools/citation-audit.js';

const claim = 'Prior experiments found lower latency';
const draft = {
  sources: {
    'main.tex': [
      '\\documentclass{article}',
      '\\begin{document}',
      '% Comment with a fake claim',
      '\\begin{verbatim}',
      'Do not assess evidence here.',
      '\\end{verbatim}',
      '\\input{body}',
      '\\bibliography{refs}',
      '\\end{document}',
    ].join('\r\n'),
    'body.tex': claim + '.\r\n\r\nWe report our own measurement.\r\n',
    'refs.bib': '% Original bibliography\r\n',
    'unrelated.tex': 'This file is outside the selected root.',
  },
};
const record: ResolvedRecord = {
  title: 'Latency of a synthetic method',
  authors: ['Alice Reed'],
  year: 2020,
  type: 'journal-article',
  venue: 'Example Journal',
  doi: '10.1234/latency',
  arxivId: null,
  source: 'fixture',
  sourceUrl: 'https://example.org/article',
  retrievedAt: '2026-11-26T00:00:00Z',
  abstract: 'Prior experiments found lower latency compared with the control.',
};
const original = {
  ...record,
  doi: '10.1234/original',
  title: 'Original latency experiment',
};
const spec = (r: ResolvedRecord) => ({
  doi: r.doi!,
  title: r.title,
  authors: r.authors,
  year: r.year!,
});
const excerpt = (text: string, end = text.length) => ({
  start: 0,
  end,
  text: text.slice(0, end),
});
const complete = (value: unknown): CompletionResult => ({
  status: 'completed',
  text: JSON.stringify(value),
  model: 'synthetic',
  usd: 0,
  usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
});
const signal = new AbortController().signal;
const template = {
  id: 'synthetic-demo',
  citationCommand: 'cite',
  punctuation: 'before',
  required: [],
} as const;

function harness({
  gapType = 'uncited-claim',
  forged = false,
  badClaim = false,
  withSource = false,
  budget = false,
}: {
  gapType?: string;
  forged?: boolean;
  badClaim?: boolean;
  withSource?: boolean;
  budget?: boolean;
} = {}) {
  const paragraphs: string[] = [];
  const model: ModelAdapter = {
    async complete(request) {
      const data = JSON.parse(request.messages[0]!.content);
      if (data.paragraph) {
        paragraphs.push(data.paragraph);
        if (budget) return { status: 'budget-exhausted' };
        return complete({
          findings:
            data.paragraph.includes(claim) &&
            !(withSource && data.citationKeys.length)
              ? [
                  {
                    claim: badClaim ? 'Invented claim' : claim,
                    kind: gapType,
                    reason: 'Prior work is attributed incompletely.',
                    ambiguous: false,
                  },
                ]
              : [],
        });
      }
      const source = data.passage ?? data.abstract;
      const actualClaim = data.claim ?? data.sentence;
      return complete({
        label: 'supported',
        explanation: 'The measured latency was lower in this comparison.',
        sentenceQuotes: [excerpt(actualClaim, claim.length)],
        abstractQuotes: [
          forged
            ? { start: 0, end: 4, text: 'fake' }
            : excerpt(
                source,
                source.startsWith(claim) ? claim.length : source.length,
              ),
        ],
      });
    },
  };
  const resolver: ReferenceResolver = {
    async lookupByEntry() {
      return { status: 'not-found' };
    },
    async lookupById({ doi }) {
      const r = [record, original].find((item) => item.doi === doi);
      return r ? { status: 'found', records: [r] } : { status: 'not-found' };
    },
  };
  const deps: EvidenceDependencies = {
    model,
    selected: [{ reference: spec(record) }],
    resolution: {
      resolvers: { crossref: resolver },
      cache: {
        async read() {
          return undefined;
        },
        async write() {},
      },
    },
  };
  return { deps, paragraphs };
}

async function previewAtClause(
  prose: string,
  claimed = claim,
  {
    support = 'supported',
    punctuation = 'before',
    kind = 'uncited-claim',
    ambiguous = false,
    role,
  }: {
    support?: 'supported' | 'partially-supported' | 'not-enough-evidence';
    punctuation?: 'before' | 'after';
    kind?: Gap['kind'];
    ambiguous?: boolean;
    role?: SourceEvidence['role'];
  } = {},
) {
  const document = { sources: { ...draft.sources, 'body.tex': prose } };
  const start = prose.indexOf(claimed);
  const gap: Gap = {
    id: 'fixture-clause',
    revision: draftRevision(document),
    file: 'body.tex',
    start,
    end: start + claimed.length,
    line: 1,
    column: 1,
    claim: claimed,
    kind,
    reason: 'The manuscript reports a borrowed result.',
    ambiguous,
    citationKeys: [],
    contextHash: 'fixture-context',
  };
  const { candidates } = await prepareSourceEvidence(
    document,
    gap,
    harness().deps,
    signal,
  );
  const decision = assessSourceEvidence(document, gap, candidates[0]!, {
    label: support,
    explanation: 'The fixture abstract reports the latency result.',
    sentenceQuotes: [excerpt(claim)],
    abstractQuotes: [excerpt(record.abstract!, claim.length)],
  });
  if (decision.status !== 'assessed') throw new Error(decision.reason);
  return formatCitation(
    document,
    gap,
    { ...decision.evidence, ...(role ? { role } : {}) },
    { ...template, punctuation },
  );
}

describe('citation audit', () => {
  it('runs the three tools over MCP, previews two coordinated edits and rescans the accepted revision', async () => {
    const { deps, paragraphs } = harness({ withSource: true });
    const session = createCitationAuditServer({
      draft,
      dependencies: deps,
      template,
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1.0.0' });
    await session.server.connect(st);
    await client.connect(ct);
    try {
      const revision = session.revision;
      const call = async <T>(name: string, args: Record<string, unknown>) =>
        (await client.callTool({ name, arguments: args }))
          .structuredContent as T;
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(
        ['scan_citation_gaps', 'find_source_evidence', 'format_citation'],
      );
      const scan = await call<{ status: string; findings: Gap[] }>(
        'scan_citation_gaps',
        { revision },
      );
      expect(scan.status).toBe('complete');
      expect(scan.findings).toHaveLength(1);
      expect(scan.findings[0]).toMatchObject({
        file: 'body.tex',
        claim,
        line: 1,
        column: 1,
      });
      expect(paragraphs.join(' ')).not.toMatch(
        /fake claim|verbatim|outside the selected root/,
      );
      const claimId = scan.findings[0]!.id;
      const result = await call<{ candidates: SourceEvidence[] }>(
        'find_source_evidence',
        { revision, claimId },
      );
      expect(result.candidates[0]).toMatchObject({
        identity: 'verified',
        scope: 'abstract-only',
        support: 'supported',
        limitations: ['full-text-unavailable'],
      });
      const evidenceId = result.candidates[0]!.id;
      const request = {
        revision,
        claimId,
        evidenceId,
        templateId: template.id,
      };
      expect(
        await call('format_citation', { ...request, templateId: 'unknown' }),
      ).toMatchObject({ reason: 'confirm-template' });
      const preview = await call<CitationPreview>('format_citation', request);
      expect(preview.status).toBe('proposed');
      if (preview.status !== 'proposed') throw new Error(preview.reason);
      expect(preview.edits).toHaveLength(2);
      const after: Record<string, string> = { ...draft.sources };
      for (const edit of preview.edits) {
        after[edit.file] =
          after[edit.file]!.slice(0, edit.start) +
          edit.after +
          after[edit.file]!.slice(edit.end);
      }
      expect(after['body.tex']).toContain(
        claim + ' \\cite{' + preview.key + '}.',
      );
      expect(after['refs.bib']).toContain('doi = {10.1234/latency}');
      expect(draft.sources['refs.bib']).toBe('% Original bibliography\r\n');
      session.updateDraft({ sources: after });
      expect(await call('format_citation', request)).toMatchObject({
        status: 'stale-revision',
      });
      const rescanned = await call<{
        changes: { resolved: Gap[]; remaining: Gap[] };
      }>('scan_citation_gaps', {
        revision: session.revision,
      });
      expect(rescanned.changes.resolved).toHaveLength(1);
      expect(rescanned.changes.remaining).toEqual([]);
    } finally {
      await client.close();
      await session.server.close();
    }
  });

  it('keeps access limitations distinct from evidence and verifies the original result through a local citation', async () => {
    const { deps } = harness({ gapType: 'original-attribution' });
    const gap = (await scanCitationGaps(draft, deps.model, signal))
      .findings[0]!;
    const review = {
      work: 'doi:10.1234/latency',
      locator: 'Section 2',
      text: claim + ' [4].',
      role: 'secondary-report' as const,
      references: [
        { marker: '[4]', offset: claim.length + 1, target: spec(original) },
      ],
    };
    const first = await findSourceEvidence(
      draft,
      gap,
      { ...deps, passages: [review] },
      signal,
    );
    expect(first.candidates[1]).toMatchObject({
      identity: 'verified',
      scope: 'abstract-only',
      chain: ['doi:10.1234/latency'],
      limitations: ['full-text-unavailable', 'original-source-unverified'],
    });
    const second = await findSourceEvidence(
      draft,
      gap,
      {
        ...deps,
        passages: [
          review,
          {
            work: 'doi:10.1234/original',
            locator: 'Page 4',
            text: claim,
            role: 'original-result',
          },
        ],
      },
      signal,
    );
    expect(second.candidates[1]).toMatchObject({
      identity: 'verified',
      scope: 'full-text-passage',
      support: 'supported',
      role: 'original-result',
      passage: { locator: 'Page 4', text: claim },
    });
    expect(second.candidates[1]!.limitations).not.toContain(
      'original-source-unverified',
    );
  });

  it('holds conflicting publication metadata for review even when one index matches', async () => {
    const { deps } = harness();
    const gap = (await scanCitationGaps(draft, deps.model, signal))
      .findings[0]!;
    const outcome = await findSourceEvidence(
      draft,
      gap,
      {
        ...deps,
        resolution: {
          ...deps.resolution,
          resolvers: {
            ...deps.resolution.resolvers,
            openalex: {
              async lookupById() {
                return {
                  status: 'found',
                  records: [{ ...record, year: 2025 }],
                };
              },
              async lookupByEntry() {
                return { status: 'not-found' };
              },
            },
          },
        },
      },
      signal,
    );
    expect(outcome.candidates[0]).toMatchObject({
      identity: 'ambiguous',
      support: 'not-assessed',
      limitations: ['conflicting-metadata'],
    });
    expect(
      formatCitation(draft, gap, outcome.candidates[0]!, template).status,
    ).toBe('review-needed');
  });

  it('keeps invented quotes unassessed and rejects an invented draft span', async () => {
    const { deps } = harness({ forged: true });
    const gap = (await scanCitationGaps(draft, deps.model, signal))
      .findings[0]!;
    const outcome = await findSourceEvidence(draft, gap, deps, signal);
    expect(outcome.candidates[0]).toMatchObject({
      support: 'not-assessed',
      identity: 'verified',
    });
    const bad = harness({ badClaim: true });
    const scan = await scanCitationGaps(draft, bad.deps.model, signal);
    expect(scan.status).toBe('partial');
    expect(scan.findings).toEqual([]);
    expect(scan.limitations).toContain('body.tex: unbound-claim');
  });

  it('returns partial coverage when the shared paper budget stops the scan', async () => {
    const { deps } = harness({ budget: true });
    const result = await scanCitationGaps(draft, deps.model, signal);
    expect(result.status).toBe('partial');
    expect(result.limitations).toContain('budget-exhausted');
    expect(result.assessed).toEqual([]);
  });

  it('retains a rejected suggestion across an unrelated revision and blocks the stale IDs', async () => {
    const { deps } = harness();
    const session = createCitationAuditServer({
      draft,
      dependencies: deps,
      template,
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'review-test', version: '1.0.0' });
    await session.server.connect(st);
    await client.connect(ct);
    try {
      const call = async (name: string, args: Record<string, unknown>) =>
        (await client.callTool({ name, arguments: args })).structuredContent;
      async function candidate(revision: string) {
        const scan = (await call('scan_citation_gaps', { revision })) as {
          findings: Gap[];
        };
        const claimId = scan.findings[0]!.id;
        const evidence = (await call('find_source_evidence', {
          revision,
          claimId,
        })) as {
          candidates: (SourceEvidence & { previouslyRejected: boolean })[];
        };
        return { claimId, evidence: evidence.candidates[0]! };
      }
      const first = await candidate(session.revision);
      expect(session.rejectSuggestion(first.claimId, first.evidence.id)).toBe(
        true,
      );
      const revision = session.updateDraft({
        sources: {
          ...draft.sources,
          'unrelated.tex': 'Edited outside the root.',
        },
      });
      const second = await candidate(revision);
      expect(second.evidence.previouslyRejected).toBe(true);
      expect(
        await call('format_citation', {
          revision,
          claimId: second.claimId,
          evidenceId: first.evidence.id,
          templateId: template.id,
        }),
      ).toMatchObject({ reason: 'evidence-not-found' });
      expect(
        await call('format_citation', {
          revision,
          claimId: second.claimId,
          evidenceId: second.evidence.id,
          templateId: template.id,
        }),
      ).toMatchObject({ reason: 'previously-rejected' });
    } finally {
      await client.close();
      await session.server.close();
    }
  });

  it('returns promptly when an injected model stalls past cancellation', async () => {
    const controller = new AbortController();
    const result = await scanCitationGaps(
      draft,
      {
        complete() {
          queueMicrotask(() => controller.abort());
          return new Promise(() => {});
        },
      },
      controller.signal,
    );
    expect(result).toMatchObject({
      status: 'partial',
      findings: [],
      limitations: ['stopped'],
    });
  });

  it('keeps an unclosed finding through a partial scan and a later unrelated edit', async () => {
    const { deps } = harness();
    let mode: 'normal' | 'partial' | 'empty' = 'normal';
    const model = deps.model;
    const session = createCitationAuditServer({
      draft,
      dependencies: {
        ...deps,
        model: {
          async complete(request) {
            if (mode === 'partial') return { status: 'budget-exhausted' };
            if (mode === 'empty') return complete({ findings: [] });
            return model.complete(request);
          },
        },
      },
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'rescan-test', version: '1.0.0' });
    await session.server.connect(st);
    await client.connect(ct);
    try {
      async function scan(revision: string) {
        return (
          await client.callTool({
            name: 'scan_citation_gaps',
            arguments: { revision },
          })
        ).structuredContent;
      }
      expect(await scan(session.revision)).toMatchObject({
        status: 'complete',
        findings: [{ claim }],
      });
      for (const [phase, status] of [
        ['partial', 'partial'],
        ['empty', 'complete'],
      ] as const) {
        mode = phase;
        const revision = session.updateDraft({
          sources: { ...draft.sources, 'unrelated.tex': phase },
        });
        expect(await scan(revision)).toMatchObject({
          status,
          changes: { remaining: [{ claim }], resolved: [] },
        });
      }
    } finally {
      await client.close();
      await session.server.close();
    }
  });

  it('provides bounded neighboring citation context without accepting a neighbor as the target claim', async () => {
    const prefix = 'Related work shows the effect \\cite{latency}.';
    const document = {
      sources: {
        ...draft.sources,
        'body.tex': prefix + '\n\n' + claim + '.',
        'refs.bib':
          '@article{latency, title={Latency of a synthetic method}, author={Alice Reed}, year={2020}}',
      },
    };
    let sawContext = false;
    const scan = await scanCitationGaps(
      document,
      {
        async complete(request) {
          const data = JSON.parse(request.messages[0]!.content);
          if (data.paragraph === claim + '.') {
            expect(data.context).toMatchObject({
              before: prefix,
              references: [
                {
                  key: 'latency',
                  metadata: { title: record.title, year: 2020 },
                },
              ],
            });
            sawContext = true;
            return complete({
              findings: [
                {
                  claim: prefix,
                  kind: 'uncited-claim',
                  reason: 'Test',
                  ambiguous: false,
                },
              ],
            });
          }
          return complete({ findings: [] });
        },
      },
      signal,
    );
    expect(sawContext).toBe(true);
    expect(scan).toMatchObject({
      status: 'partial',
      findings: [],
      limitations: ['body.tex: unbound-claim'],
    });
  });

  it('reuses an existing entry but withholds previews when only part of the wording is supported', async () => {
    const { deps } = harness();
    const document = {
      sources: {
        ...draft.sources,
        'refs.bib':
          '@article{latency, title={Latency of a synthetic method}, author={Alice Reed}, year={2020}, doi={10.1234/latency}}',
      },
    };
    const gap = (await scanCitationGaps(document, deps.model, signal))
      .findings[0]!;
    const evidence = (await findSourceEvidence(document, gap, deps, signal))
      .candidates[0]!;
    const preview = formatCitation(document, gap, evidence, template);
    expect(preview).toMatchObject({ status: 'proposed', key: 'latency' });
    if (preview.status !== 'proposed') throw new Error(preview.reason);
    expect(preview.edits.map((edit) => edit.file)).toEqual(['body.tex']);
    expect(
      formatCitation(document, gap, evidence, {
        ...template,
        requiredBibFields: { article: ['volume', 'pages'] },
      }),
    ).toMatchObject({
      status: 'review-needed',
      reason: 'template-required-metadata',
    });
    expect(
      formatCitation(
        document,
        gap,
        { ...evidence, support: 'partially-supported' },
        template,
      ),
    ).toMatchObject({
      status: 'review-needed',
      reason: 'evidence-or-attribution-needs-review',
    });
  });

  it('leaves a new citation for review when another work occupies its generated key', async () => {
    const { deps } = harness();
    const previewFor = async (document: typeof draft) => {
      const { findings } = await scanCitationGaps(document, deps.model, signal);
      const gap = findings[0]!;
      const { candidates } = await findSourceEvidence(
        document,
        gap,
        deps,
        signal,
      );
      return formatCitation(document, gap, candidates[0]!, template);
    };
    const initial = await previewFor(draft);
    if (initial.status !== 'proposed') throw new Error(initial.reason);
    const occupied = {
      sources: {
        ...draft.sources,
        'refs.bib':
          '@article{' +
          initial.key +
          ', title={Different work}, doi={10.1234/different}}',
      },
    };
    expect(await previewFor(occupied)).toEqual({
      status: 'review-needed',
      reason: 'key-collision',
    });
  });
});

describe('generic missing-credit previews', () => {
  it('previews fully supported missing-credit with the source bibliography key', async () => {
    const preview = await previewAtClause(claim + '.', claim, {
      kind: 'missing-credit',
    });
    if (preview.status !== 'proposed') throw new Error(preview.reason);
    expect(preview.edits[0]).toEqual({
      file: 'body.tex',
      start: claim.length,
      end: claim.length,
      before: '',
      after: ' \\cite{' + preview.key + '}',
    });
    expect(preview.edits[1]?.file).toBe('refs.bib');
    expect(preview.edits[1]?.after).toContain('@article{' + preview.key + ',');
    expect(preview.edits[1]?.after).toContain('doi = {' + record.doi + '}');
  });

  it.each([
    [
      'insufficient support',
      { support: 'not-enough-evidence' },
      'evidence-or-attribution-needs-review',
    ],
    [
      'partial support',
      { support: 'partially-supported' },
      'evidence-or-attribution-needs-review',
    ],
    [
      'ambiguous attribution',
      { ambiguous: true },
      'evidence-or-attribution-needs-review',
    ],
    [
      'secondary report',
      { role: 'secondary-report' },
      'author-decision-required',
    ],
    [
      'possible omission',
      { kind: 'possible-omission' },
      'author-decision-required',
    ],
    ['partial claim', { kind: 'partial-claim' }, 'author-decision-required'],
  ] as const)('withholds a preview for %s', async (_label, options, reason) => {
    await expect(
      previewAtClause(claim + '.', claim, {
        kind: 'missing-credit',
        ...options,
      }),
    ).resolves.toEqual({
      status: 'review-needed',
      reason,
    });
  });
});

describe('generic clause citation previews', () => {
  it.each([',', ';', ':'])(
    'previews a fully supported clause at %s with either exact span boundary',
    async (mark) => {
      const prefix = 'A separate calculation used $x$.\n\n';
      const neighbor = ' Our interface doubles throughput.';
      const prose = prefix + claim + mark + neighbor;
      for (const claimed of [claim, claim + mark]) {
        const preview = await previewAtClause(prose, claimed);
        if (preview.status !== 'proposed') throw new Error(preview.reason);
        const edits = preview.edits.filter((edit) => edit.file === 'body.tex');
        const position = prefix.length + claim.length;
        const citation = ' \\cite{' + preview.key + '}';
        expect(edits).toEqual([
          {
            file: 'body.tex',
            start: position,
            end: position,
            before: '',
            after: citation,
          },
        ]);
        expect(
          prose.slice(0, position) + edits[0]!.after + prose.slice(position),
        ).toBe(prefix + claim + citation + mark + neighbor);
      }
    },
  );

  it('inserts after the clause punctuation when the template says to', async () => {
    const prose = claim + ', while our interface doubles throughput.';
    const preview = await previewAtClause(prose, claim, {
      punctuation: 'after',
    });
    if (preview.status !== 'proposed') throw new Error(preview.reason);
    expect(preview.edits[0]).toMatchObject({
      start: claim.length + 1,
      end: claim.length + 1,
      before: '',
      after: ' \\cite{' + preview.key + '}',
    });
  });

  it('withholds a partially supported compound span', async () => {
    const prose = claim + ', while our interface doubles throughput.';
    await expect(
      previewAtClause(prose, prose, { support: 'partially-supported' }),
    ).resolves.toEqual({
      status: 'review-needed',
      reason: 'evidence-or-attribution-needs-review',
    });
  });

  it.each([
    ['a braced macro argument', '\\emph{', '}'],
    ['an optional macro argument', '\\section[', ']{Heading}'],
    ['inline TeX math', '$', '$'],
    ['display TeX math', '$$', '$$'],
    ['inline LaTeX math', '\\(', '\\)'],
    ['display LaTeX math', '\\[', '\\]'],
    ['a math environment', '\\begin{equation}', '\\end{equation}'],
  ])('withholds a clause insertion inside %s', async (_, prefix, suffix) => {
    const prose =
      prefix + claim + ', while our interface is different.' + suffix;
    await expect(previewAtClause(prose)).resolves.toEqual({
      status: 'review-needed',
      reason: 'ambiguous-insertion',
    });
  });
});
