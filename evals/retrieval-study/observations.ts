import { z } from 'zod';
import {
  spanOverlap,
  SPAN_OVERLAP_THRESHOLD,
} from '../benchmarks/citation-review/score.js';
import {
  parseRelayResponse,
  RelayError,
  RELAY_LIMITS,
} from '../../scripts/citation-review-relay.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import { draftInput } from '../../src/review-ui/contracts.js';
import { createSnapshotSourceAccess } from '../../src/review-ui/source-snapshot.js';
import { decode } from './capture.js';

const words = z
  .string()
  .min(1)
  .refine((value) => !!value.trim());
const position = z.int().nonnegative();
const span = { start: position, end: position };
const quotedText = z.object({
  text: words,
  start: position.optional(),
  end: position.optional(),
});
const gapKinds = [
  'uncited-claim',
  'partial-claim',
  'missing-credit',
  'original-attribution',
  'possible-omission',
] as const;
const fileCheck = z.object({
  file: words,
  paragraphId: words.nullish(),
  claim: quotedText.extend({
    start: z.int().optional(),
    end: z.int().optional(),
  }),
  issueType: z.enum([
    ...gapKinds,
    'wrong-source',
    'metadata-version',
    'claim-support',
    'other',
  ]),
  disposition: z.enum(['problem', 'no-issue', 'unresolved']),
  identity: z.enum(['not-checked', 'consistent', 'conflicting', 'unconfirmed']),
  support: z.enum([
    'supported',
    'partially-supported',
    'unsupported',
    'not-enough-evidence',
    'not-assessed',
  ]),
  sourceEvidence: z.array(
    z.object({
      work: words,
      sourceId: words.nullish(),
      version: z.union([words, z.int().positive()]).nullish(),
      scope: z.enum(['abstract-only', 'full-text-passage']),
      quote: quotedText,
      locator: words,
    }),
  ),
  citedKeys: z.array(words).optional(),
  reason: words,
  proposedFix: z.string().nullable(),
  remainingDecision: z.string().nullable(),
});
const finalReview = z.object({
  kind: z.literal('final-review'),
  coverage: z.object({
    basis: z.enum(['self-reported', 'server-report']),
    reportedAssessed: position,
    reportedTotal: position,
    assessedParagraphIds: z.array(words),
    deferredParagraphIds: z.array(words),
    limitations: z.array(z.string()),
  }),
  checks: z.array(z.unknown()),
  limitations: z.array(z.string()),
});
export const pairInput = z.strictObject({
  id: words,
  file: words,
  key: words,
  ...span,
});
type Pair = z.infer<typeof pairInput>;
type Quote = z.infer<typeof quotedText>;

export function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function inspectReply(bytes: Buffer) {
  if (bytes.length > RELAY_LIMITS.responseBytes)
    return { raw: null, error: 'RESPONSE_LIMIT', finalIntent: false };
  let text: string;
  try {
    text = decode(bytes);
  } catch {
    return { raw: null, error: 'INVALID_UTF8', finalIntent: false };
  }
  try {
    const raw: unknown = parseRelayResponse(text);
    return {
      raw,
      error: null,
      finalIntent: object(raw)?.kind === 'final-review',
    };
  } catch (cause) {
    if (!(cause instanceof RelayError)) throw cause;
    // Intent signal only. The relay parser's rejection and the raw bytes stand.
    const labeled =
      /^\s*\{\s*"kind"\s*:\s*"final-review"/u.test(text) ||
      /(?:^|\r?\n)[ \t]*```(?:json)?\r?\n\s*\{\s*"kind"\s*:\s*"final-review"/u.test(
        text,
      );
    return { raw: null, error: cause.code, finalIntent: labeled };
  }
}

function locate(
  text: string,
  quote: Quote,
  paragraph?: { start: number; end: number },
  correctUniqueClaim = false,
) {
  const first = text.indexOf(quote.text);
  if (first < 0) return null;
  const next = text.indexOf(quote.text, first + 1);
  if (correctUniqueClaim && next < 0)
    return { start: first, end: first + quote.text.length };
  if (quote.start !== undefined || quote.end !== undefined) {
    if (
      quote.start === undefined ||
      quote.end === undefined ||
      quote.start < 0 ||
      quote.end !== quote.start + quote.text.length ||
      text.slice(quote.start, quote.end) !== quote.text ||
      (paragraph &&
        (quote.start < paragraph.start || quote.end > paragraph.end))
    )
      return null;
    return { start: quote.start, end: quote.end };
  }
  if (next < 0) return { start: first, end: first + quote.text.length };
  if (!paragraph) return null;
  const start = text.indexOf(quote.text, paragraph.start);
  const end = start + quote.text.length;
  if (start < 0 || end > paragraph.end) return null;
  const another = text.indexOf(quote.text, start + 1);
  return another >= 0 && another + quote.text.length <= paragraph.end
    ? null
    : { start, end };
}

type ProvenanceCheck = 'match' | 'mismatch' | 'uncheckable';

function workIdentity(work: string) {
  const normalized = work.trim().toLowerCase();
  const arxiv = /^(arxiv:.+?)(v[1-9]\d*)?$/u.exec(normalized);
  return {
    identity: arxiv?.[1] ?? normalized,
    version: arxiv?.[2] ?? null,
  };
}

function compareProvenance(
  reported: string,
  frozen: string | null,
): ProvenanceCheck {
  return frozen === null
    ? 'uncheckable'
    : reported === frozen
      ? 'match'
      : 'mismatch';
}

type LocatorKind =
  'page' | 'section' | 'source-window' | 'selection' | 'free-text';

function normalizeSection(value: string) {
  return value
    .trim()
    .replace(/\.$/u, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase();
}

function checkLocator(
  reported: string,
  frozen:
    | {
        sourceId: string;
        sourceTextSha256: string;
        section?: string;
        page?: number;
        kind: 'source-text' | 'abstract';
      }
    | undefined,
  textLength: number | undefined,
  span: { start: number; end: number } | null,
) {
  const locator = reported.trim();
  const section =
    frozen?.section === undefined ? null : normalizeSection(frozen.section);
  const numberedTitle =
    /^(?:section:? )?(\d+(?:\.\d+)*)(?=$|[ :)-]|\.(?!\d))/u.exec(section ?? '');
  const sectionNumber = numberedTitle?.[1] ?? null;
  const unnumberedTitle = numberedTitle
    ? section?.slice(numberedTitle[0].length).replace(/^[ .:)-]+/u, '')
    : undefined;
  const knownSection = (value: string) => {
    const name = normalizeSection(value);
    return (
      name === section ||
      (!!unnumberedTitle && name === unnumberedTitle) ||
      (frozen?.kind === 'abstract' && name === 'abstract')
    );
  };
  const slashParts = locator.split(/\s+\/\s+/u);
  const toolSectionIndex =
    (slashParts.length === 2 || slashParts.length === 3) &&
    /^selection\s+[a-f0-9]{64}$/iu.test(slashParts.at(-1)!)
      ? slashParts.length - 2
      : -1;
  const parts = (
    knownSection(locator)
      ? [locator]
      : slashParts.length > 1
        ? slashParts
        : locator.split(/\s*,\s*/u)
  ).map((value, index) => {
    const part = (kind: LocatorKind, status: ProvenanceCheck) => ({
      kind,
      reported: value,
      status,
    });
    if (knownSection(value)) return part('section', 'match');
    const page = /^(?:page|p\.?)\s+(\d+)\.?$/iu.exec(value);
    if (page)
      return part(
        'page',
        compareProvenance(
          String(Number(page[1])),
          frozen?.page === undefined ? null : String(frozen.page),
        ),
      );
    const window =
      /^Source (\S+) sha256 ([a-f0-9]{64}) UTF16 (\d+):(\d+)$/iu.exec(value);
    if (window) {
      if (!frozen || textLength === undefined)
        return part('source-window', 'uncheckable');
      const start = Number(window[3]);
      const end = Number(window[4]);
      return part(
        'source-window',
        window[1] === frozen.sourceId &&
          window[2]!.toLowerCase() === frozen.sourceTextSha256 &&
          start < end &&
          end <= textLength &&
          (!span || (start <= span.start && end >= span.end))
          ? 'match'
          : 'mismatch',
      );
    }
    if (/^selection\s+\S/iu.test(value))
      return part('selection', 'uncheckable');
    const normalized = normalizeSection(value);
    const explicitName = /^section\s*:\s*(\S.*)$/u.exec(normalized)?.[1];
    const looseName =
      /^section (\S.*)$/u.exec(normalized)?.[1] ??
      /^(\S.*) section$/u.exec(normalized)?.[1];
    const name = explicitName ?? looseName ?? normalized;
    if (/^\d+(?:\.\d+)*$/u.test(name))
      return part('section', compareProvenance(name, sectionNumber));
    if (explicitName || looseName || index === toolSectionIndex) {
      if (knownSection(name)) return part('section', 'match');
      return part(
        'section',
        explicitName || index === toolSectionIndex
          ? compareProvenance(name, section)
          : 'uncheckable',
      );
    }
    return part('free-text', 'uncheckable');
  });
  const status: ProvenanceCheck = parts.some(
    (part) => part.status === 'mismatch',
  )
    ? 'mismatch'
    : parts.some((part) => part.status === 'match')
      ? 'match'
      : 'uncheckable';
  const matched = (kind: LocatorKind) =>
    parts.some((part) => part.kind === kind && part.status === 'match');
  const grounding =
    status !== 'match'
      ? null
      : matched('section')
        ? ('section-confirmed' as const)
        : matched('page')
          ? ('page-level' as const)
          : ('source-window' as const);
  return { status, parts, grounding };
}

export function prepareInputs(
  rawDraft: unknown,
  rawSnapshot: unknown,
  revision: string,
  pairs?: Pair[],
) {
  const draft = draftInput.parse(rawDraft);
  const prepared = prepareCitationParagraphs({
    sources: draft.sources,
    ...(draft.root === undefined ? {} : { root: draft.root }),
  });
  if (prepared.revision !== revision)
    throw new Error('PLAN_DRAFT_REVISION_MISMATCH');
  const paragraphs = new Map(
    prepared.paragraphs.map((paragraph) => [paragraph.id, paragraph]),
  );
  const access = createSnapshotSourceAccess(rawSnapshot);
  const metadata = new Map(
    access.corpus.metadata().documents.map((item) => [item.sourceId, item]),
  );
  const units = new Map(
    access.documents.map((document) => [document.sourceId, document]),
  );
  const pairsBySpan = new Map<string, Pair[]>();
  const pairIds = new Set<string>();
  const spanKey = (file: string, start: number, end: number) =>
    JSON.stringify([file, start, end]);
  for (const pair of pairs ?? []) {
    if (
      pairIds.has(pair.id) ||
      pair.end <= pair.start ||
      !prepared.paragraphs.some(
        (paragraph) =>
          paragraph.file === pair.file &&
          pair.start >= paragraph.start &&
          pair.end <= paragraph.end &&
          paragraph.citationKeys.includes(pair.key),
      )
    )
      throw new Error('INVALID_PLANNED_CITED_PAIR');
    pairIds.add(pair.id);
    const key = spanKey(pair.file, pair.start, pair.end);
    const siblings = pairsBySpan.get(key) ?? [];
    if (siblings.some((row) => row.key === pair.key))
      throw new Error('DUPLICATE_PLANNED_CITED_PAIR');
    pairsBySpan.set(key, [...siblings, pair]);
  }

  function checkRow(raw: unknown, index: number) {
    const parsed = fileCheck.safeParse(raw);
    if (!parsed.success)
      return {
        index,
        status: 'invalid-check' as const,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path,
          code: issue.code,
        })),
      };
    const check = parsed.data;
    const text = Object.hasOwn(draft.sources, check.file)
      ? draft.sources[check.file]
      : undefined;
    const hint = check.paragraphId
      ? paragraphs.get(check.paragraphId)
      : undefined;
    const location =
      text === undefined
        ? null
        : locate(
            text,
            check.claim,
            hint?.file === check.file ? hint : undefined,
            true,
          );
    if (!location)
      return {
        index,
        status: 'unlocated' as const,
        check,
        reason: text === undefined ? 'UNKNOWN_FILE' : 'CLAIM_SPAN_UNRESOLVED',
      };

    const { start: suppliedStart, end: suppliedEnd } = check.claim;
    const suppliedOffsets =
      suppliedStart === undefined && suppliedEnd === undefined
        ? null
        : {
            start: suppliedStart ?? null,
            end: suppliedEnd ?? null,
            status:
              suppliedStart === location.start && suppliedEnd === location.end
                ? 'agreed'
                : 'disagreed',
          };
    const paragraph = prepared.paragraphs.find(
      (item) =>
        item.file === check.file &&
        location.start >= item.start &&
        location.end <= item.end,
    );
    const candidates = (pairs ?? [])
      .flatMap((pair) => {
        const overlap = spanOverlap(
          { file: check.file, ...location },
          pair,
          SPAN_OVERLAP_THRESHOLD,
        );
        return overlap === null ? [] : [{ pair, overlap }];
      })
      .sort((left, right) => right.overlap - left.overlap);
    const reportedKeys = [...new Set(check.citedKeys ?? [])];
    const matched: typeof candidates = [];
    let ambiguous = check.citedKeys === undefined && candidates.length > 1;
    let unmatched = false;
    if (check.citedKeys === undefined && candidates.length === 1)
      matched.push(candidates[0]!);
    for (const key of reportedKeys) {
      const [best, runnerUp] = candidates.filter(
        ({ pair }) => pair.key === key,
      );
      if (!best) unmatched = true;
      else if (best.overlap === runnerUp?.overlap) ambiguous = true;
      else matched.push(best);
    }
    const binding = ambiguous
      ? 'ambiguous'
      : unmatched
        ? 'unmatched-keys'
        : matched.length
          ? 'bound'
          : 'unbound';
    const citedContext =
      candidates.length > 0 || !!paragraph?.citationKeys.length;
    const listedOnly =
      check.issueType === 'metadata-version' || check.issueType === 'other';
    const gapKind =
      check.disposition === 'problem'
        ? (gapKinds.find((kind) => kind === check.issueType) ?? null)
        : null;
    const citationVerdict =
      check.issueType === 'wrong-source' && check.disposition === 'problem'
        ? 'wrong-work'
        : !citedContext
          ? null
          : check.disposition === 'no-issue'
            ? 'appropriate'
            : check.disposition === 'unresolved'
              ? 'unsure'
              : null;
    const verification =
      !listedOnly &&
      citedContext &&
      (check.issueType === 'wrong-source' ||
        check.issueType === 'claim-support' ||
        check.support !== 'not-assessed');
    return {
      index,
      status: 'located' as const,
      check,
      location: {
        file: check.file,
        ...location,
        paragraphId: paragraph?.id ?? null,
      },
      suppliedOffsets,
      gapKind,
      listedOnly,
      citationVerdict,
      verification,
      citationBinding: {
        status: binding,
        pairIds: matched.map(({ pair }) => pair.id),
        candidateIds: candidates.map(({ pair }) => pair.id),
        matches: matched.map(({ pair, overlap }) => ({
          pairId: pair.id,
          key: pair.key,
          overlap,
        })),
      },
      evidence: check.sourceEvidence.map((evidence) => {
        const unit = evidence.sourceId
          ? units.get(evidence.sourceId)
          : undefined;
        const bound = unit ? metadata.get(unit.sourceId) : undefined;
        const span = unit ? locate(unit.text, evidence.quote) : null;
        const locator = checkLocator(
          evidence.locator,
          bound,
          unit?.text.length,
          span,
        );
        const reportedWork = workIdentity(evidence.work);
        const frozenWork = bound ? workIdentity(bound.work) : null;
        const explicitVersion =
          evidence.version == null
            ? null
            : String(evidence.version)
                .trim()
                .toLowerCase()
                .replace(/^(\d+)$/u, 'v$1');
        const version = explicitVersion ?? reportedWork.version;
        const scope = bound
          ? bound.kind === 'abstract'
            ? 'abstract-only'
            : 'full-text-passage'
          : null;
        return {
          sourceId: unit?.sourceId ?? null,
          grounded: span !== null,
          span,
          locatorParts: locator.parts,
          locatorGrounding: locator.grounding,
          reported: {
            work: evidence.work,
            version: evidence.version ?? reportedWork.version,
            scope: evidence.scope,
            locator: evidence.locator,
          },
          frozen: {
            work: bound?.work ?? null,
            version: frozenWork?.version ?? null,
            scope,
            locator:
              bound && unit
                ? {
                    section: bound.section ?? null,
                    page: bound.page ?? null,
                    sourceTextSha256: bound.sourceTextSha256,
                    utf16Length: unit.text.length,
                  }
                : null,
          },
          provenance: {
            work: compareProvenance(
              reportedWork.identity,
              frozenWork?.identity ?? null,
            ),
            version:
              explicitVersion !== null &&
              reportedWork.version !== null &&
              explicitVersion !== reportedWork.version
                ? ('mismatch' as const)
                : version === null && frozenWork?.version == null
                  ? ('not-applicable' as const)
                  : version === null
                    ? ('uncheckable' as const)
                    : compareProvenance(version, frozenWork?.version ?? null),
            scope: compareProvenance(evidence.scope, scope),
            locator: locator.status,
          },
        };
      }),
    };
  }

  function observe(reply: ReturnType<typeof inspectReply>) {
    const invalid = (reason: string) => ({
      status: 'invalid' as const,
      reason,
      paragraphs: null,
      citedClaims: null,
      checks: [],
    });
    if (reply.error) return invalid(reply.error);
    const parsed = finalReview.safeParse(reply.raw);
    if (!parsed.success) return invalid('INVALID_REPLY_SHAPE');
    const { coverage, checks, limitations } = parsed.data;
    const assessed = [...new Set(coverage.assessedParagraphIds)];
    const known = assessed.filter((id) => paragraphs.has(id));
    const rows = checks.map(checkRow);
    const reportedPairIds = [
      ...new Set(
        rows.flatMap((row) =>
          row.status === 'located' &&
          row.citationBinding.status === 'bound' &&
          (row.verification ||
            (!row.listedOnly && row.citationVerdict !== null))
            ? row.citationBinding.pairIds
            : [],
        ),
      ),
    ];
    return {
      status: 'valid' as const,
      limitations,
      paragraphs: {
        reported: coverage,
        assessedIds: known,
        unknownAssessedIds: assessed.filter((id) => !paragraphs.has(id)),
        assessed: known.length,
        planned: paragraphs.size,
        status: known.length === paragraphs.size ? 'complete' : 'incomplete',
        draftLimitations: prepared.limitations,
      },
      citedClaims: {
        reportedPairIds,
        reported: pairs === undefined ? null : reportedPairIds.length,
        planned: pairs?.length ?? null,
      },
      checks: rows,
    };
  }
  return {
    observe,
    planned: {
      paragraphs: paragraphs.size,
      citedClaims: pairs?.length ?? null,
    },
  };
}
