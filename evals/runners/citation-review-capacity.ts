import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { runCitationReviewAgent } from '../agents/citation-review.js';
import type { CitationReviewAgentLimits } from '../agents/citation-review.js';
import {
  composeCitationReviewInstruction,
  genericCitationReviewInstruction,
} from '../agents/citation-review-instruction.js';
import { viewToolName } from '../agents/citation-review-views.js';
import {
  syntheticPaper,
  syntheticPaperShapes,
} from '../fixtures/synthetic-paper.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import { createOpenRouterModel } from '../../src/models/openrouter.js';
import type { ProjectSpendLedger } from '../../src/models/project-spend.js';
import {
  deterministicEvidencePort,
  ReviewSessions,
} from '../../src/review-ui/service.js';

/**
 * Offline whole-paper capacity rehearsal. A deterministic scripted driver acts
 * only on the model-visible context; the real MCP server, review core, views
 * and OpenRouter request encoding run with a fake transport and ledger.
 * No network, no inference, no spending. Establishes context capacity and
 * plumbing only, never review quality.
 */
export const capacityRehearsalVersion = 'citation-review-capacity@1';

export const capacityProfiles = {
  /** Foundation defaults: 24KB request, 32KB OpenRouter body. */
  default: {
    limits: {},
    maxBodyBytes: 32_000,
  },
  /** Explicit larger per-step context for whole-paper runs (a cost choice). */
  'whole-paper-40k': {
    limits: {
      maxContextBytes: 40_000,
      maxObservationBytes: 20_000,
    },
    maxBodyBytes: 48_000,
  },
} as const satisfies Record<
  string,
  { limits: Partial<CitationReviewAgentLimits>; maxBodyBytes: number }
>;
export type CapacityProfile = keyof typeof capacityProfiles;

const skillDir = new URL(
  '../../plugins/rai-citation-review/skills/review-citations/',
  import.meta.url,
);
export async function packagedInstruction() {
  const [skill, policy, tools] = await Promise.all(
    ['SKILL.md', 'references/policy.md', 'references/tools.md'].map((name) =>
      readFile(new URL(name, skillDir), 'utf8'),
    ),
  );
  return composeCitationReviewInstruction({
    skill: skill!,
    policy: policy!,
    tools: tools!,
  });
}

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const loose = z.record(z.string(), z.unknown());
const action = (tool = '', args: Record<string, unknown> = {}) =>
  JSON.stringify({
    action: tool ? 'call' : 'finish',
    tool,
    argumentsJson: JSON.stringify(args),
    summary: '',
  });
const contextSchema = z.object({
  sessionId: z.string(),
  revision: z.string(),
  activeClaim: z
    .object({ id: z.string(), claim: z.string() })
    .passthrough()
    .optional(),
  recent: z.array(z.object({ tool: z.string(), result: z.unknown() })),
});
const batchSchema = z.object({
  id: z.string(),
  paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
});
const reportViewSchema = z
  .object({
    view: z.literal('report'),
    coverage: z.object({ remaining: z.number() }),
    template: z.object({ id: z.string() }).nullable().optional(),
    counts: z.object({
      findings: z.number(),
      evidence: z.number(),
      previews: z.number(),
    }),
    pages: z.record(
      z.string(),
      z.object({ offset: z.number(), shown: z.number(), total: z.number() }),
    ),
    findings: z
      .array(z.object({ gap: z.object({ id: z.string() }).passthrough() }))
      .optional(),
    evidence: z
      .array(z.object({ id: z.string(), support: z.string() }).passthrough())
      .optional(),
    previews: z.array(z.object({ evidenceId: z.string() })).optional(),
  })
  .passthrough();

/**
 * Scripted capacity driver. Proposes the first plain, uncited
 * "(observation N)" sentence of each paragraph, then inspects, assesses and
 * previews `evidenceTarget` findings spread across the whole paper (so later
 * pages must be fetched), exports and finishes. It decides from the
 * model-visible context plus a small memory of what it already attempted, as
 * a model would from its recent history. The synthetic "supported" label is
 * plumbing only. Returns the next JSON action.
 */
export function capacityDriver(evidenceTarget: number) {
  let templateId: string | null = null,
    inspected = 0;
  const attemptedPreviews = new Set<string>();
  return (content: string): string => {
    const data = contextSchema.parse(JSON.parse(content));
    const ref = { sessionId: data.sessionId, revision: data.revision };
    const latest = data.recent.at(-1);
    const result = latest?.result;
    if (latest?.tool === 'rai_review_next_batch') {
      if (result === null) return action('rai_review_report', ref);
      const batch = batchSchema.parse(result);
      return action('rai_review_record_assessment', {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: data.revision,
          attribution: { host: 'offline-capacity', model: 'scripted' },
          paragraphs: batch.paragraphs.map((paragraph) => {
            const sentence = /[A-Z][^.\\{}$~]*?\(observation \d+\)/u.exec(
              paragraph.text,
            );
            const uncited =
              sentence !== null &&
              !paragraph.text
                .slice(sentence.index + sentence[0].length)
                .startsWith('~\\cite');
            return {
              paragraphId: paragraph.id,
              findings: uncited
                ? [
                    {
                      claim: sentence[0],
                      kind: 'uncited-claim',
                      reason: 'Synthetic capacity fixture.',
                      ambiguous: false,
                    },
                  ]
                : [],
            };
          }),
        },
      });
    }
    const candidates = z
      .object({
        view: z.literal('evidence-candidates'),
        complete: z.array(
          z
            .object({ id: z.string(), inspectedText: z.string().default('') })
            .passthrough(),
        ),
        candidates: z.array(z.object({ id: z.string() }).passthrough()),
      })
      .safeParse(result);
    if (candidates.success) {
      // Unresolved bibliography candidates carry no inspected text; assess the
      // first candidate whose complete inspected text was shown, or try to
      // assess an unshown one (the controller must refuse that).
      const shown = candidates.data.complete.findLast(
        (item) => item.inspectedText.length > 0,
      );
      const target =
        shown?.id ??
        candidates.data.candidates.find(
          (item) => (item as { inspectedBytes?: number }).inspectedBytes,
        )?.id;
      if (!target || !data.activeClaim) return action('rai_review_report', ref);
      const claim = data.activeClaim,
        text = shown?.inspectedText ?? 'unshown',
        length = Math.min(24, claim.claim.length),
        quote = Math.min(24, text.length);
      return action('rai_review_record_evidence_assessment', {
        ...ref,
        claimId: claim.id,
        evidenceId: target,
        assessment: {
          attribution: { host: 'offline-capacity', model: 'scripted' },
          answer: {
            label: 'supported',
            explanation: 'Synthetic capacity plumbing only.',
            sentenceQuotes: [
              { start: 0, end: length, text: claim.claim.slice(0, length) },
            ],
            abstractQuotes: [
              { start: 0, end: quote, text: text.slice(0, quote) },
            ],
          },
        },
      });
    }
    if (loose.parse(result ?? {}).view === 'export') return action();
    const report = reportViewSchema.safeParse(result);
    if (!report.success) return action('rai_review_report', ref);
    const view = report.data;
    templateId = view.template?.id ?? templateId;
    if (view.coverage.remaining > 0)
      return action('rai_review_next_batch', ref);
    const previewed = new Set(view.previews?.map((p) => p.evidenceId) ?? []);
    const pending = view.evidence?.find(
      (item) =>
        item.support === 'supported' &&
        !previewed.has(item.id) &&
        !attemptedPreviews.has(item.id),
    );
    if (pending && templateId) {
      attemptedPreviews.add(pending.id);
      return action('rai_review_preview_citation', {
        ...ref,
        claimId: pending.claimId,
        evidenceId: pending.id,
        templateId,
      });
    }
    const evidencePage = view.pages.evidence;
    if (
      evidencePage &&
      evidencePage.offset + evidencePage.shown < evidencePage.total
    )
      return action(viewToolName, {
        sessionId: ref.sessionId,
        view: 'evidence',
        offset: evidencePage.offset + evidencePage.shown,
      });
    const total = view.counts.findings;
    if (inspected < Math.min(evidenceTarget, total)) {
      const wanted = Math.min(
        total - 1,
        Math.floor(((inspected + 0.5) * total) / evidenceTarget),
      );
      const page = view.pages.findings;
      const finding =
        page && wanted >= page.offset && wanted < page.offset + page.shown
          ? view.findings?.[wanted - page.offset]
          : undefined;
      if (!finding)
        return action(viewToolName, {
          sessionId: ref.sessionId,
          view: 'findings',
          offset: wanted,
        });
      inspected++;
      return action('rai_review_inspect_evidence', {
        ...ref,
        claimId: finding.gap.id,
        input: {},
      });
    }
    return action('rai_review_export', ref);
  };
}

const ledger: ProjectSpendLedger = {
  reserve: async () => 'offline-capacity-reservation',
  markDispatched: async () => {},
  releaseUndispatched: async () => {},
  markUncertain: async () => {},
  settle: async () => {},
  snapshot: async () => ({
    capUsd: 1,
    priorSpentUsd: 0,
    spentUsd: 0,
    knownSpentUsd: 0,
    committedUsd: 0,
    blocked: false,
    entries: [],
  }),
};
const selection = {
  model: 'example/offline-capacity-v1',
  provider: 'Example/offline',
  inputUsdPerMillionTokens: 1,
  outputUsdPerMillionTokens: 1,
  inputTokenCeiling: 100_000,
} as const;

/** One offline rehearsal. Returns content-free metrics plus private details. */
export async function runCapacityRehearsal(options: {
  shape: keyof typeof syntheticPaperShapes;
  mode: 'generic' | 'rai';
  profile: CapacityProfile;
  evidenceTarget?: number;
  abstractBytes?: number;
  limits?: Partial<CitationReviewAgentLimits>;
}) {
  const paper = syntheticPaper(options.shape);
  const instruction = await packagedInstruction();
  const profile = capacityProfiles[options.profile];
  const abstract = 'Synthetic source abstract sentence for capacity checks. '
    .repeat(400)
    .slice(0, options.abstractBytes ?? 1_400);
  const record = {
    title: 'Synthetic capacity source',
    authors: ['Fixture Author'],
    year: 2026,
    venue: 'Fixture',
    type: 'journal-article',
    doi: '10.0000/capacity',
    arxivId: null,
    source: 'offline-fixture',
    sourceUrl: 'https://example.invalid/capacity',
    retrievedAt: '2026-11-28T00:00:00Z',
    abstract,
  };
  // Cited synthetic works resolve to matching records with the same abstract;
  // anything else resolves to the selected capacity source.
  const cited = (doi?: string) => {
    const ref = paper.references.find((item) => item.doi === doi);
    return ref
      ? {
          ...record,
          title: ref.title,
          authors: ref.authors,
          year: ref.year,
          venue: ref.venue,
          type: 'proceedings-article',
          doi: ref.doi,
        }
      : record;
  };
  const resolver = {
    lookupById: async (input: { doi?: string }) => ({
      status: 'found' as const,
      records: [cited(input.doi)],
    }),
    lookupByEntry: async (input: { title?: string }) => ({
      status: 'found' as const,
      records: [
        cited(paper.references.find((ref) => ref.title === input.title)?.doi),
      ],
    }),
  };
  const sessions = new ReviewSessions({
    template: {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: [],
    },
    evidence: deterministicEvidencePort({
      selected: [
        {
          reference: {
            title: record.title,
            doi: record.doi,
            authors: record.authors,
            year: record.year,
          },
        },
      ],
      resolution: {
        resolvers: { crossref: resolver },
        cache: { read: async () => undefined, write: async () => {} },
      },
    }),
  });
  const server = createCitationReviewServer(sessions),
    client = new Client({ name: 'offline-capacity', version: '1' }),
    [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  const drive = capacityDriver(options.evidenceTarget ?? 3);
  const wireBytes: number[] = [],
    observations: string[] = [],
    batchTexts: string[] = [],
    toolResults: { name: string; output: unknown }[] = [];
  const transport: typeof fetch = async (_url, init) => {
    const body = String(init?.body);
    wireBytes.push(Buffer.byteLength(body));
    const wire = z
      .object({
        messages: z.array(z.object({ content: z.string() })),
      })
      .parse(JSON.parse(body));
    const content = wire.messages.at(-1)!.content;
    const parsed = contextSchema.parse(JSON.parse(content));
    // Session, batch, generation and preview IDs are random per session;
    // normalize opaque hex identifiers so modes can be compared by content.
    observations.push(
      sha256(
        JSON.stringify({
          activeClaim: parsed.activeClaim,
          recent: parsed.recent,
        }).replace(/[a-f0-9]{32}(?:[a-f0-9]{32})?/g, 'ID'),
      ),
    );
    const latest = parsed.recent.at(-1);
    if (latest?.tool === 'rai_review_next_batch' && latest.result)
      batchTexts.push(
        ...batchSchema.parse(latest.result).paragraphs.map((p) => p.text),
      );
    return Response.json({
      model: selection.model,
      choices: [
        {
          finish_reason: 'stop',
          message: { role: 'assistant', content: drive(content) },
        },
      ],
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
        cost: 0,
        is_byok: false,
      },
    });
  };
  const model = createOpenRouterModel({
    apiKey: 'FAKE_OFFLINE_ONLY',
    configuration: {
      models: { small: selection, mid: selection, flagship: selection },
    },
    ledger,
    fetch: transport,
    maxBodyBytes: profile.maxBodyBytes,
  });
  const started = performance.now();
  try {
    const result = await runCitationReviewAgent({
      draft: paper.draft,
      model,
      tools: {
        listTools: (signal) => client.listTools({}, { signal }),
        callTool: async (input, signal) => {
          const output = await client.callTool(input, undefined, { signal });
          toolResults.push({ name: input.name, output });
          return output;
        },
      },
      instruction:
        options.mode === 'rai'
          ? {
              mode: 'rai',
              version: instruction.version,
              text: instruction.text,
            }
          : { mode: 'generic' },
      limits: {
        maxModelSteps: 400,
        maxToolCalls: 800,
        deadlineMs: 600_000,
        ...profile.limits,
        ...options.limits,
      },
    });
    const report = loose.parse(result.report ?? {});
    const listLength = (key: string) =>
      Array.isArray(report[key]) ? (report[key] as unknown[]).length : 0;
    const views = result.trace.filter((entry) => entry.kind === 'view');
    return {
      metrics: {
        version: capacityRehearsalVersion,
        evidenceLevel: 'offline-scripted-no-inference',
        fixture: {
          version: paper.version,
          shape: paper.shape,
          ...paper.stats,
        },
        mode: options.mode,
        instructionSha256:
          options.mode === 'rai'
            ? instruction.sha256
            : genericCitationReviewInstruction.version,
        profile: options.profile,
        maxBodyBytes: profile.maxBodyBytes,
        agent: result.version,
        views: result.views,
        status: result.status,
        reason: result.reason,
        coverage: result.report?.coverage ?? null,
        modelSteps: result.modelSteps,
        toolCalls: result.toolCalls,
        viewCalls: result.viewCalls,
        viewErrors: views.filter((entry) => entry.status === 'error').length,
        controllerErrors: result.controllerErrors,
        findings: listLength('findings'),
        evidence: listLength('evidence'),
        previews: listLength('previews'),
        previewRefusals: Object.fromEntries(
          [
            ...toolResults
              .filter((call) => call.name === 'rai_review_preview_citation')
              .map(
                (call) =>
                  z
                    .object({
                      structuredContent: z.object({
                        result: z.object({ reason: z.string() }),
                      }),
                    })
                    .safeParse(call.output).data?.structuredContent.result
                    .reason,
              )
              .filter((reason): reason is string => !!reason)
              .reduce(
                (counts, reason) =>
                  counts.set(reason, (counts.get(reason) ?? 0) + 1),
                new Map<string, number>(),
              ),
          ].sort(),
        ),
        evidenceTooLargeForContext: result.evidenceTooLargeForContext.length,
        context: result.context,
        maxWireBytes: wireBytes.length ? Math.max(...wireBytes) : 0,
        /** Sum of encoded request bodies: the input a paid run would send. */
        totalWireBytes: wireBytes.reduce((sum, value) => sum + value, 0),
        elapsedMs: Math.round(performance.now() - started),
        paidCalls: 0,
        usd: 0,
      },
      /** Private test details; never write these to shared artifacts. */
      details: {
        result,
        observations,
        batchTexts,
        paper,
        wireBytes,
        toolResults,
      },
    };
  } finally {
    await client.close();
    await server.close();
    sessions.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const runs = [];
  for (const profile of Object.keys(capacityProfiles) as CapacityProfile[])
    for (const shape of Object.keys(
      syntheticPaperShapes,
    ) as (keyof typeof syntheticPaperShapes)[])
      for (const mode of ['generic', 'rai'] as const)
        runs.push(
          (await runCapacityRehearsal({ shape, mode, profile })).metrics,
        );
  process.stdout.write(JSON.stringify({ runs }, null, 2) + '\n');
}
