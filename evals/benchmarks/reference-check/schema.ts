import { z } from 'zod';

// Shared contract for the Reference Checker benchmark (RC-03).
// GoldManifest says what the benchmark knows about one paper view.
// SystemVerdicts says what one system run reported for that view.
// Locations are 1-based. Columns count UTF-16 code units, so column - 1 is a
// JavaScript string index into the line. Files are project-relative POSIX paths.

export const GOLD_SCHEMA_VERSION = 'reference-check-gold@1';
export const VERDICTS_SCHEMA_VERSION = 'reference-check-verdicts@1';

const text = (max: number) => z.string().min(1).max(max);
const count = z.number().int().nonnegative().safe();

// New-style arXiv IDs (2608.01692) or a fixture ID (fixture-paper-a).
export const paperIdSchema = z
  .string()
  .regex(/^(?:\d{4}\.\d{4,5}|fixture-[a-z0-9-]{1,40})$/);
export const citeKeySchema = z
  .string()
  .regex(/^[^\s,{}()"#%'=\\~]{1,200}$/, 'CITE_KEY_INVALID');
export const relativePathSchema = z
  .string()
  .min(1)
  .max(500)
  .refine(
    (path) =>
      !path.startsWith('/') &&
      !path.includes('\\') &&
      !/^[A-Za-z]:/.test(path) &&
      path
        .split('/')
        .every((part) => part !== '' && part !== '.' && part !== '..'),
    'PATH_NOT_RELATIVE',
  );
export const locationSchema = z.strictObject({
  file: relativePathSchema,
  line: z.number().int().positive().safe(),
  column: z.number().int().positive().safe(),
});
export const viewSchema = z.enum(['V0', 'V2']);
export const splitSchema = z.enum(['development', 'validation', 'held-out']);

export const itemKinds = [
  'E1',
  'E2-authors',
  'E2-year',
  'E2-title',
  'E2-venue',
  'E2-id',
  'E3',
  'E4',
  'control',
  'hard-control',
  'repair-target',
] as const;
export const itemKindSchema = z.enum(itemKinds);
export type ItemKind = z.infer<typeof itemKindSchema>;

// BibTeX fields a repair may restore. Venue covers journal or booktitle;
// identifiers cover doi, eprint and url.
export const bibFieldSchema = z.enum([
  'author',
  'year',
  'title',
  'journal',
  'booktitle',
  'doi',
  'eprint',
  'url',
]);
export type BibField = z.infer<typeof bibFieldSchema>;

// A repair is the same shape whether it is gold or proposed by a system, so
// the scorer can compare them directly.
//   none:           leave the reference alone (controls)
//   remove:         delete the entry and the cite at the item location (E1, E4)
//   replace-key:    cite `key` at the item location instead (E3)
//   restore-fields: set each field to its value; null means the field is absent
export const repairSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('none') }),
  z.strictObject({ action: z.literal('remove') }),
  z.strictObject({ action: z.literal('replace-key'), key: citeKeySchema }),
  z.strictObject({
    action: z.literal('restore-fields'),
    fields: z
      .partialRecord(bibFieldSchema, z.string().max(5000).nullable())
      .refine((fields) => Object.keys(fields).length > 0, 'NO_FIELDS'),
  }),
]);
export type Repair = z.infer<typeof repairSchema>;

const repairFor: Record<ItemKind, Repair['action']> = {
  E1: 'remove',
  'E2-authors': 'restore-fields',
  'E2-year': 'restore-fields',
  'E2-title': 'restore-fields',
  'E2-venue': 'restore-fields',
  'E2-id': 'restore-fields',
  E3: 'replace-key',
  E4: 'remove',
  control: 'none',
  'hard-control': 'none',
  'repair-target': 'restore-fields',
};
// Fields each E2 sub-type may touch. Repair targets may touch several.
const fieldsFor: Partial<Record<ItemKind, readonly BibField[]>> = {
  'E2-authors': ['author'],
  'E2-year': ['year'],
  'E2-title': ['title'],
  'E2-venue': ['journal', 'booktitle'],
  'E2-id': ['doi', 'eprint', 'url'],
  'repair-target': ['author', 'year', 'title'],
};
const untouched = (kind: ItemKind) =>
  kind === 'control' || kind === 'hard-control';

export const goldItemSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    kind: itemKindSchema,
    location: locationSchema,
    citeKey: citeKeySchema,
    original: z.string().max(5000).nullable(),
    injected: z.string().max(5000).nullable(),
    goldRepair: repairSchema,
    note: text(500).optional(),
  })
  .superRefine((item, ctx) => {
    if (item.goldRepair.action !== repairFor[item.kind])
      ctx.addIssue({ code: 'custom', message: 'REPAIR_DOES_NOT_MATCH_KIND' });
    if (
      untouched(item.kind) &&
      (item.original !== null || item.injected !== null)
    )
      ctx.addIssue({ code: 'custom', message: 'CONTROL_HAS_VALUES' });
    if (!untouched(item.kind) && item.injected === null)
      ctx.addIssue({ code: 'custom', message: 'INJECTED_VALUE_MISSING' });
    if (!untouched(item.kind) && item.original === item.injected)
      ctx.addIssue({ code: 'custom', message: 'INJECTION_IS_A_NO_OP' });
    const allowed = fieldsFor[item.kind];
    if (allowed && item.goldRepair.action === 'restore-fields')
      for (const field of Object.keys(item.goldRepair.fields))
        if (!allowed.includes(field as BibField))
          ctx.addIssue({
            code: 'custom',
            message: 'FIELD_NOT_ALLOWED_FOR_KIND',
          });
    if (item.kind === 'E3' && item.goldRepair.action === 'replace-key')
      if (item.goldRepair.key === item.citeKey)
        ctx.addIssue({ code: 'custom', message: 'E3_REPAIR_IS_SAME_KEY' });
  });
export type GoldItem = z.infer<typeof goldItemSchema>;

const locationKey = ({ file, line, column }: z.infer<typeof locationSchema>) =>
  `${file}:${line}:${column}`;

export const goldManifestSchema = z
  .strictObject({
    schemaVersion: z.literal(GOLD_SCHEMA_VERSION),
    paper: z.strictObject({
      id: paperIdSchema,
      version: z.number().int().positive().safe(),
    }),
    seed: count,
    view: viewSchema,
    items: z.array(goldItemSchema).min(1).max(1000),
  })
  .superRefine((manifest, ctx) => {
    const ids = new Set<string>();
    const injectedAt = new Set<string>();
    for (const item of manifest.items) {
      if (ids.has(item.id))
        ctx.addIssue({
          code: 'custom',
          message: `DUPLICATE_ITEM_ID ${item.id}`,
        });
      ids.add(item.id);
      if (untouched(item.kind)) continue;
      const at = locationKey(item.location);
      if (injectedAt.has(at))
        ctx.addIssue({ code: 'custom', message: `TWO_ERRORS_AT ${at}` });
      injectedAt.add(at);
    }
    // V0 is the unblinded view: it carries no blinding repair targets.
    if (
      manifest.view === 'V0' &&
      manifest.items.some((item) => item.kind === 'repair-target')
    )
      ctx.addIssue({ code: 'custom', message: 'REPAIR_TARGET_IN_V0' });
  });
export type GoldManifest = z.infer<typeof goldManifestSchema>;

export const verdictLabels = [
  'ok',
  'fabricated',
  'wrong-metadata',
  'misplaced',
  'irrelevant',
  'unresolved',
  'skipped',
] as const;
export const verdictLabelSchema = z.enum(verdictLabels);

export const indexNameSchema = z.enum([
  'crossref',
  'openalex',
  'semantic-scholar',
  'arxiv',
  'dblp',
  'web',
]);
const httpUrl = z.url({ protocol: /^https?$/ }).max(2000);

export const verdictSchema = z
  .strictObject({
    citeKey: citeKeySchema,
    // Required for verdicts about one cite occurrence (misplaced); optional
    // otherwise, where the verdict is about the bibliography entry.
    location: locationSchema.optional(),
    verdict: verdictLabelSchema,
    // Probability that the reference is wrong in the way the verdict says.
    // null when the system gives no score; it is then compared at its single
    // operating point.
    probability: z.number().min(0).max(1).nullable(),
    proposedFix: repairSchema.nullable(),
    evidence: z
      .array(
        z.strictObject({ quote: text(2000), source: httpUrl.or(text(200)) }),
      )
      .max(20),
    indexRecords: z
      .array(
        z.strictObject({
          index: indexNameSchema,
          id: text(500),
          url: httpUrl.optional(),
        }),
      )
      .max(20),
  })
  .superRefine((verdict, ctx) => {
    if (verdict.verdict === 'misplaced' && !verdict.location)
      ctx.addIssue({ code: 'custom', message: 'MISPLACED_NEEDS_LOCATION' });
    if (
      (verdict.verdict === 'ok' || verdict.verdict === 'skipped') &&
      verdict.proposedFix !== null &&
      verdict.proposedFix.action !== 'none'
    )
      ctx.addIssue({ code: 'custom', message: 'FIX_ON_UNFLAGGED_VERDICT' });
  });
export type Verdict = z.infer<typeof verdictSchema>;

// Token counts are null when the system does not report them. Unknown is not
// zero: cost tables must show it as unknown.
const tokens = count.nullable();
export const runUsageSchema = z.strictObject({
  inputTokens: tokens,
  cachedInputTokens: tokens,
  outputTokens: tokens,
  searches: count.nullable(),
  usd: z.number().nonnegative().finite().nullable(),
  seconds: z.number().nonnegative().finite(),
  fetchedUrls: z.array(z.string().min(1).max(4000)).max(10000),
});
export type RunUsage = z.infer<typeof runUsageSchema>;

export const systemVerdictsSchema = z
  .strictObject({
    schemaVersion: z.literal(VERDICTS_SCHEMA_VERSION),
    system: z.strictObject({
      name: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/),
      version: text(100),
    }),
    paper: z.strictObject({
      id: paperIdSchema,
      version: z.number().int().positive().safe(),
    }),
    view: viewSchema,
    run: z.number().int().positive().max(100),
    references: z.array(verdictSchema).max(5000),
    usage: runUsageSchema,
  })
  .superRefine((run, ctx) => {
    const seen = new Set<string>();
    for (const verdict of run.references) {
      const key = `${verdict.citeKey}@${verdict.location ? locationKey(verdict.location) : 'entry'}`;
      if (seen.has(key))
        ctx.addIssue({ code: 'custom', message: `DUPLICATE_VERDICT ${key}` });
      seen.add(key);
    }
  });
export type SystemVerdicts = z.infer<typeof systemVerdictsSchema>;
