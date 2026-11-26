import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  parse,
  setField,
  type Entry,
} from '../../../../src/references/bibtex/index.js';
import { locate } from '../../../../src/references/latex/index.js';
import { publicMetadata } from '../../../baselines/reference-check/http/public.js';
import type { BuiltPaper } from '../build.js';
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
import { goldManifestSchema, type GoldItem } from '../schema.js';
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
}

export interface ControlsReport {
  surveyed: number;
  hardEligible: number;
  hard: {
    key: string;
    type: HardType | 'single-index';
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
      (work.doi || venue(entry)) &&
      similarTitle(work.title, preprint.title)
    )
      mutations.push({
        type: 'arxiv-version',
        field: 'doi',
        original: field(entry, 'doi'),
        value: '10.48550/arXiv.' + preprint.arxiv,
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
) {
  const manifest = paper.v2.manifest;
  const files = { ...paper.v2.files };
  const labels = new Map<string, string>();
  const controls: ControlsReport = {
    surveyed: selection.candidates.length,
    hardEligible: 0,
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
    const v1 = Date.parse(evidence.get('arxiv')?.published ?? '');
    const qualifiedType =
      hardType !== 'recent-arxiv' ||
      (v1 > +monthFloor(created) && v1 < Date.parse(created))
        ? hardType
        : undefined;
    if (!found) {
      controls.unverifiable.push({
        key: control.citeKey,
        type: hardType ?? null,
        found,
        answered,
        applicable: indexes.length,
        reason: 'no-index-match',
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
  const selected = selection.rng
    .fork('hard')
    .shuffle([...eligible])
    .filter(([candidate]) => !editedCandidates.has(candidate))
    .sort(([, a], [, b]) => a.found - b.found)
    .slice(0, HARD_LIMIT);
  for (const [candidate, row] of selected) {
    labels.set(
      candidate.control.id,
      'indexed:' + row.found + ' of ' + row.applicable,
    );
    controls.hard.push(row);
  }
  for (const { candidate, mutation } of benign) {
    const { control, entry, file } = candidate;
    const document = parse(files[file]!);
    if (!document.ok) throw new Error('EV06_BIB_' + document.error.code);
    const edited = setField(
      document.document,
      entry.key,
      mutation.field,
      encodeValue(mutation.value, simpleField(entry, mutation.field)?.style),
    );
    if (!edited.ok) throw new Error('EV06_BENIGN_EDIT_' + edited.error.code);
    files[file] = edited.document.source;
    labels.set(control.id, 'benign:' + mutation.type);
    controls.benign.push({
      key: control.citeKey,
      type: mutation.type,
      field: mutation.field,
      original: mutation.original,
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

export async function buildControls(
  papers: readonly BuiltPaper[],
  dates: ReadonlyMap<string, string>,
  maskRoot: string,
  snapshotPath: string,
) {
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
    const { snapshot, schedule } = await withSnapshotCapture(
      snapshotPath,
      async (cache) => {
        const schedule = plan(cache.has);
        for (const { members, deny } of schedule) {
          const guard = createGuardedResolver({
            deny,
            cache,
            resolver: live.resolver,
            openAlexAuthenticated: live.openAlexAuthenticated,
          });
          const unique = [
            ...new Map(
              members.flatMap(({ queries }) =>
                queries.map((query) => [canonicalQuery(query), query] as const),
              ),
            ).values(),
          ];
          const streams = indexes.map((index) =>
            unique.filter((query) => query.index === index),
          );
          const length = Math.max(...streams.map((stream) => stream.length));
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
      applied.push(applyControls(paper, created, selection, results));
    }
    return applied;
  } finally {
    console.log('EV06 HTTP ' + JSON.stringify(live.counts()));
    console.log('EV06 OpenAlex authenticated ' + live.openAlexAuthenticated);
    if (live.rateLimits().length)
      console.log('EV06 HTTP 429 ' + JSON.stringify(live.rateLimits()));
  }
}

export { select as selectControls };
