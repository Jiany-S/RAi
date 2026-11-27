// Error injection for the Reference Checker benchmark (RC-04).
// Takes one paper's sources and returns the edited sources plus the V0 gold
// manifest. Pure: no filesystem, network, clock or unseeded randomness.
import {
  addEntry,
  parse,
  renameKey,
  setField,
  type Document,
  type Entry,
} from '../../../../src/references/bibtex/index.js';
import {
  CITATION_MARKER,
  locate,
  replaceKey,
  type Citation,
  type Project,
} from '../../../../src/references/latex/index.js';
import {
  GOLD_SCHEMA_VERSION,
  citeKeySchema,
  goldManifestSchema,
  type GoldItem,
  type GoldManifest,
} from '../schema.js';
import { encodeValue } from './bibvalue.js';
import {
  canTemplate,
  fabricateEntry,
  fabricateFluentContent,
  fabricateNewContent,
  literalField,
  useEntryTemplate,
  visibleE1Key,
  wordJaccard,
  type FabricatedEntry,
  type FabricationEvidence,
} from './fabricate.js';
import {
  E2_KINDS,
  mutate,
  normalizeText,
  peopleOf,
  simpleField,
  type E2Kind,
  type Mutation,
} from './metadata.js';
import { collectNames, type NameParts } from './names.js';
import { createRng, type Rng } from './rng.js';
import { contentWords, sharesWord } from './topic.js';

export const ERROR_FAMILIES = ['E1', 'E2', 'E3', 'E4'] as const;
export type ErrorFamily = (typeof ERROR_FAMILIES)[number];
/** Target mix across a batch, in percent. */
export const ERROR_MIX: Record<ErrorFamily, number> = {
  E1: 20,
  E2: 35,
  E3: 30,
  E4: 15,
};
export const DEFAULT_LIMITS = {
  minErrors: 8,
  maxErrors: 12,
  /** Share of cited entries whose metadata may be changed (E2). */
  maxModifiedShare: 0.2,
  /** Papers in the corpus are from 2026; no injected year is later. */
  maxYear: 2026,
};

/** A real entry from another paper's bibliography, for E4. */
export interface PoolEntry {
  paperId: string;
  key: string;
  /** BibTeX text of exactly one entry. */
  source: string;
}
export interface InjectOptions {
  paper: { id: string; version: number };
  seed: number;
  /** Top-level TeX file, when the project has more than one candidate. */
  root?: string;
  pool?: readonly PoolEntry[];
  /** Titles a fabricated entry must not use: ones found to exist (RC-06). */
  bannedTitles?: readonly string[];
  limits?: Partial<typeof DEFAULT_LIMITS>;
  realistic?: boolean;
  templateFirst?: {
    ordinary: ReadonlySet<string>;
    manuscriptYear: number;
    manuscriptDate?: string;
  };
  freshContent?: FabricationEvidence;
  fluentContent?: boolean;
  e1Donor?: (visibleKey: string, donorKey: string) => void;
}
export interface InjectReport {
  e1KeyRenames?: Record<string, string>;
  citedEntries: number;
  /** Errors drawn for this paper, before feasibility. */
  target: number;
  planned: Record<ErrorFamily, number>;
  injected: Record<ErrorFamily, number>;
  /** planned - injected: what the paper could not take. */
  shortfall: Record<ErrorFamily, number>;
  e2Kinds: Record<E2Kind, number>;
  /** True when fewer than `minErrors` fit. The builder decides what to do. */
  belowMinimum: boolean;
  controls: number;
  /** Locator and parser warnings by code. Blinding refuses some of them. */
  warnings: Record<string, number>;
}
export type InjectResult =
  | {
      ok: true;
      files: Record<string, string>;
      manifest: GoldManifest;
      report: InjectReport;
    }
  | { ok: false; error: { code: string; message: string } };

class InjectFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function position(text: string, offset: number) {
  const lines = text.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}
const newlineOf = (text: string) =>
  text.includes('\r\n') ? '\r\n' : text.includes('\r') ? '\r' : '\n';

/** Largest-remainder split of `total` by ERROR_MIX; ties broken by the seed. */
export function allocate(total: number, rng: Rng): Record<ErrorFamily, number> {
  const order = rng.shuffle(ERROR_FAMILIES);
  const out = Object.fromEntries(
    ERROR_FAMILIES.map((f) => [f, Math.floor((total * ERROR_MIX[f]) / 100)]),
  ) as Record<ErrorFamily, number>;
  const rest = [...ERROR_FAMILIES].sort(
    (a, b) =>
      ((total * ERROR_MIX[b]) % 100) - ((total * ERROR_MIX[a]) % 100) ||
      order.indexOf(a) - order.indexOf(b),
  );
  let left = total - ERROR_FAMILIES.reduce((sum, f) => sum + out[f], 0);
  for (let i = 0; left > 0; i++, left--) out[rest[i % rest.length]!]++;
  return out;
}

interface Site {
  citation: Citation;
  sentence: string;
}
type Plan =
  | { family: 'E2'; kind: E2Kind; key: string; mutation: Mutation }
  | { family: 'E3'; site: Site; replacement: string }
  | {
      family: 'E1' | 'E4';
      site: Site;
      key: string;
      source: string;
      /** The new key goes before the host key instead of after it. */
      before: boolean;
      note?: string;
    };

/** Same value for every citation in one sentence of one file. */
function sentenceId(project: Project, citation: Citation) {
  const command = project.sources[citation.file]!.slice(
    citation.commandSpan.start,
    citation.commandSpan.end,
  );
  return `${citation.file}\n${squash(
    citation.sentence.replace(CITATION_MARKER, () => squash(command)),
  )}`;
}

/** Start offsets of the chapter, section and subsection headings of a file. */
function headingOffsets(text: string) {
  // Reads only; no edit is made through this expression.
  return [
    ...text.matchAll(/\\(?:chapter|section|subsection)(?![A-Za-z])\*?/g),
  ].map((match) => match.index);
}

/** Align the locator's normalized sentence suffix to source offsets. */
function clauseEnd(source: string, citation: Citation) {
  const start = citation.commandSpan.end;
  let expected = citation.sentence
    .slice(citation.sentence.indexOf(CITATION_MARKER) + CITATION_MARKER.length)
    .trimStart();
  let at = start;
  let depth = 0;
  while (expected.length && at < source.length) {
    const char = source[at]!;
    if (!char.trim()) {
      expected = expected.trimStart();
    } else {
      if (char !== expected[0]) break;
      if (depth === 0 && ',;:.!?'.includes(char)) break;
      if (char === '{') depth++;
      if (char === '}' && --depth < 0) break;
      expected = expected.slice(1);
    }
    at++;
  }
  while (at > start && !source[at - 1]!.trim()) at--;
  return at;
}

function run(
  sources: Readonly<Record<string, string>>,
  options: InjectOptions,
): Extract<InjectResult, { ok: true }> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const rng = createRng(options.seed, options.paper.id);
  const located = locate(
    { ...sources },
    options.root ? { root: options.root } : {},
  );
  if (!located.ok)
    throw new InjectFailure(
      `LOCATE_${located.error.code}`,
      located.error.message,
    );
  const original = located.project;
  if (!original.bibliographies.length)
    throw new InjectFailure('NO_BIBLIOGRAPHY', 'No .bib file is referenced');

  // Bibliography files, first-wins across files as BibTeX reads them.
  const documents = new Map<string, Document>();
  const home = new Map<string, string>();
  const seenKeys = new Map<string, number>();
  const warnings: Record<string, number> = {};
  const warn = (code: string) => (warnings[code] = (warnings[code] ?? 0) + 1);
  for (const warning of original.warnings) warn(warning.code);
  for (const file of original.bibliographies) {
    const parsed = parse(original.sources[file]!);
    if (!parsed.ok)
      throw new InjectFailure(
        `BIB_${parsed.error.code}`,
        `${file}:${parsed.error.line}: ${parsed.error.message}`,
      );
    documents.set(file, parsed.document);
    for (const warning of parsed.document.warnings) warn(warning.code);
    for (const entry of parsed.document.allEntries) {
      seenKeys.set(entry.key, (seenKeys.get(entry.key) ?? 0) + 1);
      if (!home.has(entry.key)) home.set(entry.key, file);
    }
  }
  const entryOf = (key: string): Entry | undefined =>
    documents.get(home.get(key) ?? '')?.entries.find((e) => e.key === key);
  const primary = original.bibliographies[0]!;

  // Citation sites and the sentences they sit in.
  const sites: Site[] = original.citations
    .filter((c) => c.inText && !c.wildcard)
    .map((citation) => ({
      citation,
      sentence: sentenceId(original, citation),
    }));
  const citing = new Map<string, Site[]>();
  for (const site of sites)
    if (entryOf(site.citation.key))
      citing.set(site.citation.key, [
        ...(citing.get(site.citation.key) ?? []),
        site,
      ]);
  const citedKeys = [...citing.keys()].sort(byText);
  const primaryEntries = documents.get(primary)!.entries;
  const templates = primaryEntries.filter((entry) => citing.has(entry.key));
  // An entry can carry an error only when its key and fields are unambiguous.
  const eligible = (key: string) => {
    const entry = entryOf(key)!;
    return (
      seenKeys.get(key) === 1 &&
      entry.allFields.length === entry.fields.length &&
      citeKeySchema.safeParse(key).success &&
      citing.get(key)!.every((site) => !site.citation.sentenceTruncated)
    );
  };

  const target = rng.between(limits.minErrors, limits.maxErrors);
  const planned = allocate(target, rng.fork('mix'));
  const usedSentences = new Set<string>();
  const usedEntries = new Set<string>();
  const takenKeys = new Set(seenKeys.keys());
  const plans: Plan[] = [];

  // E2 first: it blocks every sentence that cites the changed entry.
  const ownTitles: string[] = [];
  // Replacement identifiers come from other papers only: an identifier
  // already in this bibliography would show up twice and give the error away.
  const ids = { doi: [] as string[], eprint: [] as string[] };
  const ownIds = new Set<string>();
  const ownPeople: string[] = [];
  for (const document of documents.values())
    for (const entry of document.allEntries) {
      ownPeople.push(...peopleOf(entry));
      const title = simpleField(entry, 'title');
      if (title) ownTitles.push(title.value);
      for (const field of ['doi', 'eprint'] as const) {
        const value = simpleField(entry, field);
        if (value) ownIds.add(value.value.trim().toLowerCase());
      }
    }
  const pool: { entry: PoolEntry; parsed: Entry; title: string }[] = [];
  const poolPeople: string[] = [];
  for (const entry of options.pool ?? []) {
    const parsed = parse(entry.source);
    if (parsed.ok)
      for (const one of parsed.document.allEntries)
        poolPeople.push(...peopleOf(one));
    if (
      !parsed.ok ||
      parsed.document.allEntries.length !== 1 ||
      parsed.document.directives.length ||
      parsed.document.warnings.length ||
      entry.source.length > 4000
    )
      continue;
    const only = parsed.document.entries[0]!;
    const title = simpleField(only, 'title');
    if (!title) continue;
    pool.push({ entry, parsed: only, title: title.value });
    for (const field of ['doi', 'eprint'] as const) {
      const value = simpleField(only, field);
      if (value && !ownIds.has(value.value.trim().toLowerCase()))
        ids[field].push(value.value);
    }
  }
  pool.sort(
    (a, b) =>
      byText(a.entry.paperId, b.entry.paperId) ||
      byText(a.entry.key, b.entry.key),
  );
  // Synthetic author names mix parts of other papers' authors. Without
  // enough of them (small fixtures), the template lists are used.
  const names = collectNames(poolPeople, ownPeople);
  const context = {
    titles: pool.map((p) => p.title),
    ownTitles,
    ids,
    maxYear: limits.maxYear,
    names,
  };
  const modifiedCap = Math.floor(limits.maxModifiedShare * citedKeys.length);
  const e2Rng = rng.fork('E2');
  const kindOrder = e2Rng.shuffle(E2_KINDS);
  const e2Candidates = e2Rng.shuffle(citedKeys.filter(eligible));
  for (let n = 0; n < Math.min(planned.E2, modifiedCap); n++) {
    let placed = false;
    for (let turn = 0; turn < kindOrder.length && !placed; turn++) {
      const kind = kindOrder[(n + turn) % kindOrder.length]!;
      for (const key of e2Candidates) {
        if (usedEntries.has(key)) continue;
        const sentences = citing.get(key)!.map((site) => site.sentence);
        if (sentences.some((s) => usedSentences.has(s))) continue;
        const mutation = mutate(
          kind,
          entryOf(key)!,
          context,
          e2Rng.fork(`${kind}:${key}`),
        );
        if (!mutation) continue;
        plans.push({ family: 'E2', kind, key, mutation });
        if (kind === 'E2-id') {
          // Each replacement identifier is used once.
          const taken = mutation.injected.trim().toLowerCase();
          ownIds.add(taken);
          for (const field of ['doi', 'eprint'] as const)
            ids[field] = ids[field].filter(
              (value) => value.trim().toLowerCase() !== taken,
            );
        }
        usedEntries.add(key);
        for (const sentence of sentences) usedSentences.add(sentence);
        placed = true;
        break;
      }
    }
    if (!placed) break;
  }

  const freeSites = (stream: Rng) =>
    stream
      .shuffle(sites)
      .filter(
        (site) =>
          !site.citation.sentenceTruncated &&
          citeKeySchema.safeParse(site.citation.key).success,
      );

  // E3: one citation now points at another entry of the same bibliography.
  // The entry swapped in must be off-topic: a literal title that shares no
  // content word with the sentence or with the displaced entry's title.
  const e3Rng = rng.fork('E3');
  const e3Sites = freeSites(e3Rng);
  const titleWords = new Map<string, string[] | null>();
  const wordsOf = (key: string) => {
    if (!titleWords.has(key)) {
      const title = simpleField(entryOf(key)!, 'title');
      titleWords.set(key, title ? contentWords(title.value) : null);
    }
    return titleWords.get(key)!;
  };
  const headings = new Map<string, number[]>();
  const sectionOf = (citation: Citation) => {
    const { file } = citation;
    if (!headings.has(file))
      headings.set(file, headingOffsets(original.sources[file]!));
    const before = headings
      .get(file)!
      .filter((at) => at < citation.commandSpan.start);
    return `${file}\n${before.at(-1) ?? -1}`;
  };
  const placeE3 = () => {
    for (const site of e3Sites) {
      const { citation } = site;
      if (usedSentences.has(site.sentence)) continue;
      if (!entryOf(citation.key) || usedEntries.has(citation.key)) continue;
      if (!eligible(citation.key)) continue;
      const inSentence = new Set(
        sites
          .filter(
            (s) =>
              s.sentence === site.sentence ||
              (s.citation.file === citation.file &&
                s.citation.commandSpan.start === citation.commandSpan.start),
          )
          .map((s) => s.citation.key),
      );
      const near = new Set(
        sites
          .filter(
            (s) =>
              s.citation.file === citation.file &&
              Math.abs(s.citation.line - citation.line) <= 10,
          )
          .map((s) => s.citation.key),
      );
      const avoid = [
        ...contentWords(citation.sentence.split(CITATION_MARKER).join(' ')),
        ...(wordsOf(citation.key) ?? []),
      ];
      const candidates = e3Rng
        .fork(`${citation.file}:${citation.keySpan.start}`)
        .shuffle(citedKeys)
        .filter((key) => {
          if (usedEntries.has(key) || inSentence.has(key) || !eligible(key))
            return false;
          const words = wordsOf(key);
          return words !== null && !sharesWord(words, avoid);
        });
      // Prefer an entry cited only in other sections, then one not cited
      // within ten lines.
      const section = sectionOf(citation);
      const replacement =
        candidates.find((key) =>
          citing.get(key)!.every((s) => sectionOf(s.citation) !== section),
        ) ??
        candidates.find((key) => !near.has(key)) ??
        candidates[0];
      if (!replacement) continue;
      plans.push({ family: 'E3', site, replacement });
      usedSentences.add(site.sentence);
      usedEntries.add(citation.key).add(replacement);
      return true;
    }
    return false;
  };

  // E1 and E4 add an entry and cite it beside an existing citation.
  const hostFor = (stream: Rng) =>
    freeSites(stream).find((site) => !usedSentences.has(site.sentence));
  const e1Rng = rng.fork('E1');
  const plannedFabrications = new Map<string, FabricatedEntry>();
  let e1Count = 0;
  const placeE1 = () => {
    const n = e1Count++;
    const site = hostFor(e1Rng.fork(`host${n}`));
    if (!site) return false;
    const legacy = fabricateEntry(e1Rng.fork(`entry${n}`), {
      taken: takenKeys,
      titles: new Set([
        ...ownTitles,
        ...context.titles,
        ...(options.bannedTitles ?? []),
      ]),
      newline: newlineOf(original.sources[primary]!),
      maxYear: limits.maxYear,
      names,
      keySeedOnly: Boolean(options.templateFirst),
    });
    let made = legacy;
    if (options.realistic && !options.templateFirst) {
      try {
        made = useEntryTemplate(
          legacy,
          templates.some((entry) =>
            legacy.source
              .toLowerCase()
              .startsWith('@' + entry.type.toLowerCase() + '{'),
          )
            ? templates
            : primaryEntries,
          rng.fork('EV05R:template:' + n),
          newlineOf(original.sources[primary]!),
          names,
          new Set(
            [
              ...ownTitles,
              ...context.titles,
              ...(options.bannedTitles ?? []),
            ].map(normalizeText),
          ),
          (rng.fork('EV05R:template-phase').next() + n * 0.5) % 1,
        );
      } catch (error) {
        throw new InjectFailure(
          'E1_TEMPLATE_REFUSED',
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    takenKeys.add(made.key);
    if (options.templateFirst) plannedFabrications.set(made.key, made);
    ownTitles.push(made.title);
    usedSentences.add(site.sentence);
    plans.push({
      family: 'E1',
      site,
      key: made.key,
      source: made.source,
      before: e1Rng.fork(`side${n}`).next() < 0.5,
    });
    return true;
  };
  const e4Rng = rng.fork('E4');
  const known = new Set(ownTitles.map(normalizeText));
  const foreign = e4Rng
    .shuffle(pool)
    .filter(
      (p) =>
        p.entry.paperId !== options.paper.id &&
        !known.has(normalizeText(p.title)),
    );
  let e4Count = 0;
  const placeE4 = (): boolean => {
    const site = hostFor(e4Rng.fork(`host${e4Count++}`));
    // Skip a donor whose identifier is already in this paper, originally or
    // through an E2 swap: the same identifier twice would give both away.
    let donor = foreign.shift();
    while (
      donor &&
      (['doi', 'eprint'] as const).some((field) => {
        const value = simpleField(donor!.parsed, field);
        return value && ownIds.has(value.value.trim().toLowerCase());
      })
    )
      donor = foreign.shift();
    if (!site || !donor) return false;
    for (const field of ['doi', 'eprint'] as const) {
      const value = simpleField(donor.parsed, field);
      if (value) ownIds.add(value.value.trim().toLowerCase());
    }
    let key = donor.entry.key;
    for (
      let i = 2;
      takenKeys.has(key) || !citeKeySchema.safeParse(key).success;
      i++
    )
      key = `${donor.entry.key.replace(/[^A-Za-z0-9:_.-]/g, '') || 'ref'}${i}`;
    const single = parse(donor.entry.source);
    const renamed = single.ok
      ? renameKey(single.document, donor.entry.key, key)
      : single;
    if (!renamed.ok) return placeE4();
    const entry = renamed.document.entries[0]!;
    takenKeys.add(key);
    known.add(normalizeText(donor.title));
    usedSentences.add(site.sentence);
    plans.push({
      family: 'E4',
      site,
      key,
      before: e4Rng.fork(`side:${key}`).next() < 0.5,
      source:
        renamed.document.source
          .slice(entry.span.start, entry.span.end)
          .replace(/\r\n|\r|\n/g, newlineOf(original.sources[primary]!)) +
        newlineOf(original.sources[primary]!),
      note: `From ${donor.entry.paperId}, key ${donor.entry.key}.`,
    });
    return true;
  };

  // Take turns, so a paper with few free sentences is short in every family
  // rather than losing the last one entirely.
  const place = { E3: placeE3, E1: placeE1, E4: placeE4 };
  const left = { E3: planned.E3, E1: planned.E1, E4: planned.E4 };
  for (let progress = true; progress;) {
    progress = false;
    for (const family of ['E3', 'E1', 'E4'] as const) {
      if (left[family] <= 0) continue;
      if (place[family]()) {
        left[family]--;
        progress = true;
      } else left[family] = 0;
    }
  }

  const e1KeyRenames: Record<string, string> = {};
  if (options.templateFirst) {
    const { ordinary, manuscriptYear } = options.templateFirst;
    const eligibleTemplates = primaryEntries.filter(
      (entry) =>
        seenKeys.get(entry.key) === 1 &&
        !usedEntries.has(entry.key) &&
        (!citing.has(entry.key) || ordinary.has(entry.key)) &&
        canTemplate(entry, manuscriptYear),
    );
    if (plannedFabrications.size && !eligibleTemplates.length)
      throw new InjectFailure(
        'E1_NO_REAL_TEMPLATE',
        'No eligible real entry in the bibliography',
      );
    const titles = new Set(
      [...ownTitles, ...context.titles, ...(options.bannedTitles ?? [])].map(
        normalizeText,
      ),
    );
    const realOrdinary = primaryEntries.filter(
      ({ key }) => ordinary.has(key) && !usedEntries.has(key),
    );
    const ownWords = primaryEntries.map((entry) =>
      contentWords(literalField(entry, 'title')),
    );
    const nearShare =
      realOrdinary.filter((entry) => {
        const title = contentWords(literalField(entry, 'title'));
        return ownWords.some(
          (other, i) =>
            primaryEntries[i] !== entry && wordJaccard(title, other) >= 0.3,
        );
      }).length / (realOrdinary.length || 1);
    const phase = rng.fork('EV05R3:title-band').next();
    let serial = 0;
    for (const plan of plans) {
      if (plan.family !== 'E1') continue;
      const stream = rng.fork('EV05R2:' + plan.key);
      const entry = stream.fork('template').pick(eligibleTemplates);
      if (options.freshContent) {
        const near =
          Math.floor((serial + 1) * nearShare + phase) >
          Math.floor(serial * nearShare + phase);
        serial++;
        const content = {
          evidence: options.freshContent,
          foreignTitles: context.titles,
          foreignPeople: poolPeople,
          ordinary: realOrdinary,
          manuscriptDate: options.templateFirst.manuscriptDate ?? '2026-12-31',
          near,
        };
        const newline = newlineOf(original.sources[primary]!);
        const fluent = options.fluentContent
          ? fabricateFluentContent(
              plan.key,
              eligibleTemplates,
              primaryEntries,
              content,
              names,
              stream.fork('fluent-content'),
              newline,
            )
          : undefined;
        const made =
          fluent ??
          fabricateNewContent(
            plan.key,
            entry,
            primaryEntries,
            content,
            names,
            stream.fork('fresh-content'),
            newline,
          );
        const visible = visibleE1Key(made, primaryEntries, takenKeys);
        if (fluent) options.e1Donor?.(visible, fluent.donor);
        takenKeys.add(visible);
        e1KeyRenames[plan.key] = visible;
        plan.source = made.source;
        plan.note =
          'Maximum real-title similarity ' +
          made.maximumSimilarity!.toFixed(6) +
          '; own bibliography ' +
          made.localSimilarity!.toFixed(6) +
          '; template ' +
          (fluent?.template ?? entry.key) +
          (fluent
            ? '; field drops ' +
              (fluent.dropped.join(', ') || 'none') +
              '; surname sharing target/actual ' +
              fluent.sharing.join('/')
            : '');
        continue;
      }
      const made = useEntryTemplate(
        plannedFabrications.get(plan.key)!,
        [],
        stream.fork('values'),
        newlineOf(original.sources[primary]!),
        names,
        titles,
        undefined,
        { entry, bibliography: primaryEntries, manuscriptYear },
      );
      titles.add(normalizeText(made.title));
      plan.source = made.source;
    }
  }

  const separate = new Set<Plan>();
  if (options.realistic) {
    const commandIdentity = (citation: Citation) =>
      citation.file + ':' + citation.commandSpan.start;
    const keysPerCommand = new Map<string, number>();
    for (const { citation } of sites) {
      const command = commandIdentity(citation);
      keysPerCommand.set(command, (keysPerCommand.get(command) ?? 0) + 1);
    }
    const ordinary = citedKeys.filter((key) => !usedEntries.has(key));
    const multiOnly =
      ordinary.filter((key) =>
        citing
          .get(key)!
          .every(
            ({ citation }) =>
              (keysPerCommand.get(commandIdentity(citation)) ?? 0) > 1,
          ),
      ).length / (ordinary.length || 1);
    for (const family of ['E1', 'E4'] as const) {
      // One random phase keeps each decision marginally at the control rate,
      // without bunching on a paper with very few injections.
      const offset = rng.fork('EV05R:placement:' + family).next();
      let i = 0;
      for (const plan of plans) {
        if (plan.family !== family) continue;
        const inCommand =
          Math.floor((i + 1) * multiOnly + offset) >
          Math.floor(i * multiOnly + offset);
        // A longer command on the same source line would move a protected E3
        // occurrence even though the two citations are in different clauses.
        if (
          !inCommand &&
          !plans.some(
            (other) =>
              other.family === 'E3' &&
              other.site.citation.file === plan.site.citation.file &&
              other.site.citation.keyLocation.line ===
                plan.site.citation.keyLocation.line &&
              other.site.citation.keySpan.start >
                plan.site.citation.keySpan.start,
          )
        )
          separate.add(plan);
        i++;
      }
    }
  }

  // Apply bibliography edits through the parser. Added entries get the
  // blank line that separates entries in most files.
  const separator = newlineOf(original.sources[primary]!);
  const must = <T extends { ok: boolean }>(result: T, what: string) => {
    if (!result.ok) throw new InjectFailure('EDIT_FAILED', what);
    return result as Extract<T, { ok: true }>;
  };
  for (const plan of plans) {
    if (plan.family === 'E2') {
      const file = home.get(plan.key)!;
      const { mutation } = plan;
      documents.set(
        file,
        must(
          setField(
            documents.get(file)!,
            plan.key,
            mutation.field,
            encodeValue(mutation.injected, mutation.style),
          ),
          `setField ${plan.key}.${mutation.field}`,
        ).document,
      );
    } else if (plan.family !== 'E3') {
      documents.set(
        primary,
        must(
          addEntry(documents.get(primary)!, separator + plan.source),
          `addEntry ${plan.key}`,
        ).document,
      );
    }
  }
  const edited: Record<string, string> = { ...original.sources };
  for (const [file, document] of documents) edited[file] = document.source;

  // Apply citation edits from the end of each file backwards, so the spans
  // of the original project stay valid for every edit still to come.
  let project = must(
    locate(edited, { root: original.root }),
    'locate after bibliography edits',
  ).project;
  const texPlans = plans
    .filter((plan) => plan.family !== 'E2')
    .sort(
      (a, b) =>
        byText(a.site.citation.file, b.site.citation.file) ||
        b.site.citation.keySpan.start - a.site.citation.keySpan.start,
    );
  const shifts: { file: string; at: number; delta: number }[] = [];
  for (const plan of texPlans) {
    const { citation } = plan.site;
    if (plan.family === 'E3') {
      const current = project.citations.find(
        (c) =>
          c.file === citation.file &&
          c.keySpan.start === citation.keySpan.start,
      );
      if (!current) throw new InjectFailure('EDIT_FAILED', 'stale citation');
      project = must(
        replaceKey(project, current, plan.replacement),
        `replaceKey ${citation.key}`,
      ).project;
      shifts.push({
        file: citation.file,
        at: citation.keySpan.start,
        delta: plan.replacement.length - citation.key.length,
      });
    } else {
      // The locator has no insert operation: add the key right before or
      // after an existing one, at that key's exact span.
      const text = project.sources[citation.file]!;
      const single = separate.has(plan);
      const at = single
        ? clauseEnd(original.sources[citation.file]!, citation)
        : plan.before
          ? citation.keySpan.start
          : citation.keySpan.end;
      const insert = single
        ? ' \\' + citation.command + '{' + plan.key + '}'
        : plan.before
          ? `${plan.key},`
          : `,${plan.key}`;
      project = must(
        locate(
          {
            ...project.sources,
            [citation.file]: text.slice(0, at) + insert + text.slice(at),
          },
          { root: original.root },
        ),
        `insert ${plan.key}`,
      ).project;
      shifts.push({ file: citation.file, at, delta: insert.length });
    }
  }

  // Read every location back from the final sources.
  const finalDocuments = new Map<string, Document>();
  for (const file of original.bibliographies)
    finalDocuments.set(
      file,
      must(parse(project.sources[file]!), `parse ${file}`).document,
    );
  const entryLocation = (key: string) => {
    const file = home.get(key) ?? primary;
    const document = finalDocuments.get(file)!;
    const entry = document.entries.find((e) => e.key === key);
    if (!entry) throw new InjectFailure('EDIT_FAILED', `entry ${key} missing`);
    return { file, ...position(document.source, entry.span.start) };
  };
  const errors: Omit<GoldItem, 'id'>[] = plans.map((plan) => {
    if (plan.family === 'E2')
      return {
        kind: plan.kind,
        location: entryLocation(plan.key),
        citeKey: plan.key,
        original: plan.mutation.original,
        injected: plan.mutation.injected,
        goldRepair: {
          action: 'restore-fields' as const,
          fields: { [plan.mutation.field]: plan.mutation.original },
        },
      };
    const { citation } = plan.site;
    if (plan.family === 'E3') {
      const start =
        citation.keySpan.start +
        shifts
          .filter(
            (s) => s.file === citation.file && s.at < citation.keySpan.start,
          )
          .reduce((sum, s) => sum + s.delta, 0);
      const found = project.citations.find(
        (c) =>
          c.file === citation.file &&
          c.keySpan.start === start &&
          c.key === plan.replacement,
      );
      if (!found) throw new InjectFailure('EDIT_FAILED', 'E3 not located');
      return {
        kind: 'E3' as const,
        location: found.keyLocation,
        citeKey: plan.replacement,
        original: citation.key,
        injected: plan.replacement,
        goldRepair: { action: 'replace-key' as const, key: citation.key },
      };
    }
    const found = project.citations.filter((c) => c.key === plan.key);
    if (found.length !== 1)
      throw new InjectFailure('EDIT_FAILED', `${plan.key} not located once`);
    return {
      kind: plan.family,
      location: found[0]!.keyLocation,
      citeKey: plan.key,
      original: null,
      injected: plan.source.trim(),
      goldRepair: { action: 'remove' as const },
      ...(plan.note ? { note: plan.note } : {}),
    };
  });
  errors.sort(
    (a, b) =>
      byText(a.location.file, b.location.file) ||
      a.location.line - b.location.line ||
      a.location.column - b.location.column,
  );
  const controls = citedKeys
    .filter((key) => !usedEntries.has(key))
    .map((key) => ({
      kind: 'control' as const,
      location: entryLocation(key),
      citeKey: key,
      original: null,
      injected: null,
      goldRepair: { action: 'none' as const },
    }));
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  const manifest = goldManifestSchema.parse({
    schemaVersion: GOLD_SCHEMA_VERSION,
    paper: options.paper,
    seed: options.seed,
    view: 'V0',
    items: [
      ...errors.map((item, i) => ({ id: `e${pad(i + 1, 2)}`, ...item })),
      ...controls.map((item, i) => ({ id: `c${pad(i + 1, 3)}`, ...item })),
    ],
  });

  const injected = Object.fromEntries(
    ERROR_FAMILIES.map((f) => [f, plans.filter((p) => p.family === f).length]),
  ) as Record<ErrorFamily, number>;
  return {
    ok: true,
    files: { ...project.sources },
    manifest,
    report: {
      ...(Object.keys(e1KeyRenames).length ? { e1KeyRenames } : {}),
      citedEntries: citedKeys.length,
      target,
      planned,
      injected,
      shortfall: Object.fromEntries(
        ERROR_FAMILIES.map((f) => [f, planned[f] - injected[f]]),
      ) as Record<ErrorFamily, number>,
      e2Kinds: Object.fromEntries(
        E2_KINDS.map((kind) => [
          kind,
          plans.filter((p) => p.family === 'E2' && p.kind === kind).length,
        ]),
      ) as Record<E2Kind, number>,
      belowMinimum: plans.length < limits.minErrors,
      controls: controls.length,
      warnings,
    },
  };
}

/**
 * Author name parts of a pool, as injection draws them. Blinding (RC-05)
 * takes the same parts for its scrambled surnames.
 */
export function poolNames(pool: readonly PoolEntry[]): NameParts {
  const people: string[] = [];
  for (const entry of pool) {
    const parsed = parse(entry.source);
    if (parsed.ok)
      for (const one of parsed.document.allEntries)
        people.push(...peopleOf(one));
  }
  return collectNames(people);
}

/**
 * Inject labelled errors into one paper. The same sources, options and seed
 * give the same bytes. Limits are never exceeded to reach the error count:
 * a paper that takes too few errors is reported through `belowMinimum`.
 */
export function injectPaper(
  sources: Readonly<Record<string, string>>,
  options: InjectOptions,
): InjectResult {
  try {
    return run(sources, options);
  } catch (error) {
    if (error instanceof InjectFailure)
      return { ok: false, error: { code: error.code, message: error.message } };
    throw error;
  }
}
