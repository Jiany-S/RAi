import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Draft, Gap, Scan } from '../../references/audit/scan.js';
import {
  compareScans,
  draftRevision,
  scanCitationGaps,
} from '../../references/audit/scan.js';
import type {
  EvidenceDependencies,
  SourceEvidence,
} from '../../references/audit/evidence.js';
import { findSourceEvidence } from '../../references/audit/evidence.js';
import type { ConfirmedTemplate } from '../../references/audit/format.js';
import { formatCitation } from '../../references/audit/format.js';

const id = z.string().regex(/^[a-f0-9]{64}$/);
const reply = (structuredContent: Record<string, unknown>) => ({
  structuredContent,
  content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }],
});
const readOnly = { readOnlyHint: true, destructiveHint: false };

/** One authorized local review session. The host owns the draft and review decisions. */
export function createCitationAuditServer(options: {
  draft: Draft;
  dependencies: EvidenceDependencies;
  template?: ConfirmedTemplate;
  timeoutMs?: number;
}) {
  const server = new McpServer({
    name: 'rai-citation-audit',
    version: '0.1.0',
  });
  const timeout = options.timeoutMs ?? 300000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 300000)
    throw new Error('INVALID_AUDIT_DEADLINE');
  const snapshot = (draft: Draft): Draft => ({
    ...draft,
    sources: { ...draft.sources },
  });
  let draft = snapshot(options.draft),
    revision = draftRevision(draft);
  let prior: Gap[] | undefined;
  let scan: Scan | undefined;
  let running: Promise<Scan> | undefined;
  let generation = new AbortController();
  const sourcesFound = new Map<string, SourceEvidence>();
  const rejected = new Set<string>();
  const rejectionKey = (
    file: string,
    claim: string,
    kind: string,
    context: string,
    evidence: SourceEvidence,
  ) =>
    JSON.stringify([
      file,
      claim,
      kind,
      context,
      evidence.record?.doi,
      evidence.record?.arxivId,
      evidence.scope,
      evidence.passage?.text,
      evidence.passage?.locator,
    ]);
  const signalFor = (caller: AbortSignal) =>
    AbortSignal.any([caller, generation.signal, AbortSignal.timeout(timeout)]);

  server.registerTool(
    'scan_citation_gaps',
    {
      description:
        'Review the configured draft revision for missing or incomplete citations.',
      annotations: readOnly,
      inputSchema: { revision: id },
    },
    async (input, extra) => {
      const currentGeneration = generation;
      if (input.revision !== revision)
        return reply({ status: 'stale-revision', revision });
      if (!scan) {
        const batch = (running ??= scanCitationGaps(
          draft,
          options.dependencies.model,
          signalFor(extra.signal),
        ));
        let result: Scan;
        try {
          result = await batch;
        } finally {
          if (running === batch) running = undefined;
        }
        if (generation !== currentGeneration || result.revision !== revision)
          return reply({ status: 'stale-revision', revision });
        scan = result;
      }
      const { assessed, ...report } = scan;
      return reply({
        ...report,
        assessedParagraphs: assessed.length,
        ...(prior ? { changes: compareScans(prior, scan) } : {}),
      });
    },
  );

  server.registerTool(
    'find_source_evidence',
    {
      description:
        'Find and inspect sources for a flagged claim. Any supplied search terms are sent only to the configured scholarly search.',
      annotations: { ...readOnly, openWorldHint: true },
      inputSchema: {
        revision: id,
        claimId: id,
        searchTerms: z.string().trim().min(1).max(240).optional(),
      },
    },
    async (input, extra) => {
      const currentGeneration = generation;
      if (input.revision !== revision)
        return reply({ status: 'stale-revision', revision });
      const gap = scan?.findings.find((item) => item.id === input.claimId);
      if (!gap) return reply({ status: 'claim-not-found', revision });
      const result = await findSourceEvidence(
        draft,
        gap,
        options.dependencies,
        signalFor(extra.signal),
        input.searchTerms,
      );
      if (generation !== currentGeneration || input.revision !== revision)
        return reply({ status: 'stale-revision', revision });
      for (const candidate of result.candidates)
        sourcesFound.set(candidate.id, candidate);
      return reply({
        ...result,
        candidates: result.candidates.map((candidate) => ({
          ...candidate,
          previouslyRejected: rejected.has(
            rejectionKey(
              gap.file,
              gap.claim,
              gap.kind,
              gap.contextHash,
              candidate,
            ),
          ),
        })),
      });
    },
  );

  server.registerTool(
    'format_citation',
    {
      description:
        'Preview a citation addition using an assessed source and the configured venue template.',
      annotations: readOnly,
      inputSchema: {
        revision: id,
        claimId: id,
        evidenceId: id,
        templateId: z.string().max(160),
      },
    },
    async (input) => {
      if (input.revision !== revision)
        return reply({ status: 'stale-revision', revision });
      if (!options.template || input.templateId !== options.template.id)
        return reply({ status: 'review-needed', reason: 'confirm-template' });
      const gap = scan?.findings.find((item) => item.id === input.claimId);
      const evidence = sourcesFound.get(input.evidenceId);
      if (!gap || !evidence)
        return reply({ status: 'review-needed', reason: 'evidence-not-found' });
      if (
        rejected.has(
          rejectionKey(
            gap.file,
            gap.claim,
            gap.kind,
            gap.contextHash,
            evidence,
          ),
        )
      )
        return reply({
          status: 'review-needed',
          reason: 'previously-rejected',
        });
      return reply(formatCitation(draft, gap, evidence, options.template));
    },
  );

  return {
    server,
    get revision() {
      return revision;
    },
    /** Called by the host after an intentional edit, not writable by the agent. */
    updateDraft(updated: Draft) {
      const next = snapshot(updated);
      const nextRevision = draftRevision(next);
      if (nextRevision === revision) return revision;
      generation.abort();
      generation = new AbortController();
      draft = next;
      revision = nextRevision;
      if (scan) {
        if (prior) {
          const { remaining, new: introduced } = compareScans(prior, scan);
          prior = [...remaining, ...introduced];
        } else prior = scan.findings;
      }
      scan = undefined;
      running = undefined;
      sourcesFound.clear();
      return revision;
    },
    rejectSuggestion(claimId: string, evidenceId: string) {
      const gap = scan?.findings.find((item) => item.id === claimId);
      const evidence = sourcesFound.get(evidenceId);
      if (!gap || !evidence || evidence.claimId !== gap.id) return false;
      rejected.add(
        rejectionKey(gap.file, gap.claim, gap.kind, gap.contextHash, evidence),
      );
      return true;
    },
  };
}
