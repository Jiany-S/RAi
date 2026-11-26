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
import { createReplayCache, withSnapshotCapture } from '../run/cache.js';
import { createGuardedResolver, denyListSchema } from '../run/leak-guard.js';
import type { ResolverIndex } from '../run/types.js';
import { goldManifestSchema, type GoldItem } from '../schema.js';
import { isError } from '../score/match.js';
import {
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
    'journal of machine learning research': 'JMLR',
    'ieee transactions on pattern analysis and machine intelligence':
      'IEEE TPAMI',
  }),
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
    | 'author-truncation'
    | 'publication-year'
    | 'arxiv-version';
  field: string;
  original: string;
  value: string;
}

export interface ControlsReport {
  hard: { key: string; type: HardType; found: number; answered: number }[];
  unverifiable: {
    key: string;
    type: HardType;
    found: number;
    answered: number;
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
    if (
      arxivOnly(entry, work) &&
      /^\d{4}$/.test(year) &&
      published.publicationYear === Number(year) + 1
    )
      mutations.push({
        type: 'publication-year',
        field: 'year',
        original: year,
        value: String(published.publicationYear),
      });
    const preprint = evidence.get('arxiv');
    if (
      work.doi &&
      !preprintDoi(work.doi) &&
      published.doi === work.doi &&
      work.arxiv &&
      preprint?.arxiv === work.arxiv &&
      similarTitle(work.title, preprint.title)
    )
      mutations.push({
        type: 'arxiv-version',
        field: 'doi',
        original: field(entry, 'doi'),
        value: '10.48550/arXiv.' + work.arxiv,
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
    if (!title) continue;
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
  const hard = rng
    .fork('hard')
    .shuffle([...controls.values()].filter(({ hardType }) => hardType))
    .slice(0, HARD_LIMIT);
  const benign = rng
    .fork('benign')
    .shuffle(
      [...controls.values()].filter((candidate) => !hard.includes(candidate)),
    );
  const immediate = benign.filter(
    ({ entry, work }) => benignVariants(entry, work).length,
  ).length;
  const supplement =
    immediate >= BENIGN_LIMIT
      ? []
      : benign
          .filter(({ work }) => work.arxiv)
          .slice(0, BENIGN_LIMIT - immediate);
  return { hard, benign, supplement, rng };
}

type Selection = ReturnType<typeof select>;
type IndexResult = ReturnType<typeof indexed>;

export function applyControls(
  paper: BuiltPaper,
  created: string,
  selection: Selection,
  results: ReadonlyMap<Candidate, ReadonlyMap<ResolverIndex, IndexResult>>,
) {
  const manifest = paper.v2.manifest;
  const files = { ...paper.v2.files };
  const labels = new Map<string, string>();
  const controls: ControlsReport = { hard: [], unverifiable: [], benign: [] };
  const evidenceFor = (candidate: Candidate): Evidence =>
    new Map(
      [...(results.get(candidate) ?? [])].flatMap(([index, hit]) =>
        hit.status === 'found' ? [[index, hit.work] as const] : [],
      ),
    );
  for (const candidate of selection.hard) {
    const evidence = evidenceFor(candidate);
    const found = evidence.size;
    const answered = [...(results.get(candidate)?.values() ?? [])].filter(
      ({ status }) => status !== 'unreachable',
    ).length;
    const { control, hardType } = candidate;
    const row = { key: control.citeKey, type: hardType!, found, answered };
    const v1 = Date.parse(evidence.get('arxiv')?.published ?? '');
    if (
      !found ||
      (hardType === 'recent-arxiv' &&
        !(v1 > +monthFloor(created) && v1 < Date.parse(created)))
    ) {
      controls.unverifiable.push({
        ...row,
        reason: found ? 'arxiv-v1-window-unverified' : 'no-index-match',
      });
      continue;
    }
    labels.set(control.id, 'indexed:' + found + ' of ' + answered);
    controls.hard.push(row);
  }
  for (const candidate of selection.benign) {
    if (controls.benign.length >= BENIGN_LIMIT) break;
    const variants = benignVariants(
      candidate.entry,
      candidate.work,
      evidenceFor(candidate),
    );
    if (!variants.length) continue;
    const { control, entry, file } = candidate;
    const mutation = selection.rng.fork('variant:' + control.id).pick(variants);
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
  const probes = (selection: Selection) => [
    ...selection.hard.map((candidate) => ({
      candidate,
      queries: queries(candidate.work),
    })),
    ...selection.supplement.map((candidate) => ({
      candidate,
      queries: queries(candidate.work).filter(
        ({ index }) => index === 'crossref' || index === 'arxiv',
      ),
    })),
  ];
  try {
    const snapshot = await withSnapshotCapture(snapshotPath, async (cache) => {
      for (const { selection, deny } of selections) {
        const guard = createGuardedResolver({
          deny,
          cache,
          resolver: live.resolver,
        });
        for (const probe of probes(selection)) {
          const current = await Promise.allSettled(
            probe.queries.map((query) => live.request(query, guard.resolve)),
          );
          for (const result of current)
            if (result.status === 'rejected') throw result.reason;
        }
        guard.finish();
      }
      return cache.snapshot();
    });
    const cache = createReplayCache(snapshot);
    console.log(
      'EV06 snapshot ' +
        snapshot.sha256 +
        ' ' +
        JSON.stringify(cache.snapshot.outages),
    );
    const applied = [];
    for (const { paper, created, deny, selection } of selections) {
      const guard = createGuardedResolver({ deny, cache });
      const results = new Map<Candidate, Map<ResolverIndex, IndexResult>>();
      for (const { candidate, queries } of probes(selection)) {
        const answers = new Map<ResolverIndex, IndexResult>();
        for (const query of queries)
          answers.set(
            query.index,
            indexed(query, candidate.work, await guard.resolve(query)),
          );
        results.set(candidate, answers);
      }
      guard.finish();
      applied.push(applyControls(paper, created, selection, results));
    }
    return applied;
  } finally {
    console.log('EV06 HTTP ' + JSON.stringify(live.counts()));
  }
}

export { select as selectControls };
