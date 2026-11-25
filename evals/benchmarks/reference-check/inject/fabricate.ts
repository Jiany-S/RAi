// E1: a reference that does not exist, built from templates (RC-04).
// Whether a generated entry happens to resolve in an index is checked when
// the benchmark is built (RC-06); a resolving entry is regenerated there.
import {
  drawName,
  formatName,
  keyPart,
  usable,
  type NameParts,
  type Person,
} from './names.js';
import type { Rng } from './rng.js';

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
    const journal = rng.next() < 0.25;
    const venue = journal ? rng.pick(JOURNALS) : rng.pick(CONFERENCES);
    const word = normalize(title).split(' ')[0]!;
    const lead = keyPart(people[0]!.family) || surnames[0]!.toLowerCase();
    const base = `${lead}${year}${word}`;
    let key = base;
    for (let n = 2; options.taken.has(key); n++) key = `${base}${n}`;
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
