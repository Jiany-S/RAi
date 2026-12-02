import { createHash } from 'node:crypto';
import { z } from 'zod';

/**
 * Typed, model-visible views of server-held citation-review results.
 *
 * Views never shorten an exact claim, paragraph or inspected passage. A list
 * that does not fit is paginated with explicit offsets and totals; an item that
 * cannot fit at all is listed with its byte size and hash and reported as a
 * context limit. Full results stay in controller memory (and on the server),
 * never in the model context by default.
 */
export const citationReviewViewVersion = 'citation-review-views@2';
export const viewToolName = 'rai_view_page';

const hex64 = z.string().regex(/^[a-f0-9]{64}$/);
export const listNames = [
  'findings',
  'evidence',
  'previews',
  'decisions',
] as const;
export type ListName = (typeof listNames)[number];
export const viewInput = z.strictObject({
  sessionId: z.string().regex(/^[a-f0-9]{32}$/),
  view: z.enum([...listNames, 'context', 'evidence-item']),
  offset: z.int().min(0).max(10_000).optional(),
  claimId: hex64.optional(),
  evidenceId: hex64.optional(),
});
export type ViewInput = z.infer<typeof viewInput>;
export const viewToolDescriptor = {
  name: viewToolName,
  description:
    'Read-only controller views of results already returned; no server call. findings|evidence|previews|decisions pages a list from offset. deferred=true means request that list at offset. nextOffset always advances; an item that cannot fit stops with context-limit. context returns claimId surroundings; evidence-item returns complete evidenceId text.',
  inputSchema: z.toJSONSchema(viewInput) as Record<string, unknown>,
};

/**
 * Bytes a value occupies inside the request: the model context is JSON carried
 * as a string inside the request JSON, so quotes and backslashes are escaped.
 */
export const contextBytes = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(JSON.stringify(value) ?? '')) - 2;
const bytes = contextBytes;
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const record = z.record(z.string(), z.unknown());
const object = (value: unknown): Record<string, unknown> => {
  const parsed = record.safeParse(value);
  return parsed.success ? parsed.data : {};
};
const array = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];
const pick = (value: unknown, keys: readonly string[]) => {
  const source = object(value);
  return Object.fromEntries(
    keys.filter((key) => key in source).map((key) => [key, source[key]]),
  );
};

/** Exact server gap fields the model needs to act on a finding. */
const gapKeys = [
  'id',
  'revision',
  'file',
  'line',
  'start',
  'end',
  'claim',
  'kind',
  'ambiguous',
  'reason',
  'citationKeys',
] as const;
export const findingSummary = (finding: unknown) => ({
  gap: pick(object(finding).gap, gapKeys),
  ...pick(finding, ['status', 'batchId', 'decision']),
});

export function evidenceSummary(evidence: unknown) {
  const item = object(evidence);
  const text =
    typeof item.inspectedText === 'string' ? item.inspectedText : null;
  return {
    ...pick(item, [
      'id',
      'claimId',
      'identity',
      'relevance',
      'scope',
      'support',
      'role',
      'limitations',
    ]),
    record: pick(item.record, ['title', 'year', 'doi', 'arxivId', 'venue']),
    inspectedBytes: text === null ? 0 : Buffer.byteLength(text),
    ...(text === null ? {} : { inspectedSha256: sha256(text) }),
    assessed: item.attribution !== undefined && item.attribution !== null,
  };
}

/**
 * Complete evidence item. The only change is lossless: a passage that is
 * exactly a slice of inspectedText is shown by offsets instead of repeated.
 */
export function evidenceItem(evidence: unknown) {
  const item = { ...object(evidence) };
  const passage = object(item.passage);
  if (
    typeof item.inspectedText === 'string' &&
    typeof passage.text === 'string' &&
    typeof passage.start === 'number' &&
    typeof passage.end === 'number' &&
    item.inspectedText.slice(passage.start, passage.end) === passage.text
  ) {
    const rest: Record<string, unknown> = { ...passage };
    delete rest.text;
    item.passage = { ...rest, textIsInspectedTextSlice: true };
  }
  return item;
}

const reportBase = (report: unknown) => {
  const value = object(report);
  return {
    view: 'report' as const,
    ...pick(value, [
      'sessionId',
      'revision',
      'generation',
      'coverage',
      'resolution',
      'limitations',
      'template',
      'capabilities',
    ]),
    counts: {
      findings: array(value.findings).length,
      unresolvedFindings: array(value.unresolvedFindings).length,
      staleFindings: array(value.staleFindings).length,
      evidence: array(value.evidence).length,
      previews: array(value.previews).length,
      decisions: array(value.decisions).length,
      staleDecisions: array(value.staleDecisions).length,
    },
    omitted:
      'Lists are summaries; use rai_view_page for further pages, claim context or a full evidence item.',
  };
};
const summarize: Record<ListName, (item: unknown) => unknown> = {
  findings: findingSummary,
  evidence: evidenceSummary,
  previews: (item) => ({
    ...pick(item, ['id', 'claimId', 'evidenceId', 'status', 'revision']),
    edits: array(object(item).edits).length,
  }),
  decisions: (item) =>
    pick(item, ['claimId', 'evidenceId', 'action', 'previewId', 'actor']),
};

/**
 * A report view whose lists are filled greedily up to maxBytes. Every list has
 * explicit {offset, shown, total, nextOffset, deferred}. A deferred list needs
 * its own page request at offset; nextOffset never points back to that offset.
 * Returns null for invalid bounds, an oversized fixed part, or no progress on
 * a nonempty requested page. Exact items are never shortened to make progress.
 */
export function reportView(
  report: unknown,
  maxBytes: number,
  page: { list?: ListName; offset?: number } = {},
) {
  const value = object(report);
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    (page.list !== undefined && !listNames.includes(page.list)) ||
    !Number.isSafeInteger(page.offset ?? 0) ||
    (page.offset ?? 0) < 0 ||
    (page.list === undefined && (page.offset ?? 0) !== 0) ||
    (page.list !== undefined &&
      (page.offset ?? 0) > array(value[page.list]).length)
  )
    return null;
  const view: Record<string, unknown> = reportBase(report);
  const pages: Record<string, unknown> = {};
  view.pages = pages;
  // Lay out every key first so filling can only add list items.
  const layout = (page.list ? [page.list] : listNames).map((list) => {
    const items = array(value[list]),
      offset = page.list ? (page.offset ?? 0) : 0,
      shown: unknown[] = [];
    view[list] = shown;
    const meta = {
      offset,
      shown: 0,
      total: items.length,
      nextOffset: null as number | null,
      deferred: offset < items.length,
    };
    pages[list] = meta;
    return { list, items, offset, shown, meta };
  });
  if (bytes(view) > maxBytes) return null;
  const update = (entry: (typeof layout)[number]) => {
    const { meta, shown, offset, items } = entry;
    meta.shown = shown.length;
    meta.deferred = shown.length === 0 && offset < items.length;
    meta.nextOffset =
      shown.length > 0 && offset + shown.length < items.length
        ? offset + shown.length
        : null;
  };
  let full = false;
  for (const entry of layout) {
    const { list, items, offset, shown } = entry;
    for (let index = offset; !full && index < items.length; index++) {
      shown.push(summarize[list](items[index]));
      update(entry);
      if (bytes(view) > maxBytes) {
        shown.pop();
        update(entry);
        full = true;
      }
    }
  }
  // Page counters can gain a digit after a pop; drop further items if so.
  for (const entry of [...layout].reverse())
    while (bytes(view) > maxBytes && entry.shown.length) {
      entry.shown.pop();
      update(entry);
    }
  return bytes(view) > maxBytes ||
    (layout.some(({ meta }) => meta.deferred) &&
      layout.every(({ shown }) => shown.length === 0))
    ? null
    : view;
}

/** Evidence candidates: complete items while they fit, then summaries. */
export function candidatesView(result: unknown, maxBytes: number) {
  const value = object(result),
    candidates = array(value.candidates);
  const view = {
    view: 'evidence-candidates' as const,
    ...pick(value, ['status', 'limitations']),
    candidates: candidates.map(evidenceSummary) as unknown[],
    complete: [] as unknown[],
    notShownInFull: [] as string[],
  };
  for (const candidate of candidates) {
    const full = evidenceItem(candidate),
      id = String(object(candidate).id ?? '');
    view.complete.push(full);
    if (bytes(view) > maxBytes) {
      view.complete.pop();
      view.notShownInFull.push(id);
    }
  }
  if (bytes(view) > maxBytes) return null;
  return view;
}

/** Export metadata only: drafts are represented by byte counts and hashes. */
export function exportView(exported: unknown) {
  const value = object(exported),
    draft = object(object(value.draft).sources),
    proposed = object(value.proposedSources);
  const files = [...new Set([...Object.keys(draft), ...Object.keys(proposed)])]
    .sort()
    .map((file) => {
      const before = typeof draft[file] === 'string' ? draft[file] : '',
        after = typeof proposed[file] === 'string' ? proposed[file] : '';
      return {
        file,
        draftBytes: Buffer.byteLength(before),
        draftSha256: sha256(before),
        proposedBytes: Buffer.byteLength(after),
        proposedSha256: sha256(after),
        changed: before !== after,
      };
    });
  return {
    view: 'export' as const,
    ...pick(value, ['schemaVersion', 'status', 'limitations']),
    report: reportBase(value.report),
    files,
    omitted:
      'Draft and proposed source text are held by the controller and server; this view lists hashes only.',
  };
}

/** Assessment result with the evidence summarized; quotes stay exact. */
export function evidenceAssessmentView(result: unknown) {
  const value = object(result);
  if (!('evidence' in value)) return value;
  return {
    ...value,
    evidence: {
      ...evidenceSummary(value.evidence),
      ...pick(value.evidence, ['evidenceQuotes', 'qualifications']),
    },
  };
}

export function contextView(report: unknown, claimId: string) {
  const context = array(object(report).contexts).find(
    (item) => object(item).claimId === claimId,
  );
  return context === undefined
    ? null
    : { view: 'context' as const, ...object(context) };
}

export function evidenceById(report: unknown, cache: Map<string, unknown>) {
  for (const item of array(object(report).evidence)) {
    const id = object(item).id;
    if (typeof id === 'string') cache.set(id, item);
  }
  return cache;
}
