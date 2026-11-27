import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  parse,
  removeField,
  setField,
  type Entry,
} from '../../../../src/references/bibtex/index.js';
import { locate } from '../../../../src/references/latex/index.js';
import { publicMetadata } from '../../../baselines/reference-check/http/public.js';
import type { BuiltPaper } from '../build.js';
import { renderEntry } from '../blind/keys.js';
import { encodeValue } from '../inject/bibvalue.js';
import {
  normalizeText,
  simpleField,
  splitAuthors,
} from '../inject/metadata.js';
import { createRng } from '../inject/rng.js';
import { arxivId, bibliography } from '../mask/select.js';
import {
  canonicalQuery,
  createReplayCache,
  withSnapshotCapture,
} from '../run/cache.js';
import { identifierBatches } from '../run/metadata-queries.js';
import { createGuardedResolver, denyListSchema } from '../run/leak-guard.js';
import type {
  ResolverIndex,
  ResolverQuery,
  ResolverResponse,
} from '../run/types.js';
import {
  citeKeySchema,
  goldManifestSchema,
  paperIdSchema,
  type GoldItem,
} from '../schema.js';
import { isError } from '../score/match.js';
import {
  applicableControlsIndexes,
  doiValue,
  indexed,
  preprintDoi,
  queries,
  similarTitle,
  type IndexedWork,
  type Work,
} from './metadata.js';

const HARD_LIMIT = 5;
const BENIGN_LIMIT = 3;
const venues = new Map(
  Object.entries({
    'advances in neural information processing systems': 'NeurIPS',
    'international conference on machine learning': 'ICML',
    'international conference on learning representations': 'ICLR',
    'international conference on computer vision': 'ICCV',
    'european conference on computer vision': 'ECCV',
    'conference on computer vision and pattern recognition': 'CVPR',
    'conference on empirical methods in natural language processing': 'EMNLP',
    'annual meeting of the association for computational linguistics': 'ACL',
    'north american chapter of the association for computational linguistics':
      'NAACL',
    'international joint conference on artificial intelligence': 'IJCAI',
    'aaai conference on artificial intelligence': 'AAAI',
    'acm sigkdd international conference on knowledge discovery and data mining':
      'KDD',
    'international conference on robotics and automation': 'ICRA',
    'international conference on intelligent robots and systems': 'IROS',
    'british machine vision conference': 'BMVC',
    'winter conference on applications of computer vision': 'WACV',
    'transactions on machine learning research': 'TMLR',
    'ieee transactions on image processing': 'IEEE TIP',
    'journal of machine learning research': 'JMLR',
    'ieee transactions on pattern analysis and machine intelligence':
      'IEEE TPAMI',
  }),
);
const longVenues = new Map(
  [...venues].map(([name, abbreviation]) => [
    normalizeText(abbreviation),
    name,
  ]),
);

type HardType = 'workshop' | 'thesis' | 'report' | 'book' | 'recent-arxiv';
interface Candidate {
  control: GoldItem;
  file: string;
  entry: Entry;
  work: Work;
  hardType?: HardType;
}
export type Evidence = ReadonlyMap<ResolverIndex, IndexedWork>;

interface Benign {
  type:
    | 'venue-abbreviation'
    | 'venue-expansion'
    | 'author-truncation'
    | 'publication-year'
    | 'arxiv-version';
  field: string;
  original: string;
  value: string;
  preprint?: { id: string; year: number };
}

const confirmationSchema = z.object({
  schema: z.literal('hard-control-confirmation@1'),
  split: z.enum(['development', 'validation']),
  rows: z.array(
    z.object({
      paper: paperIdSchema,
      key: citeKeySchema,
      decision: z.enum([
        'confirmed',
        'excluded-minor-difference',
        'excluded-wrong-metadata',
        'excluded-not-found',
      ]),
      jadOverride: z.enum(['yes', 'no']).nullish(),
    }),
  ),
});
type Confirmation = z.infer<typeof confirmationSchema>['rows'][number];
const confirmKey = (paper: string, key: string) => paper + '/' + key;
export const isConfirmed = (row: Confirmation | undefined) =>
  row?.jadOverride === 'no'
    ? false
    : row?.jadOverride === 'yes' || row?.decision === 'confirmed';

export interface ControlsReport {
  surveyed: number;
  hardEligible: number;
  sourceReferenceFindings: {
    wrongMetadata: number;
    possiblyFabricated: number;
  };
  hard: {
    key: string;
    type: HardType | 'single-index' | 'confirmed-web';
    found: number;
    answered: number;
    applicable: number;
  }[];
  unverifiable: {
    key: string;
    type: HardType | null;
    found: number;
    answered: number;
    applicable: number;
    reason: string;
  }[];
  benign: {
    key: string;
    type: Benign['type'];
    field: string;
    original: string;
    originalFields?: Record<string, string>;
  }[];
}

const field = (entry: Entry, name: string) =>
  simpleField(entry, name)?.value.trim() ?? '';
const venue = (entry: Entry) =>
  field(entry, 'booktitle') || field(entry, 'journal');
const arxivOnly = (entry: Entry, work: Work) =>
  Boolean(
    work.arxiv &&
    (!work.doi || preprintDoi(work.doi)) &&
    (!venue(entry) || /\barxiv\b/i.test(venue(entry))),
  );

function monthFloor(created: string) {
  const source = new Date(created);
  const floor = new Date(
    Date.UTC(source.getUTCFullYear(), source.getUTCMonth() - 3, 1),
  );
  const last = new Date(
    Date.UTC(floor.getUTCFullYear(), floor.getUTCMonth() + 1, 0),
  ).getUTCDate();
  floor.setUTCDate(Math.min(source.getUTCDate(), last));
  return floor;
}

function classify(
  entry: Entry,
  work: Work,
  created: string,
): HardType | undefined {
  const type = entry.type.toLowerCase();
  const publication = normalizeText(venue(entry) + ' ' + field(entry, 'type'));
  if (/\bworkshops?\b/.test(publication)) return 'workshop';
  if (
    ['phdthesis', 'mastersthesis', 'thesis'].includes(type) ||
    /\bthesis\b/.test(publication)
  )
    return 'thesis';
  if (
    ['techreport', 'report'].includes(type) ||
    /\btechnical report\b/.test(publication)
  )
    return 'report';
  if (['book', 'booklet', 'inbook'].includes(type)) return 'book';
  if (arxivOnly(entry, work) && /^\d{4}\./.test(work.arxiv!)) {
    const [year, month] = [
      Number(work.arxiv!.slice(0, 2)),
      Number(work.arxiv!.slice(2, 4)),
    ];
    const first = Date.UTC(2000 + year, month - 1);
    const last = Date.UTC(2000 + year, month, 0);
    if (last > +monthFloor(created) && first < Date.parse(created))
      return 'recent-arxiv';
  }
}

export function benignVariants(
  entry: Entry,
  work: Work,
  evidence: Evidence = new Map(),
): Benign[] {
  const mutations: Benign[] = [];
  for (const name of ['journal', 'booktitle']) {
    const original = field(entry, name);
    const normalized = normalizeText(original)
      .replace(/^proceedings of (?:the )?/, '')
      .replace(/^ieee cvf /, '');
    const value = venues.get(normalized);
    if (value)
      mutations.push({
        type: 'venue-abbreviation',
        field: name,
        original,
        value,
      });
    const expanded = longVenues.get(normalized);
    if (expanded)
      mutations.push({
        type: 'venue-expansion',
        field: name,
        original,
        value: expanded.replace(/\b(ieee|acm|sigkdd|aaai)\b/g, (token) =>
          token.toUpperCase(),
        ),
      });
  }
  const original = field(entry, 'author');
  const authors = splitAuthors(original)
    .map(({ text }) => text.trim())
    .filter((name) => name && name.toLowerCase() !== 'others');
  if (authors.length > 3)
    mutations.push({
      type: 'author-truncation',
      field: 'author',
      original,
      value: authors.slice(0, 3).join(' and ') + ' and others',
    });
  const published = evidence.get('crossref');
  if (
    published?.publishedVersion &&
    published.doi &&
    (published.doi === work.doi || similarTitle(work.title, published.title))
  ) {
    const year = field(entry, 'year');
    const preprint = evidence.get('arxiv');
    const preprintYear =
      preprint?.publicationYear ??
      (/^\d{4}-\d{2}-\d{2}/.test(preprint?.published ?? '')
        ? Number(preprint?.published.slice(0, 4))
        : null);
    const samePreprint =
      preprint?.arxiv &&
      (preprint.arxiv === work.arxiv ||
        similarTitle(work.title, preprint.title));
    if (
      arxivOnly(entry, work) &&
      /^\d{4}$/.test(year) &&
      published.publicationYear !== null &&
      Math.abs(published.publicationYear - Number(year)) === 1
    )
      mutations.push({
        type: 'publication-year',
        field: 'year',
        original: year,
        value: String(published.publicationYear),
      });
    if (
      !preprintDoi(work.doi) &&
      (!work.doi || published.doi === work.doi) &&
      !arxivOnly(entry, work) &&
      samePreprint &&
      preprintYear &&
      (work.doi || venue(entry)) &&
      similarTitle(work.title, preprint.title)
    )
      mutations.push({
        type: 'arxiv-version',
        field: 'doi',
        original: field(entry, 'doi'),
        value: '10.48550/arXiv.' + preprint.arxiv,
        preprint: { id: preprint.arxiv!, year: preprintYear },
      });
  }
  return mutations;
}

function select(paper: BuiltPaper, created: string) {
  const view = locate(paper.v2.files);
  if (!view.ok) throw new Error('EV06_VIEW_' + view.error.code);
  const bib = bibliography(view.project);
  const cited = new Set(
    view.project.citations
      .filter(({ inText, wildcard }) => inText && !wildcard)
      .map(({ key }) => key),
  );
  const protectedKeys = new Set(
    paper.v2.manifest.items
      .filter(({ kind }) => kind !== 'control')
      .map(({ citeKey }) => citeKey),
  );
  const controls = new Map<string, Candidate>();
  for (const control of paper.v2.manifest.items) {
    const key = control.citeKey;
    if (
      control.kind !== 'control' ||
      protectedKeys.has(key) ||
      !cited.has(key) ||
      controls.has(key)
    )
      continue;
    const matches = bib.get(key);
    if (matches?.length !== 1) continue;
    const { entry, file } = matches[0]!;
    const title = field(entry, 'title');
    const doi = doiValue(field(entry, 'doi'));
    const arxiv =
      arxivId(field(entry, 'eprint')) ??
      arxivId(field(entry, 'url')) ??
      (preprintDoi(doi) ? arxivId(doi.slice('10.48550/arxiv.'.length)) : null);
    const work = { title, doi, arxiv };
    const hardType = classify(entry, work, created);
    controls.set(key, {
      control,
      file,
      entry,
      work,
      ...(hardType ? { hardType } : {}),
    });
  }
  const rng = createRng(paper.seed, 'ev06-controls');
  return { candidates: [...controls.values()], rng };
}

type Selection = ReturnType<typeof select>;
type IndexResult = ReturnType<typeof indexed>;

const publishedFields = [
  'booktitle',
  'howpublished',
  'volume',
  'number',
  'issue',
  'pages',
  'publisher',
  'series',
  'chapter',
  'address',
  'month',
  'issn',
  'isbn',
  'url',
];

export function renderBenign(source: string, key: string, mutation: Benign) {
  const parsed = parse(source);
  if (!parsed.ok) throw new Error('EV06_BIB_' + parsed.error.code);
  const original = parsed.document.entries.find((entry) => entry.key === key);
  if (!original) throw new Error('EV06_BENIGN_MISSING_ENTRY');
  let document = parsed.document;
  const accept = (result: ReturnType<typeof setField>) => {
    if (!result.ok) throw new Error('EV06_BENIGN_EDIT_' + result.error.code);
    document = result.document;
  };
  const replacement = mutation.preprint;
  const changes = replacement
    ? {
        doi: mutation.value,
        eprint: replacement.id,
        archiveprefix: 'arXiv',
        journal: 'arXiv preprint arXiv:' + replacement.id,
        year: String(replacement.year),
      }
    : { [mutation.field]: mutation.value };
  const removed = replacement ? publishedFields : [];
  const originalFields = Object.fromEntries(
    original.fields
      .filter(({ name }) =>
        [...Object.keys(changes), ...removed].includes(name.toLowerCase()),
      )
      .map(({ name, expression }) => [name.toLowerCase(), expression]),
  );
  for (const name of removed)
    if (original.fields.some((field) => field.name.toLowerCase() === name))
      accept(removeField(document, key, name));
  for (const [name, value] of Object.entries(changes))
    accept(setField(document, key, name, encodeValue(value)));
  const edited = document.entries.find((entry) => entry.key === key)!;
  const newline = source.includes('\r\n')
    ? '\r\n'
    : source.includes('\r')
      ? '\r'
      : '\n';
  const rendered = renderEntry(
    replacement ? { ...edited, type: 'article' } : edited,
    newline,
  );
  return {
    source:
      source.slice(0, original.span.start) +
      rendered +
      source.slice(original.span.end),
    originalFields,
  };
}

type BenignChoice = { candidate: Candidate; mutation: Benign };
const variantGroup = ({ type }: Benign) =>
  type.startsWith('venue-') ? 'venue' : type;

function chooseBenign(
  choices: readonly BenignChoice[],
  hard: ReadonlySet<Candidate>,
  quota: number,
) {
  const allowedHard = hard.size - Math.min(hard.size, 3);
  const walk = (
    start: number,
    chosen: BenignChoice[],
    consumed: number,
  ): BenignChoice[] | undefined => {
    if (chosen.length === quota) return chosen;
    for (let i = start; i < choices.length; i++) {
      const choice = choices[i]!;
      const next = consumed + Number(hard.has(choice.candidate));
      if (
        next > allowedHard ||
        chosen.some(
          (item) =>
            item.candidate === choice.candidate ||
            variantGroup(item.mutation) === variantGroup(choice.mutation),
        )
      )
        continue;
      const result = walk(i + 1, [...chosen, choice], next);
      if (result) return result;
    }
  };
  return walk(0, [], 0);
}

export function applyControls(
  paper: BuiltPaper,
  created: string,
  selection: Selection,
  results: ReadonlyMap<Candidate, ReadonlyMap<ResolverIndex, IndexResult>>,
  confirmations: ReadonlyMap<string, Confirmation> = new Map(),
) {
  const manifest = paper.v2.manifest;
  const files = { ...paper.v2.files };
  const labels = new Map<string, string>();
  const controls: ControlsReport = {
    surveyed: selection.candidates.length,
    hardEligible: 0,
    sourceReferenceFindings: { wrongMetadata: 0, possiblyFabricated: 0 },
    hard: [],
    unverifiable: [],
    benign: [],
  };
  const eligible = new Map<Candidate, ControlsReport['hard'][number]>();
  const choices: BenignChoice[] = [];
  for (const candidate of selection.candidates) {
    const indexes = applicableControlsIndexes(candidate.work);
    const answers = [...(results.get(candidate) ?? [])].filter(([index]) =>
      indexes.includes(index),
    );
    const evidence: Evidence = new Map(
      answers.flatMap(([index, hit]) =>
        hit.status === 'found' ? [[index, hit.work] as const] : [],
      ),
    );
    const found = evidence.size;
    const answered = answers
      .map(([, answer]) => answer)
      .filter(({ status }) => status !== 'unreachable').length;
    const { control, hardType } = candidate;
    const confirmation = confirmations.get(
      confirmKey(paper.id, control.citeKey),
    );
    if (confirmation?.decision === 'excluded-wrong-metadata')
      controls.sourceReferenceFindings.wrongMetadata++;
    if (confirmation?.decision === 'excluded-not-found')
      controls.sourceReferenceFindings.possiblyFabricated++;
    const v1 = Date.parse(evidence.get('arxiv')?.published ?? '');
    const qualifiedType =
      hardType !== 'recent-arxiv' ||
      (v1 > +monthFloor(created) && v1 < Date.parse(created))
        ? hardType
        : undefined;
    if (!found || confirmation?.jadOverride === 'no') {
      if (!found && isConfirmed(confirmation))
        eligible.set(candidate, {
          key: control.citeKey,
          type: 'confirmed-web',
          found,
          answered,
          applicable: indexes.length,
        });
      controls.unverifiable.push({
        key: control.citeKey,
        type: hardType ?? null,
        found,
        answered,
        applicable: indexes.length,
        reason:
          confirmation?.jadOverride === 'no'
            ? 'excluded-by-override'
            : isConfirmed(confirmation)
              ? 'confirmed-not-selected'
              : (confirmation?.decision ?? 'no-index-match'),
      });
      continue;
    }
    if (found === 1 || qualifiedType)
      eligible.set(candidate, {
        key: control.citeKey,
        type: qualifiedType ?? 'single-index',
        found,
        answered,
        applicable: indexes.length,
      });
    for (const mutation of benignVariants(
      candidate.entry,
      candidate.work,
      evidence,
    ))
      choices.push({ candidate, mutation });
  }
  controls.hardEligible = eligible.size;
  const ordered = selection.rng
    .fork('benign')
    .shuffle(choices)
    .sort(
      (a, b) =>
        Number(eligible.has(a.candidate)) - Number(eligible.has(b.candidate)),
    );
  const hard = new Set(eligible.keys());
  const benign =
    chooseBenign(ordered, hard, BENIGN_LIMIT) ??
    chooseBenign(ordered, hard, 2) ??
    chooseBenign(ordered, hard, 1) ??
    [];
  const editedCandidates = new Set(benign.map(({ candidate }) => candidate));
  const priority = ({ found }: { found: number }) =>
    found === 1 ? 0 : found === 0 ? 1 : 2;
  const selected = selection.rng
    .fork('hard')
    .shuffle([...eligible])
    .filter(([candidate]) => !editedCandidates.has(candidate))
    .sort(([, a], [, b]) => priority(a) - priority(b))
    .slice(0, HARD_LIMIT);
  for (const [candidate, row] of selected) {
    labels.set(
      candidate.control.id,
      'indexed:' +
        row.found +
        ' of ' +
        row.applicable +
        (row.found === 0 ? ', confirmed:web' : ''),
    );
    controls.hard.push(row);
  }
  const selectedKeys = new Set(controls.hard.map(({ key }) => key));
  controls.unverifiable = controls.unverifiable.filter(
    ({ key }) => !selectedKeys.has(key),
  );
  for (const { candidate, mutation } of benign) {
    const { control, entry, file } = candidate;
    const edited = renderBenign(files[file]!, entry.key, mutation);
    files[file] = edited.source;
    labels.set(control.id, 'benign:' + mutation.type);
    controls.benign.push({
      key: control.citeKey,
      type: mutation.type,
      field: mutation.field,
      original: mutation.original,
      ...(mutation.preprint ? { originalFields: edited.originalFields } : {}),
    });
  }
  const items = manifest.items
    .map((item): GoldItem => {
      const note = labels.get(item.id);
      if (note) return { ...item, kind: 'hard-control', note };
      return item;
    })
    .filter(
      (item) => !controls.unverifiable.some(({ key }) => key === item.citeKey),
    );
  return {
    ...paper,
    v2: { files, manifest: goldManifestSchema.parse({ ...manifest, items }) },
    controls,
  };
}

export function assertSameErrors(
  oldItems: readonly GoldItem[],
  newItems: readonly GoldItem[],
  id: string,
) {
  if (
    !isDeepStrictEqual(
      oldItems.filter(({ kind }) => isError(kind)),
      newItems.filter(({ kind }) => isError(kind)),
    )
  )
    throw new Error('EV06_INJECTED_ERRORS_CHANGED ' + id);
}

function sheetRows(sheet: string) {
  return sheet.split(/\r?\n/).flatMap((line, i) =>
    /^\|\s*\d+\s*\|/.test(line)
      ? [
          {
            line: i,
            cells: line
              .trim()
              .slice(1, -1)
              .split(/(?<!\\)\|/)
              .map((cell) => cell.trim()),
          },
        ]
      : [],
  );
}

/** Verify all row keys and text before transferring any answers. */
export function transferSpotCheck(oldSheet: string, newSheet: string) {
  const old = sheetRows(oldSheet);
  const next = sheetRows(newSheet);
  const differences = Array.from(
    { length: Math.max(old.length, next.length) },
    (_, i) => i,
  ).filter(
    (i) =>
      !isDeepStrictEqual(
        old[i]?.cells.slice(0, -2),
        next[i]?.cells.slice(0, -2),
      ),
  );
  if (differences.length)
    throw new Error(
      'EV06_SPOTCHECK_ROWS_CHANGED ' + differences.map((i) => i + 1).join(','),
    );
  const lines = newSheet.split(/\r?\n/);
  let answers = 0;
  for (const [i, { line, cells }] of next.entries()) {
    const values = old[i]!.cells.slice(-2);
    answers += values.filter(Boolean).length;
    lines[line] = '| ' + [...cells.slice(0, -2), ...values].join(' | ') + ' |';
  }
  return { text: lines.join('\n'), rows: next.length, answers };
}

export async function loadControlConfirmations(
  path: string,
  split: z.infer<typeof confirmationSchema>['split'],
) {
  let bytes: string;
  try {
    bytes = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return new Map<string, Confirmation>();
    throw error;
  }
  const confirmation = confirmationSchema.parse(JSON.parse(bytes));
  if (confirmation.split !== split)
    throw new Error('EV06_CONFIRMATION_SPLIT_MISMATCH');
  const confirmations = new Map(
    confirmation.rows.map((row) => [confirmKey(row.paper, row.key), row]),
  );
  if (confirmations.size !== confirmation.rows.length)
    throw new Error('EV06_DUPLICATE_CONFIRMATION');
  return confirmations;
}

export async function buildControls(
  papers: readonly BuiltPaper[],
  dates: ReadonlyMap<string, string>,
  maskRoot: string,
  snapshotPath: string,
  confirmationPath: string,
  split: z.infer<typeof confirmationSchema>['split'],
  offline = false,
) {
  const confirmations = await loadControlConfirmations(confirmationPath, split);
  const live = publicMetadata();
  const selections = await Promise.all(
    papers.map(async (paper) => {
      const created = dates.get(paper.id)!;
      const deny = denyListSchema.parse(
        JSON.parse(
          await readFile(join(maskRoot, paper.id, 'gold/deny.json'), 'utf8'),
        ),
      );
      return { paper, created, deny, selection: select(paper, created) };
    }),
  );
  const indexes = ['crossref', 'openalex', 'arxiv'] as const;
  const plan = (known: (query: ResolverQuery) => boolean) => {
    const aliases = new Map<string, ResolverQuery>();
    return selections.map((entry) => {
      const members = entry.selection.candidates.map((candidate) => ({
        candidate,
        queries: queries(candidate.work).filter(({ index }) =>
          applicableControlsIndexes(candidate.work).includes(index),
        ),
      }));
      for (const index of indexes) {
        const pending: {
          queries: ResolverQuery[];
          slot: number;
          id: string;
          original: string;
        }[] = [];
        for (const member of members) {
          const slot = member.queries.findIndex((unit) => unit.index === index);
          const unit = member.queries[slot];
          if (!unit) continue;
          const original = canonicalQuery(unit);
          const previous = aliases.get(original);
          if (previous) {
            member.queries[slot] = previous;
            continue;
          }
          const { doi, arxiv } = member.candidate.work;
          const id =
            index === 'arxiv'
              ? arxiv
              : index === 'openalex'
                ? doi || (arxiv && '10.48550/arxiv.' + arxiv)
                : doi && !preprintDoi(doi)
                  ? doi
                  : null;
          if (id && !/[,|]/.test(id) && !known(unit))
            pending.push({ queries: member.queries, slot, id, original });
          else aliases.set(original, unit);
        }
        const assignments = new Map<string, ResolverQuery>();
        for (const batch of identifierBatches(
          index,
          pending.map(({ id }) => id),
        ))
          for (const id of batch.identifiers) assignments.set(id, batch.query);
        for (const { queries, slot, id, original } of pending) {
          const request = assignments.get(id)!;
          queries[slot] = request;
          aliases.set(original, request);
        }
      }
      return { ...entry, members };
    });
  };
  try {
    const saved = offline
      ? JSON.parse(await readFile(snapshotPath, 'utf8'))
      : null;
    const { snapshot, schedule } = saved
      ? (() => {
          createReplayCache(saved);
          const keys = new Set<string>(
            saved.entries.map(({ key }: { key: string }) => key),
          );
          return {
            snapshot: saved,
            schedule: plan((query) => keys.has(canonicalQuery(query))),
          };
        })()
      : await withSnapshotCapture(
          snapshotPath,
          async (cache) => {
            const schedule = plan(cache.has);
            for (const { members, deny } of schedule) {
              const guard = createGuardedResolver({
                deny,
                cache,
                resolver: live.resolver,
                signal: live.signal,
                openAlexAuthenticated: live.openAlexAuthenticated,
              });
              const unique = [
                ...new Map(
                  members.flatMap(({ queries }) =>
                    queries.map(
                      (query) => [canonicalQuery(query), query] as const,
                    ),
                  ),
                ).values(),
              ];
              const streams = indexes.map((index) =>
                unique.filter((query) => query.index === index),
              );
              const length = Math.max(
                ...streams.map((stream) => stream.length),
              );
              for (let i = 0; i < length; i++) {
                const pending = streams.flatMap((stream) =>
                  stream[i] && !cache.has(stream[i]!) ? [stream[i]!] : [],
                );
                const current = await Promise.allSettled(
                  pending.map((query) => live.request(query, guard.resolve)),
                );
                for (const result of current)
                  if (result.status === 'rejected') throw result.reason;
              }
              guard.finish();
            }
            return { snapshot: cache.snapshot(), schedule };
          },
          { resume: true, openAlexAuthenticated: live.openAlexAuthenticated },
        );
    const cache = createReplayCache(snapshot);
    console.log(
      'EV06 snapshot ' +
        snapshot.sha256 +
        ' ' +
        JSON.stringify(cache.snapshot.outages),
    );
    const applied = [];
    for (const { paper, created, deny, selection, members } of schedule) {
      const guard = createGuardedResolver({ deny, cache });
      const results = new Map<Candidate, Map<ResolverIndex, IndexResult>>();
      const replayed = new Map<string, ResolverResponse>();
      for (const { candidate, queries } of members) {
        const answers = new Map<ResolverIndex, IndexResult>();
        for (const query of queries) {
          const key = canonicalQuery(query);
          let response = replayed.get(key);
          if (!response) {
            response = await guard.resolve(query);
            replayed.set(key, response);
          }
          answers.set(query.index, indexed(query, candidate.work, response));
        }
        results.set(candidate, answers);
      }
      guard.finish();
      applied.push(
        applyControls(paper, created, selection, results, confirmations),
      );
    }
    return applied;
  } finally {
    console.log('EV06 HTTP ' + JSON.stringify(live.counts()));
    if (!offline)
      console.log('EV06 OpenAlex authenticated ' + live.openAlexAuthenticated);
    if (live.rateLimits().length)
      console.log('EV06 HTTP 429 ' + JSON.stringify(live.rateLimits()));
  }
}

export { select as selectControls };
