// E1: a reference that does not exist, built from templates (RC-04).
// Whether a generated entry happens to resolve in an index is checked when
// the benchmark is built (RC-06); a resolving entry is regenerated there.
import {
  drawName,
  foldName,
  formatName,
  keyPart,
  parsePerson,
  usable,
  type NameParts,
  type Person,
} from './names.js';
import type { Rng } from './rng.js';
import { parse, type Entry } from '../../../../src/references/bibtex/index.js';
import { decodeValue, encodeValue } from './bibvalue.js';
import { splitAuthors } from './metadata.js';

// Fallback names, used only when the pool of other papers' authors is too
// small (the test fixtures). Real builds draw names through `names.ts`.
export const SURNAMES = [
  'Abara',
  'Belmonte',
  'Castellan',
  'Dvorsky',
  'Eklund',
  'Farrokhi',
  'Galvez',
  'Hartono',
  'Ilves',
  'Jankowski',
  'Kovalenko',
  'Lindqvist',
  'Marchetti',
  'Nakagawa',
  'Okonkwo',
  'Petrov',
  'Quintero',
  'Rasmussen',
  'Sandoval',
  'Takahashi',
  'Ueda',
  'Vasquez',
  'Wickham',
  'Yamamoto',
  'Zielinski',
  'Achterberg',
  'Bergstrom',
  'Calloway',
  'Demirci',
  'Estrada',
] as const;
export const GIVEN_NAMES = [
  'Adaeze',
  'Bruno',
  'Carmen',
  'Dmitri',
  'Elena',
  'Farid',
  'Greta',
  'Hiro',
  'Ines',
  'Jonas',
  'Katya',
  'Luca',
  'Mina',
  'Nikolai',
  'Oksana',
  'Pablo',
  'Rania',
  'Stefan',
  'Tomas',
  'Ulrike',
  'Valentina',
  'Wei',
  'Yusuf',
  'Zofia',
] as const;

export const CONFERENCES = [
  'Advances in Neural Information Processing Systems',
  'International Conference on Machine Learning',
  'International Conference on Learning Representations',
  'Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition',
  'Proceedings of the IEEE/CVF International Conference on Computer Vision',
  'European Conference on Computer Vision',
  'Proceedings of the AAAI Conference on Artificial Intelligence',
  'Proceedings of the Annual Meeting of the Association for Computational Linguistics',
  'Proceedings of the Conference on Empirical Methods in Natural Language Processing',
  'International Conference on Artificial Intelligence and Statistics',
] as const;
export const JOURNALS = [
  'Journal of Machine Learning Research',
  'Transactions on Machine Learning Research',
  'IEEE Transactions on Pattern Analysis and Machine Intelligence',
  'International Journal of Computer Vision',
  'Machine Learning',
  'Neural Computation',
  'Transactions of the Association for Computational Linguistics',
  'Artificial Intelligence',
] as const;

const QUALITIES = [
  'Adaptive',
  'Scalable',
  'Robust',
  'Efficient',
  'Hierarchical',
  'Sparse',
  'Calibrated',
  'Self-Supervised',
  'Contrastive',
  'Modular',
  'Stable',
  'Data-Efficient',
] as const;
const METHODS = [
  'Attention Routing',
  'Gradient Matching',
  'Token Pruning',
  'Latent Alignment',
  'Prompt Distillation',
  'Curriculum Sampling',
  'Feature Reweighting',
  'Graph Pooling',
  'Score Distillation',
  'Memory Replay',
  'Low-Rank Adaptation Schedules',
  'Kernel Interpolation',
] as const;
const TASKS = [
  'Long-Tailed Recognition',
  'Few-Shot Transfer',
  'Open-Vocabulary Detection',
  'Multilingual Retrieval',
  'Offline Reinforcement Learning',
  'Out-of-Distribution Generalization',
  'Dense Prediction',
  'Continual Learning',
  'Abstractive Summarization',
  'Tabular Data',
  'Video Understanding',
  'Federated Optimization',
] as const;
const TEMPLATES = [
  (q: string, m: string, t: string) => `${q} ${m} for ${t}`,
  (_q: string, m: string, t: string) => `${m} Improves ${t}`,
  (_q: string, m: string, t: string) => `Rethinking ${m} in ${t}`,
  (q: string, m: string, t: string) => `Towards ${q} ${t} with ${m}`,
  (q: string, m: string, t: string) => `On the Role of ${m} in ${q} ${t}`,
] as const;

export interface FabricatedEntry {
  key: string;
  title: string;
  /** BibTeX entry text. `newline` matches the target file. */
  source: string;
}

const normalize = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * `count` authors with different family and given names, or null without
 * enough parts.
 */
function syntheticAuthors(
  rng: Rng,
  names: NameParts | undefined,
  count: number,
): Person[] | null {
  if (!usable(names)) return null;
  const people: Person[] = [];
  for (let attempt = 0; people.length < count && attempt < 50; attempt++) {
    const person = drawName(rng, names, {
      authors: people.map((p) => formatName(p, true)).join(' and '),
    });
    if (!person) return null;
    if (!people.some((p) => p.given === person.given)) people.push(person);
  }
  return people.length === count ? people : null;
}

/**
 * One fabricated entry. `taken` lists keys that must not be reused and
 * `titles` lists real titles (any case) the invented title must not equal.
 * Authors are built from `names` (other papers' authors) when it has enough
 * parts, and from the template lists otherwise.
 */
export function fabricateEntry(
  rng: Rng,
  options: {
    taken: ReadonlySet<string>;
    titles: ReadonlySet<string>;
    newline: string;
    maxYear: number;
    names?: NameParts;
    keySeedOnly?: boolean;
  },
): FabricatedEntry {
  const known = new Set([...options.titles].map(normalize));
  for (let attempt = 0; attempt < 200; attempt++) {
    const title = rng.pick(TEMPLATES)(
      rng.pick(QUALITIES),
      rng.pick(METHODS),
      rng.pick(TASKS),
    );
    if (known.has(normalize(title))) continue;
    const surnames = rng.shuffle(SURNAMES).slice(0, rng.between(2, 4));
    const template = surnames.map((family) => ({
      family,
      given: rng.pick(GIVEN_NAMES),
    }));
    // Real name parts replace the template names when there are enough. They
    // are drawn from a separate stream, so the year and venue stay the same.
    const people =
      syntheticAuthors(
        rng.fork(`names${attempt}`),
        options.names,
        template.length,
      ) ?? template;
    const authors = people.map((person) => formatName(person, true));
    const year = rng.between(options.maxYear - 6, options.maxYear - 1);
    const word = normalize(title).split(' ')[0]!;
    const lead = keyPart(people[0]!.family) || surnames[0]!.toLowerCase();
    const base = `${lead}${year}${word}`;
    let key = base;
    for (let n = 2; options.taken.has(key); n++) key = `${base}${n}`;
    // The template-first path needs the legacy key and fallback values only.
    if (options.keySeedOnly)
      return {
        key,
        title,
        source: `@misc{${key}, title={${title}}, author={${authors.join(' and ')}}, year={${year}}}`,
      };
    const journal = rng.next() < 0.25;
    const venue = journal ? rng.pick(JOURNALS) : rng.pick(CONFERENCES);
    const lines = [
      `@${journal ? 'article' : 'inproceedings'}{${key},`,
      `  title = {${title}},`,
      `  author = {${authors.join(' and ')}},`,
      `  ${journal ? 'journal' : 'booktitle'} = {${venue}},`,
      `  year = {${year}}`,
      `}`,
      '',
    ];
    return { key, title, source: lines.join(options.newline) };
  }
  throw new Error('E1_NO_FREE_TITLE');
}

/** Keep the original key so the blinding permutation and donor order stay fixed. */
export interface RealEntryTemplate {
  entry: Entry;
  bibliography: readonly Entry[];
  manuscriptYear: number;
}

export function canTemplate(entry: Entry, manuscriptYear: number) {
  if (entry.fields.length !== entry.allFields.length) return false;
  const values = new Map(
    entry.fields.map(({ name, expression }) => [
      name.toLowerCase(),
      decodeValue(expression),
    ]),
  );
  const year = values.get('year')?.value.trim();
  return (
    Boolean(
      values.get('title')?.value.trim() && values.get('author')?.value.trim(),
    ) &&
    [...values.values()].every(
      (value) => value !== null && value.style !== 'concat',
    ) &&
    (year === undefined ||
      (/^\d{4}$/.test(year) && Number(year) <= manuscriptYear + 1))
  );
}

export function useEntryTemplate(
  fabricated: FabricatedEntry,
  entries: readonly Entry[],
  rng: Rng,
  newline: string,
  names: NameParts,
  knownTitles: ReadonlySet<string> = new Set(),
  percentile?: number,
  real?: RealEntryTemplate,
): FabricatedEntry {
  const parsed = parse(fabricated.source);
  if (!parsed.ok) throw new Error('E1_INVALID_FABRICATION');
  const old = parsed.document.entries[0]!;
  const value = (entry: Entry, name: string) =>
    decodeValue(
      entry.fields.find((field) => field.name.toLowerCase() === name)
        ?.expression ?? '',
    )?.value ?? '';
  const sameType = entries.filter(
    (entry) =>
      entry.type.toLowerCase() === old.type.toLowerCase() &&
      entry.fields.length === entry.allFields.length &&
      value(entry, 'title') &&
      value(entry, 'author'),
  );
  if (!real && !sameType.length) throw new Error('E1_NO_SAME_TYPE_TEMPLATE');
  const ordered = [...sameType].sort(
    (a, b) => Number(!!value(a, 'pages')) - Number(!!value(b, 'pages')),
  );
  const template =
    real?.entry ??
    (percentile === undefined
      ? rng.fork('template').pick(ordered)
      : ordered[Math.floor(percentile * ordered.length)]!);
  const templateTitle = value(template, 'title');
  const lower = fabricated.title.toLowerCase();
  const vocabulary = [
    ...new Set(
      [...QUALITIES, ...METHODS, ...TASKS].flatMap(
        (text) => text.toLowerCase().match(/[a-z]{5,}/g) ?? [],
      ),
    ),
  ];
  const replacements = [...templateTitle.matchAll(/\b[A-Z]?[a-z]{4,}\b/g)]
    .flatMap(({ 0: word, index }) =>
      vocabulary
        .filter(
          (candidate) =>
            candidate !== word.toLowerCase() &&
            Math.abs(candidate.length - word.length) <= 1,
        )
        .map((candidate) => ({
          lengthChange: Math.abs(candidate.length - word.length),
          title:
            templateTitle.slice(0, index) +
            (word[0] === word[0]!.toUpperCase()
              ? candidate[0]!.toUpperCase() + candidate.slice(1)
              : candidate) +
            templateTitle.slice(index + word.length),
        })),
    )
    .filter(({ title }) => !knownTitles.has(normalize(title)));
  const ranked = rng
    .fork('title')
    .shuffle(replacements)
    .sort((a, b) => a.lengthChange - b.lengthChange);
  const title = ranked[0]?.title ?? lower[0]!.toUpperCase() + lower.slice(1);
  const oneYear = Number(value(template, 'year'));
  const year =
    real && oneYear
      ? String(
          rng
            .fork('year')
            .between(oneYear - 1, Math.min(oneYear + 1, real.manuscriptYear)),
        )
      : oneYear > 1900 && oneYear <= 2026
        ? String(oneYear)
        : value(old, 'year');
  const templateAuthors = value(template, 'author');
  const mixed = splitAuthors(templateAuthors).map(({ text }, i) => {
    const author = parsePerson(text);
    if (!author)
      return text.trim().toLowerCase() === 'others' ? 'others' : null;
    const givens = rng
      .fork('given:' + i)
      .shuffle(names.givens)
      .filter(
        (given) =>
          !names.real.has(foldName(given + ' ' + author.family)) &&
          foldName(given) !== foldName(author.given),
      )
      .sort(
        (a, b) =>
          Math.abs(a.length - author.given.length) -
          Math.abs(b.length - author.given.length),
      );
    return givens[0]
      ? formatName(
          { family: author.family, given: givens[0] },
          text.includes(','),
        )
      : null;
  });
  const pages = /^(\d+)([-–]+)(\d+)$/.exec(value(template, 'pages').trim());
  const firstPage = pages
    ? Math.max(1, Number(pages[1]) + rng.fork('page-start').between(-7, 7))
    : rng.fork('pages').between(100, 9980);
  const similarVenue = (field: string, list: readonly string[]) => {
    const source = value(template, field);
    return rng
      .fork('venue:' + field)
      .shuffle(list)
      .sort(
        (a, b) =>
          Math.abs(a.length - source.length) -
          Math.abs(b.length - source.length),
      )[0]!;
  };
  const venueFields = new Set([
    'journal',
    'booktitle',
    'publisher',
    'howpublished',
    'institution',
    'school',
  ]);
  function realVenue(field: string) {
    const alternatives = real!.bibliography
      .filter((entry) => entry !== template)
      .map((entry) => value(entry, field))
      .filter((text) => text.trim());
    return alternatives.length
      ? rng.fork('venue:' + field).pick(alternatives)
      : value(template, field);
  }
  const snippets = [
    'We propose a method that combines complementary representations for the task.',
    'The experimental design compares the proposed approach with established methods under common settings.',
    'Results across datasets show how the method responds to changes in the available training samples.',
    'An ablation study examines the contribution of the major components of the procedure.',
    'The evaluation also considers limitations and reports variation in the measured outcomes.',
  ];
  const abstractLength = value(template, 'abstract').length;
  const abstractWords = [
    'We present a study on ' + normalize(title) + '.',
    ...rng.fork('abstract').shuffle(snippets),
  ]
    .join(' ')
    .split(' ');
  let abstract = abstractWords[0]!;
  for (let i = 1; abstract.length < abstractLength; i++) {
    const next = abstractWords[i % abstractWords.length]!;
    if (abstract.length + next.length + 1 > abstractLength) break;
    abstract += ' ' + next;
  }
  const fitLength = (text: string, length: number) => {
    if (length === 0) return '';
    return text.repeat(Math.ceil(length / text.length)).slice(0, length);
  };
  const fields = template.allFields.map(({ name, expression }) => {
    const field = name.toLowerCase();
    const decoded = decodeValue(expression);
    const stream = rng.fork(field);
    const values: Record<string, string> = {
      title,
      author: mixed.some((name) => name && name !== 'others')
        ? mixed.filter(Boolean).join(' and ')
        : value(old, 'author'),
      year,
      journal: field === 'journal' ? similarVenue('journal', JOURNALS) : '',
      booktitle:
        field === 'booktitle' ? similarVenue('booktitle', CONFERENCES) : '',
      pages:
        firstPage + (pages?.[2] ?? '--') + (firstPage + stream.between(5, 18)),
      volume: String(
        Math.max(1, (Number(decoded?.value) || 30) + stream.between(-4, 4)),
      ),
      number: String(
        Math.max(1, (Number(decoded?.value) || 5) + stream.between(-2, 2)),
      ),
      doi: '10.5555/' + fabricated.key,
      eprint: year.slice(-2) + '01.' + stream.between(10000, 99999),
      url: 'https://example.org/papers/' + fabricated.key,
      abstract,
    };
    const generated =
      real && venueFields.has(field)
        ? realVenue(field)
        : real && field === 'abstract'
          ? fitLength(abstractWords.join(' ') + ' ', decoded?.value.length ?? 0)
          : real && field === 'keywords'
            ? fitLength(
                normalize(title).split(' ').join(', ') + ', ',
                decoded?.value.length ?? 0,
              )
            : values[field];
    return (
      '  ' +
      name +
      ' = ' +
      (generated === undefined
        ? expression
        : encodeValue(generated, decoded?.style))
    );
  });
  return {
    key: fabricated.key,
    title,
    source: [
      '@' + template.type + '{' + fabricated.key + ',',
      fields.join(',' + newline),
      '}',
      '',
    ].join(newline),
  };
}
