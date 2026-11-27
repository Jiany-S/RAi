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
import { contentWords } from './topic.js';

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
  firstSurname?: string;
  year?: number;
  maximumSimilarity?: number;
  localSimilarity?: number;
  dropped?: string[];
}

const phraseBoundaries = new Set(
  'for with via in on of from to and using towards'.split(' '),
);
const excludedPhraseWords = new Set(
  'technical report overview introducing survey dataset card'.split(' '),
);
export type TitlePhrase = { title: number; words: string[] };

export function titlePhrases(titles: readonly string[]): TitlePhrase[] {
  return titles.flatMap((title, index) => {
    const tokens =
      title
        .replace(/\\[a-zA-Z]+/g, ' ')
        .match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*|:/gu) ?? [];
    const phrases: TitlePhrase[] = [];
    let start = 0;
    for (let end = 0; end <= tokens.length; end++) {
      const boundary = tokens[end]?.toLowerCase();
      if (
        boundary !== undefined &&
        boundary !== ':' &&
        !phraseBoundaries.has(boundary)
      )
        continue;
      const span = tokens.slice(start, end);
      const ahead = span
        .slice(0, -1)
        .map((word) => word[0]!.toLowerCase())
        .join('');
      const acronym = span.at(-1);
      if (
        span.length &&
        span.length <= 4 &&
        !span.some(
          (word, i) =>
            /\d/.test(word) ||
            excludedPhraseWords.has(word.toLowerCase()) ||
            (start + i > 0 &&
              /^\p{Lu}/u.test(word) &&
              !(
                word === acronym &&
                word.toLowerCase() === ahead &&
                word === word.toUpperCase()
              )),
        )
      )
        phrases.push({
          title: index,
          words: span.map((word) => word.toLowerCase()),
        });
      start = end + 1;
    }
    return phrases;
  });
}

const titlePatterns = [
  { slots: 2, words: 1, render: (a: string[]) => a.join(' for ') },
  { slots: 2, words: 1, render: (a: string[]) => a.join(' with ') },
  { slots: 2, words: 2, render: (a: string[]) => 'towards ' + a.join(' for ') },
  {
    slots: 2,
    words: 2,
    render: (a: string[]) => 'learning ' + a.join(' from '),
  },
  { slots: 2, words: 1, render: (a: string[]) => a.join(' via ') },
  {
    slots: 3,
    words: 1,
    render: (a: string[]) => a[0] + ': ' + a[1] + ' for ' + a[2],
  },
  { slots: 2, words: 2, render: (a: string[]) => 'on ' + a.join(' in ') },
];

export function fluentTitle(
  template: string,
  phrases: readonly TitlePhrase[],
  own: readonly string[][],
  evidence: FabricationEvidence,
  near: boolean,
  rng: Rng,
) {
  const model = titleTokens(template);
  const patterns = titlePatterns.filter(
    (pattern) => pattern.slots !== 3 || template.includes(':'),
  );
  const titleCase =
    model.slice(1).filter((word) => /^\p{Lu}/u.test(word)).length >
    (model.length - 1) / 2;
  let best:
    | { title: string; maximumSimilarity: number; localSimilarity: number }
    | undefined;
  let bestError = Infinity;
  for (let retry = 0; retry < 1800; retry++) {
    const pattern = rng.pick(patterns);
    const picked: TitlePhrase[] = [];
    for (let slot = 0; slot < pattern.slots; slot++) {
      const available = phrases.filter(
        (phrase) =>
          !picked.some((item) => item.title === phrase.title) &&
          (pattern.slots !== 3 || slot !== 0 || phrase.words.length <= 2),
      );
      if (!available.length) break;
      picked.push(rng.pick(available));
    }
    if (picked.length !== pattern.slots) continue;
    const words = picked.flatMap(({ words }) => words);
    if (
      new Set(words).size !== words.length ||
      Math.abs(words.length + pattern.words - model.length) > 2
    )
      continue;
    const plain = pattern.render(
      picked.map((phrase) => phrase.words.join(' ')),
    );
    const allWords = titleTokens(plain);
    if (
      new Set(allWords).size !== allWords.length ||
      phraseBoundaries.has(allWords.at(-1)!)
    )
      continue;
    const content = contentWords(plain);
    const localSimilarity = Math.max(
      0,
      ...own.map((title) => wordJaccard(content, title)),
    );
    if (
      localSimilarity >= 0.4 ||
      evidence.titles.some((title) => wordJaccard(content, title) >= 0.4)
    )
      continue;
    const maximumSimilarity = Math.max(
      localSimilarity,
      ...evidence.titles.map((title) => wordJaccard(content, title)),
    );
    const title = plain.replace(/[\p{L}\p{N}]+/gu, (word, i) =>
      (i === 0 && /^\p{Lu}/u.test(model[0] ?? '')) ||
      (titleCase && !phraseBoundaries.has(word) && word.length > 2)
        ? word[0]!.toUpperCase() + word.slice(1)
        : word,
    );
    let raw = template.trim();
    let depth = 0;
    while (raw.startsWith('{') && raw.endsWith('}')) {
      raw = raw.slice(1, -1);
      depth++;
    }
    const error =
      Math.abs(localSimilarity - (near ? 0.35 : 0.2)) +
      (localSimilarity >= 0.3 !== near ? 1 : 0);
    if (error >= bestError) continue;
    best = {
      title: '{'.repeat(depth) + title + '}'.repeat(depth),
      maximumSimilarity,
      localSimilarity,
    };
    bestError = error;
    if (error <= 0.02) break;
  }
  return best;
}

function wordsOfField(value: string) {
  return value.toLowerCase().match(/\p{L}+/gu) ?? [];
}

export function junkTokens(entry: Entry, evidence: FabricationEvidence) {
  return entry.fields
    .filter(({ name }) => !/^(title|author)$/i.test(name))
    .flatMap(({ expression }) =>
      wordsOfField(decodeValue(expression)?.value ?? expression).filter(
        (word) => !evidence.alphabetic.has(word),
      ),
    );
}

export const literalField = (entry: Entry, name: string) =>
  decodeValue(
    entry.fields.find((field) => field.name.toLowerCase() === name)
      ?.expression ?? '',
  )?.value ?? '';

export function wordJaccard(left: readonly string[], right: readonly string[]) {
  const rightWords = new Set(right);
  const intersection = left.filter((word) => rightWords.has(word)).length;
  return intersection / (left.length + right.length - intersection || 1);
}

export const surnamesOf = (authors: string) => [
  ...new Set(
    splitAuthors(withoutTail(authors).body)
      .map(({ text }) => foldName(parsePerson(text)?.family ?? ''))
      .filter(Boolean),
  ),
];

function withoutTail(value: string) {
  const tail = /(\s+and\s+others|,?\s+et\s+al\.?)\s*$/i.exec(value);
  return {
    body: tail ? value.slice(0, tail.index) : value,
    tail: tail?.[1] ?? '',
  };
}

export interface FabricationEvidence {
  titles: string[][];
  arxiv: Set<string>;
  maxima: Map<string, number>;
  dois: Set<string>;
  alphabetic: Set<string>;
}

const arxivPattern = /(?<!\d)(\d{4})\.(\d{4,5})(?:v\d+)?(?!\d)/gi;
const doiPattern = /\b10\.\d{4,9}\/[^\s<>"{}]+/gi;

export function fabricationEvidence(
  entries: readonly Entry[],
  snapshots: readonly unknown[],
): FabricationEvidence {
  const evidence: FabricationEvidence = {
    titles: [],
    arxiv: new Set(),
    maxima: new Map(),
    dois: new Set(),
    alphabetic: new Set(),
  };
  const addTitle = (title: string) => {
    const words = contentWords(title);
    if (words.length) evidence.titles.push(words);
  };
  function scan(value: unknown, title = false) {
    if (typeof value === 'string') {
      if (title) addTitle(value);
      for (const [, month, number] of value.matchAll(arxivPattern)) {
        if (Number(month!.slice(-2)) < 1 || Number(month!.slice(-2)) > 12)
          continue;
        evidence.arxiv.add(month + '.' + number);
        evidence.maxima.set(
          month!,
          Math.max(evidence.maxima.get(month!) ?? 0, Number(number)),
        );
      }
      for (const [doi] of value.matchAll(doiPattern))
        evidence.dois.add(doi.toLowerCase().replace(/[),.;]+$/, ''));
    } else if (Array.isArray(value)) {
      for (const child of value) scan(child, title);
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value))
        scan(child, /^(?:title|display_name)$/i.test(key));
    }
  }
  for (const entry of entries)
    for (const { name, expression } of entry.fields) {
      for (const word of wordsOfField(
        decodeValue(expression)?.value ?? expression,
      ))
        evidence.alphabetic.add(word);
      scan(
        decodeValue(expression)?.value ?? expression,
        name.toLowerCase() === 'title',
      );
    }
  for (const snapshot of snapshots) scan(snapshot);
  return evidence;
}

const venueFields = new Set([
  'journal',
  'booktitle',
  'publisher',
  'howpublished',
  'institution',
  'school',
]);
const arxivJournal = /arxiv\s*:\s*\d{4}\.\d{4,5}(?:v\d+)?/i;
const yearsInVenue = (text: string) =>
  [...text.replace(arxivJournal, '').matchAll(/\b(?:19|20)\d{2}\b/g)].map(
    ([year]) => Number(year),
  );
const cleanDoi = (value: string) =>
  value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
export const isPlaceholderHost = (host: string) =>
  /(?:^|\.)(?:example\.(?:org|com|net)|test|invalid|localhost|example)$/i.test(
    host,
  );

export function allocateArxiv(
  year: number,
  manuscriptDate: string,
  evidence: FabricationEvidence,
  rng: Rng,
) {
  const [yearLimit, monthLimit] = manuscriptDate.split('-').map(Number);
  if (year < 2007 || year > yearLimit!)
    throw new Error('E1_ARXIV_YEAR_OUT_OF_RANGE');
  const format = year < 2015 ? 4 : 5;
  const months = rng
    .shuffle(
      Array.from(
        { length: year === yearLimit ? monthLimit! : 12 },
        (_, i) => i + 1,
      ),
    )
    .filter((month) => year !== 2007 || month >= 4);
  for (const number of months) {
    const month = String(year).slice(-2) + String(number).padStart(2, '0');
    const limit = Math.min(
      evidence.maxima.get(month) ?? 15000,
      10 ** format - 1,
    );
    for (let attempt = 0; attempt < Math.min(limit, 500); attempt++) {
      const id =
        month + '.' + String(rng.between(1, limit)).padStart(format, '0');
      if (evidence.arxiv.has(id)) continue;
      evidence.arxiv.add(id);
      return id;
    }
  }
  throw new Error('E1_ARXIV_RANGE_EXHAUSTED');
}

function variedLiteral(value: string, rng: Rng) {
  return value.replace(/[a-zA-Z0-9]/g, (char) => {
    if (/[0-9]/.test(char)) return String(rng.int(10));
    return String.fromCharCode(
      (char === char.toUpperCase() ? 65 : 97) + rng.int(26),
    );
  });
}

export interface NewContent {
  evidence: FabricationEvidence;
  foreignTitles: readonly string[];
  foreignPeople: readonly string[];
  ordinary: readonly Entry[];
  manuscriptDate: string;
  near: boolean;
}

/** Generate content from a separate stream while retaining only the template format. */
export function fabricateFluentContent(
  key: string,
  templates: readonly Entry[],
  bibliography: readonly Entry[],
  content: NewContent,
  names: NameParts,
  rng: Rng,
  newline: string,
) {
  const { evidence, ordinary, near, manuscriptDate } = content;
  const titles = bibliography.map((entry) => literalField(entry, 'title'));
  const phrases = titlePhrases(titles);
  const own = titles.map(contentWords);
  const limit = Number(manuscriptDate.slice(0, 4));
  const groups = bibliography.map((entry) =>
    surnamesOf(literalField(entry, 'author')),
  );
  const shared = (group: readonly string[], selected: readonly string[]) =>
    group.filter((name) => selected.includes(name)).length;
  const distribution = bibliography.flatMap((entry, index) =>
    ordinary.includes(entry)
      ? [
          Math.max(
            0,
            ...groups.map((group, i) =>
              index === i ? 0 : shared(group, groups[index]!),
            ),
          ),
        ]
      : [],
  );
  const people = bibliography.flatMap((entry) =>
    splitAuthors(withoutTail(literalField(entry, 'author')).body)
      .map(({ text }) => parsePerson(text))
      .filter((person): person is Person => person !== null),
  );
  const personKey = (family: string, given: string) =>
    foldName(family + ', ' + given);
  const real = new Set([
    ...names.real,
    ...people.map(({ family, given }) => personKey(family, given)),
  ]);
  const nonNames = /^(?:test|others|anonymous|team|contributors)$/i;
  const initials = /^(?:\p{L}\.\s*)+$/u;
  const presence = (entry: Entry) =>
    ['volume', 'number', 'pages', 'publisher']
      .map((field) => Boolean(literalField(entry, field)))
      .join(',');
  for (const template of rng.fork('template').shuffle([...templates])) {
    const stream = rng.fork(template.key);
    const originalTitle = literalField(template, 'title');
    if (
      titleTokens(originalTitle).length >
      (originalTitle.includes(':') ? 13 : 12)
    )
      continue;
    const title = fluentTitle(
      originalTitle,
      phrases,
      own,
      evidence,
      near,
      stream.fork('title'),
    );
    if (!title) continue;
    const format = withoutTail(literalField(template, 'author'));
    const model = splitAuthors(format.body);
    const excluded = surnamesOf(format.body);
    const families = new Map(
      people
        .filter(
          ({ family }) =>
            /^[\p{L}\p{M}]+(?:[- '’][\p{L}\p{M}]+)*$/u.test(family) &&
            !nonNames.test(family) &&
            !excluded.includes(foldName(family)),
        )
        .map(({ family }) => [foldName(family), family]),
    );
    const authors = stream.fork('authors');
    const wanted = Math.max(
      1,
      Math.min(
        model.length,
        distribution.length ? authors.fork('sharing').pick(distribution) : 1,
      ),
    );
    let author: { text: string; surname: string; target: number } | undefined;
    for (let attempt = 0; attempt < 200; attempt++) {
      const target = attempt < 100 ? wanted : Math.max(1, wanted - 1);
      const anchor = authors.pick(groups);
      const order = authors
        .shuffle([...families.keys()])
        .sort(
          (a, b) => Number(anchor.includes(b)) - Number(anchor.includes(a)),
        );
      const selected: string[] = [];
      const printed: string[] = [];
      for (const { text } of model) {
        const abbreviated = initials.test(parsePerson(text)?.given ?? '');
        for (const surname of order) {
          if (selected.includes(surname)) continue;
          const family = families.get(surname)!;
          if (
            !selected.length &&
            (!keyPart(family) || keyPart(family).length > key.length - 6)
          )
            continue;
          if (
            groups.some((group) => {
              const count = shared(group, [...selected, surname]);
              return count > target || (count > 0 && count === group.length);
            })
          )
            continue;
          const givens = people.filter(
            (person) =>
              foldName(person.family) !== surname &&
              !nonNames.test(person.given) &&
              (/^\p{L}{2,}$/u.test(person.given) ||
                (abbreviated && initials.test(person.given))) &&
              !real.has(personKey(family, person.given)),
          );
          if (!givens.length) continue;
          selected.push(surname);
          printed.push(
            formatName(
              { family, given: authors.pick(givens).given },
              text.includes(','),
            ),
          );
          break;
        }
      }
      if (
        printed.length === model.length &&
        groups.some((group) => shared(group, selected) === target)
      ) {
        author = {
          text: printed.join(' and ') + format.tail,
          surname: families.get(selected[0]!)!,
          target,
        };
        break;
      }
    }
    if (!author) continue;
    const donors = bibliography.filter((entry) => {
      const year = Number(literalField(entry, 'year'));
      const venue = ['journal', 'booktitle', 'howpublished', 'series']
        .map((field) => literalField(entry, field))
        .join(' ');
      return (
        entry.type === template.type &&
        presence(entry) === presence(template) &&
        Number.isInteger(year) &&
        year >= 1800 &&
        year <= limit &&
        yearsInVenue(venue).every((date) => date === year)
      );
    });
    if (!donors.length) continue;
    const values = stream.fork('values');
    const donor = values.pick(donors);
    const from = (field: string) => literalField(donor, field);
    const wants = (field: string) => Boolean(literalField(template, field));
    const donorYear = Number(from('year'));
    const venue = ['journal', 'booktitle', 'howpublished', 'series']
      .map(from)
      .join(' ');
    const donorDoi = cleanDoi(from('doi'));
    const arxiv =
      wants('eprint') ||
      arxivJournal.test(venue) ||
      /^10\.48550\/arxiv\./i.test(donorDoi);
    const dated =
      yearsInVenue(venue).length || /\b\d+(?:st|nd|rd|th)\b/i.test(venue);
    const low = Math.max(arxiv ? 2007 : 1800, donorYear - 2);
    const high = Math.min(limit, donorYear + 2);
    if (low > high || (arxiv && dated && donorYear < 2007)) continue;
    const year = dated ? donorYear : values.between(low, high);
    const eprint = arxiv
      ? allocateArxiv(year, manuscriptDate, evidence, stream.fork('eprint'))
      : '';
    const digits = (value: string) =>
      value.replace(/\d/g, () => String(values.int(10)));
    let doi = '';
    const slash = donorDoi.indexOf('/');
    if (wants('doi') && slash > 0) {
      const head = donorDoi.slice(0, slash + 1);
      const tail = donorDoi.slice(slash + 1);
      for (let attempt = 0; attempt < 100; attempt++) {
        const next = /^arxiv\./i.test(tail)
          ? tail.slice(0, 6) + eprint
          : tail
              .split(/(\b(?:19|20)\d{2}\b)/)
              .map((part, i) => (i % 2 ? String(year) : digits(part)))
              .join('');
        const candidate = head + next;
        if (
          candidate !== donorDoi &&
          !evidence.dois.has(candidate.toLowerCase())
        ) {
          doi = candidate;
          break;
        }
      }
    }
    const range = /^(\d+)(\s*[-–]+\s*)(\d+)$/.exec(from('pages'));
    const first = range
      ? Math.max(1, Number(range[1]) + values.between(-2, 2))
      : 0;
    const length = range ? Number(range[3]) - Number(range[1]) + 1 : 0;
    const shift = (value: string) =>
      /^\d+$/.test(value)
        ? String(Math.max(1, Number(value) + values.between(-2, 2))).padStart(
            value.length,
            '0',
          )
        : value;
    const fields: Record<string, string> = {
      title: title.title,
      author: author.text,
      year: String(year),
      volume: shift(from('volume')),
      number: shift(from('number')),
      pages:
        range && length > 0
          ? first + range[2]! + (first + length - 1)
          : from('pages'),
      numpages: length > 0 ? String(length) : '',
      acmid: digits(from('acmid')),
      articleno: digits(from('articleno')),
      doi,
      eprint,
      date: from('date').replace(/^(?:19|20)\d{2}/, String(year)),
      url: eprint
        ? 'https://arxiv.org/abs/' + eprint
        : doi
          ? 'https://doi.org/' + doi
          : '',
    };
    const dropped: string[] = [];
    const printed = template.allFields.flatMap(({ name, expression }) => {
      const field = name.toLowerCase();
      const raw = fields[field] ?? from(field);
      const replacement = ['title', 'author'].includes(field)
        ? raw
        : raw.replace(arxivJournal, 'arXiv:' + eprint);
      const decoded = decodeValue(expression)!;
      if (
        !replacement ||
        (!['author', 'title'].includes(field) &&
          wordsOfField(replacement).some(
            (word) => !evidence.alphabetic.has(word),
          ))
      ) {
        dropped.push(field);
        return [];
      }
      return ['  ' + name + ' = ' + encodeValue(replacement, decoded.style)];
    });
    if (doi) evidence.dois.add(doi.toLowerCase());
    evidence.titles.push(contentWords(title.title));
    return {
      ...title,
      key,
      year,
      firstSurname: author.surname,
      template: template.key,
      donor: donor.key,
      dropped,
      sharing: [wanted, author.target],
      source: [
        '@' + template.type + '{' + key + ',',
        printed.join(',' + newline),
        '}',
        '',
      ].join(newline),
    };
  }
  throw new Error('E1_NO_FLUENT_TEMPLATE:' + key);
}

export function fabricateNewContent(
  key: string,
  template: Entry,
  bibliography: readonly Entry[],
  content: NewContent,
  names: NameParts,
  rng: Rng,
  newline: string,
): FabricatedEntry {
  const {
    evidence,
    foreignTitles,
    foreignPeople,
    ordinary,
    manuscriptDate,
    near,
  } = content;
  const value = (field: string) => literalField(template, field);
  const ordered = template.allFields.map(({ name }) => name.toLowerCase());
  const wants = (field: string) => ordered.includes(field);
  const result = newTitle(
    value('title'),
    foreignTitles,
    bibliography.map((entry) => contentWords(literalField(entry, 'title'))),
    evidence,
    near,
    rng.fork('title'),
  );

  const authorFormat = withoutTail(value('author'));
  const templatePeople = splitAuthors(authorFormat.body);
  const pool = foreignPeople.flatMap((text) => {
    const person = parsePerson(text);
    return person &&
      names.givens.includes(person.given) &&
      names.families.includes(person.family)
      ? [person]
      : [];
  });
  const templateSurnames = new Set(surnamesOf(value('author')));
  const ownSurnames = bibliography.map((entry) =>
    surnamesOf(literalField(entry, 'author')),
  );
  const localNames = new Set(ownSurnames.flat());
  const selected = new Set<string>();
  let firstSurname = '';
  const authors =
    templatePeople
      .map(({ text }, i) => {
        const stream = rng.fork('author:' + i);
        const families = stream.shuffle(pool);
        if (!Array.from(selected).some((name) => localNames.has(name)))
          families.sort(
            (a, b) =>
              Number(localNames.has(foldName(b.family))) -
              Number(localNames.has(foldName(a.family))),
          );
        const family = families.find(({ family }) => {
          const surname = foldName(family);
          return (
            keyPart(family).length > 0 &&
            (i !== 0 || keyPart(family).length <= key.length - 6) &&
            !templateSurnames.has(surname) &&
            !selected.has(surname) &&
            !ownSurnames.some(
              (group) =>
                group.includes(surname) &&
                group.some((member) => selected.has(member)),
            )
          );
        });
        if (!family) throw new Error('E1_NO_DISTINCT_SURNAME');
        const given = stream
          .shuffle(pool)
          .find(
            (person) =>
              foldName(person.family) !== foldName(family.family) &&
              !names.real.has(foldName(person.given + ' ' + family.family)),
          );
        if (!given) throw new Error('E1_NO_DISTINCT_GIVEN');
        selected.add(foldName(family.family));
        if (i === 0) firstSurname = family.family;
        return formatName(
          { family: family.family, given: given.given },
          text.includes(','),
        );
      })
      .join(' and ') + authorFormat.tail;

  const venues = ordered.filter((field) => venueFields.has(field));
  const yearLimit = Number(manuscriptDate.slice(0, 4));
  const years = ordinary
    .map((entry) => Number(literalField(entry, 'year')))
    .filter(
      (year) => Number.isInteger(year) && year >= 1800 && year <= yearLimit,
    );
  const donors = bibliography.flatMap((entry) => {
    const values = venues.map((field) => literalField(entry, field));
    if (values.some((text) => !text.trim())) return [];
    const doi = /^((?:10\.\d{4,9})\/)(.+)$/i.exec(
      cleanDoi(literalField(entry, 'doi')),
    );
    if (wants('doi') && !doi) return [];
    const dated = [...new Set(values.flatMap(yearsInVenue))];
    if (dated.length > 1) return [];
    const arxiv =
      values.some((text) => arxivJournal.test(text)) ||
      Boolean(doi?.[2]?.match(/^arxiv\./i));
    return [{ entry, values, doi, dated: dated[0], arxiv }];
  });
  const eligible = (year: number, donor: (typeof donors)[number]) =>
    (donor.dated === undefined || donor.dated === year) &&
    (!(wants('eprint') || donor.arxiv) || year >= 2007);
  const feasible = years.filter((year) =>
    donors.some((donor) => eligible(year, donor)),
  );
  if (!feasible.length) throw new Error('E1_NO_CONSISTENT_DONOR');
  const year = rng.fork('year').pick(feasible);
  const datedDonors = donors.filter((donor) => eligible(year, donor));
  const otherDonors = datedDonors.filter((donor) => donor.entry !== template);
  const donor = rng
    .fork('venue')
    .pick(otherDonors.length ? otherDonors : datedDonors);
  const ids = rng.fork('ids');
  const eprint =
    wants('eprint') || donor.arxiv
      ? allocateArxiv(year, manuscriptDate, evidence, ids.fork('eprint'))
      : '';
  let doi = '';
  if (wants('doi')) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const prefix = donor.doi![1]!;
      const ending = donor.doi![2]!;
      const suffix = /^arxiv\./i.test(ending)
        ? ending.slice(0, 6) + eprint
        : ending
            .split(/(\b(?:19|20)\d{2}\b)/)
            .map((part, i) => (i % 2 ? String(year) : variedLiteral(part, ids)))
            .join('');
      const candidate = prefix + suffix;
      if (!evidence.dois.has(candidate.toLowerCase())) {
        doi = candidate;
        evidence.dois.add(candidate.toLowerCase());
        break;
      }
    }
    if (!doi) throw new Error('E1_DOI_SPACE_EXHAUSTED');
  }
  let url = eprint
    ? 'https://arxiv.org/abs/' + eprint
    : doi
      ? 'https://doi.org/' + doi
      : '';
  if (wants('url') && !url) {
    const realUrls = bibliography
      .map((entry) => URL.parse(literalField(entry, 'url')))
      .filter(
        (item): item is URL =>
          item !== null &&
          /^https?:$/.test(item.protocol) &&
          !isPlaceholderHost(item.hostname) &&
          !item.username &&
          !item.password,
      );
    if (!realUrls.length) throw new Error('E1_NO_REAL_URL_HOST');
    const selected = rng.fork('url').pick(realUrls);
    url =
      'https://' +
      selected.host +
      '/papers/' +
      titleTokens(result.title).slice(0, 6).join('-').toLowerCase() +
      '-' +
      year;
  }
  const shape = (text: string, length: number) =>
    text.repeat(Math.ceil(length / text.length)).slice(0, length);
  const subject = titleTokens(result.title).join(' ');
  const pages = /^(\d+)([-–]+)(\d+)$/.exec(value('pages').trim());
  const start = pages
    ? Math.max(1, Number(pages[1]) + rng.fork('pages').between(-6, 6))
    : rng.fork('pages').between(20, 950);
  const fields: Record<string, string> = {
    ...Object.fromEntries(
      venues.map((field, i) => [
        field,
        donor.values[i]!.replace(arxivJournal, 'arXiv:' + eprint),
      ]),
    ),
    title: result.title,
    author: authors,
    year: String(year),
    doi,
    url,
    eprint,
    pages:
      start +
      (pages?.[2] ?? '--') +
      (start + rng.fork('end-page').between(5, 16)),
    volume: String(
      Math.max(
        1,
        (Number(value('volume')) || 30) + rng.fork('volume').between(-4, 4),
      ),
    ),
    number: String(
      Math.max(
        1,
        (Number(value('number')) || 5) + rng.fork('number').between(-2, 2),
      ),
    ),
    abstract: shape(
      'We present a study of ' +
        subject +
        ' and compare several methods on related tasks. ',
      value('abstract').length,
    ),
    keywords: shape(
      titleTokens(result.title).join(', ') + ', ',
      value('keywords').length,
    ),
    editor: authors,
    date: String(year) + '-01-01',
  };
  const printed = template.allFields.map(({ name, expression }) => {
    const field = name.toLowerCase();
    const decoded = decodeValue(expression)!;
    const original = decoded.value;
    const structural = [
      'archiveprefix',
      'langid',
      'language',
      'primaryclass',
    ].includes(field);
    const replacement =
      fields[field] ??
      (structural
        ? original
        : variedLiteral(original, rng.fork('field:' + field)));
    return '  ' + name + ' = ' + encodeValue(replacement, decoded.style);
  });
  evidence.titles.push(contentWords(result.title));
  return {
    ...result,
    key,
    firstSurname,
    year,
    source: [
      '@' + template.type + '{' + key + ',',
      printed.join(',' + newline),
      '}',
      '',
    ].join(newline),
  };
}

/** Use the bibliography's most frequent author–year–title separator pattern. */
export function visibleE1Key(
  item: FabricatedEntry,
  bibliography: readonly Entry[],
  taken: ReadonlySet<string>,
) {
  const patterns = new Map<string, number>();
  for (const { key } of bibliography) {
    const match = /^([a-z]+)([_:-]?)(?:19|20)\d{2}([_:-]?)[a-z]/i.exec(key);
    if (!match) continue;
    const pattern = (match[2] || ' ') + (match[3] || ' ');
    patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1);
  }
  const pattern = [...patterns].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '  ';
  const family = keyPart(item.firstSurname!);
  const title = titleTokens(item.title).map(keyPart).join('');
  const width = item.key.length;
  const separators = [...pattern].map((char) => char.trim());
  const year = String(item.year);
  const prefixed = family + separators[0] + year + separators[1];
  const prefix = prefixed.length < width ? prefixed : family + year;
  if (prefix.length >= width) throw new Error('E1_KEY_WIDTH_UNAVAILABLE');
  for (let suffix = 0; suffix < 100; suffix++) {
    const ending = suffix ? String(suffix) : '';
    const wordWidth = width - prefix.length - ending.length;
    if (wordWidth < 1) break;
    const candidate =
      prefix + (title || 'work').repeat(width).slice(0, wordWidth) + ending;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('E1_KEY_COLLISION');
}

const titleTokens = (title: string) =>
  title
    .replace(/\\[a-zA-Z]+/g, ' ')
    .match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];

export function newTitle(
  template: string,
  foreign: readonly string[],
  own: readonly string[][],
  evidence: FabricationEvidence,
  near: boolean,
  rng: Rng,
) {
  const model = titleTokens(template);
  const sources = foreign
    .map(titleTokens)
    .filter((tokens) => tokens.length >= 2);
  if (sources.length < 2) throw new Error('E1_NEEDS_FOREIGN_TITLES');
  const titleCase =
    model.slice(1).filter((word) => /^\p{Lu}/u.test(word)).length >
    (model.length - 1) / 2;
  let fallback:
    | { title: string; maximumSimilarity: number; localSimilarity: number }
    | undefined;
  let closest: typeof fallback;
  const target = near ? 0.35 : 0.22;
  const wordsInEvidence = new Map<string, number[]>();
  for (const [i, words] of evidence.titles.entries())
    for (const word of words) {
      const indices = wordsInEvidence.get(word) ?? [];
      indices.push(i);
      wordsInEvidence.set(word, indices);
    }
  for (let trial = 0; trial < 1800; trial++) {
    const length = rng.between(
      Math.max(3, model.length - 2),
      Math.max(3, model.length + 2),
    );
    const words: string[] = [];
    const sourceIndexes = new Set<number>();
    while (words.length < length) {
      const i = rng.int(sources.length);
      if (sourceIndexes.has(i) && sourceIndexes.size < sources.length) continue;
      sourceIndexes.add(i);
      const source = sources[i]!;
      const size = Math.min(
        source.length,
        rng.between(1, 3),
        length - words.length,
        Math.ceil(length / 2),
      );
      const start = rng.int(source.length - size + 1);
      words.push(...source.slice(start, start + size));
    }
    if (sourceIndexes.size < 2) continue;
    const styled = words.map((word, i) => {
      const lower = word.toLowerCase();
      const style = model[Math.floor((i * model.length) / words.length)] ?? '';
      if (/\p{Lu}/u.test(style) && !/\p{Ll}/u.test(style))
        return lower.toUpperCase();
      return /^\p{Lu}/u.test(style) || (titleCase && !style && word.length > 3)
        ? lower[0]!.toUpperCase() + lower.slice(1)
        : lower;
    });
    if (template.includes(':'))
      styled[Math.floor((styled.length - 1) / 2)] += ':';
    const title = styled.join(' ');
    const content = contentWords(title);
    if (content.length < 2) continue;
    const localSimilarity = Math.max(
      0,
      ...own.map((other) => wordJaccard(content, other)),
    );
    if (localSimilarity >= 0.4) continue;
    const possible = new Set(
      content.flatMap((word) => wordsInEvidence.get(word) ?? []),
    );
    let maximumSimilarity = localSimilarity;
    for (const index of possible) {
      maximumSimilarity = Math.max(
        maximumSimilarity,
        wordJaccard(content, evidence.titles[index]!),
      );
      if (maximumSimilarity >= 0.4) break;
    }
    if (maximumSimilarity >= 0.4) continue;
    let raw = template.trim();
    let depth = 0;
    while (raw.startsWith('{') && raw.endsWith('}')) {
      raw = raw.slice(1, -1);
      depth++;
    }
    const result = {
      title: '{'.repeat(depth) + title + '}'.repeat(depth),
      maximumSimilarity,
      localSimilarity,
    };
    if (
      localSimilarity >= 0.3 === near &&
      (!closest ||
        Math.abs(target - localSimilarity) <
          Math.abs(target - closest.localSimilarity))
    ) {
      closest = result;
      if (Math.abs(target - localSimilarity) < 0.015) return result;
    }
    fallback ??= result;
  }
  if (!closest && !fallback) throw new Error('E1_NO_DISTINCT_TITLE');
  return closest ?? fallback!;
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
