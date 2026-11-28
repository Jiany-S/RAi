import { createHash } from 'node:crypto';

/**
 * Deterministic, self-authored synthetic LaTeX/BibTeX projects with the size
 * and structure of real CS papers (sections, \input files, dense related-work
 * citations, equations, figures, footnotes and a full bibliography).
 *
 * This is capacity/plumbing data only. The prose is generated from neutral word
 * banks, so it carries no research content, licence or annotation value. It is
 * NOT a development paper, gold label set or quality benchmark.
 */
export const syntheticPaperVersion = 'synthetic-paper@1';

export interface SyntheticPaperShape {
  /** Paragraph counts per section, in order. */
  sections: readonly { title: string; paragraphs: number; citeRate: number }[];
  /** Split sections across \input files (true for long papers). */
  inputs: boolean;
  bibEntries: number;
  /** Inclusive paragraph character bounds before LaTeX markup is added. */
  minChars: number;
  maxChars: number;
  seed: number;
}

export const syntheticPaperShapes = {
  /** About an eight-page conference paper. */
  conference: {
    sections: [
      { title: 'Introduction', paragraphs: 6, citeRate: 0.45 },
      { title: 'Related Work', paragraphs: 8, citeRate: 0.9 },
      { title: 'Method', paragraphs: 8, citeRate: 0.25 },
      { title: 'Experiments', paragraphs: 10, citeRate: 0.3 },
      { title: 'Discussion', paragraphs: 5, citeRate: 0.35 },
      { title: 'Conclusion', paragraphs: 2, citeRate: 0.1 },
    ],
    inputs: false,
    bibEntries: 42,
    minChars: 380,
    maxChars: 1500,
    seed: 20261128,
  },
  /** About a journal-length paper split over several \input files. */
  journal: {
    sections: [
      { title: 'Introduction', paragraphs: 10, citeRate: 0.45 },
      { title: 'Background', paragraphs: 12, citeRate: 0.7 },
      { title: 'Related Work', paragraphs: 16, citeRate: 0.9 },
      { title: 'Method', paragraphs: 16, citeRate: 0.25 },
      { title: 'Experiments', paragraphs: 22, citeRate: 0.3 },
      { title: 'Analysis', paragraphs: 12, citeRate: 0.3 },
      { title: 'Discussion', paragraphs: 8, citeRate: 0.35 },
      { title: 'Conclusion', paragraphs: 3, citeRate: 0.1 },
    ],
    inputs: true,
    bibEntries: 95,
    minChars: 380,
    maxChars: 1700,
    seed: 20261129,
  },
} as const satisfies Record<string, SyntheticPaperShape>;

const subjects = [
  'the proposed encoder',
  'sparse retrieval',
  'the baseline pipeline',
  'contrastive pretraining',
  'the evaluation protocol',
  'curriculum scheduling',
  'adaptive tokenization',
  'the calibration step',
  'graph propagation',
  'the annotation scheme',
  'low-rank adaptation',
  'the ablated variant',
];
const verbs = [
  'improves',
  'reduces',
  'stabilizes',
  'changes',
  'matches',
  'degrades',
  'accelerates',
  'constrains',
];
const objects = [
  'downstream recall',
  'calibration error',
  'training variance',
  'memory use during inference',
  'agreement between annotators',
  'robustness under distribution shift',
  'the number of required labels',
  'latency on long inputs',
];
const qualifiers = [
  'on held-out folds',
  'for short documents',
  'when supervision is scarce',
  'across three random seeds',
  'under the default budget',
  'relative to prior reports',
  'in the low-resource setting',
  'after normalization',
];
const connectives = [
  'In contrast,',
  'Moreover,',
  'However,',
  'Consequently,',
  'In particular,',
  'As a result,',
  'Notably,',
  'Similarly,',
];

function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SyntheticPaper {
  version: typeof syntheticPaperVersion;
  shape: keyof typeof syntheticPaperShapes;
  draft: { root: string; sources: Record<string, string> };
  /** Bibliography metadata, for offline resolvers that echo cited works. */
  references: {
    key: string;
    title: string;
    authors: string[];
    year: number;
    venue: string;
    doi: string;
  }[];
  stats: {
    files: number;
    sourceBytes: number;
    bibBytes: number;
    paragraphs: number;
    citations: number;
    sha256: string;
  };
}

/** Build one deterministic synthetic project of the named shape. */
export function syntheticPaper(
  shapeName: keyof typeof syntheticPaperShapes,
): SyntheticPaper {
  const shape: SyntheticPaperShape = syntheticPaperShapes[shapeName];
  const random = rng(shape.seed);
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(random() * items.length)]!;
  const keys = Array.from(
    { length: shape.bibEntries },
    (_, index) => `ref${String(index + 1).padStart(3, '0')}`,
  );
  let sentenceCounter = 0,
    citations = 0,
    paragraphs = 0;
  const sentence = (cite: boolean) => {
    sentenceCounter++;
    const lead = sentenceCounter % 3 === 0 ? pick(connectives) + ' ' : '';
    const body = `${pick(subjects)} ${pick(verbs)} ${pick(objects)} ${pick(qualifiers)}`;
    const text = lead
      ? lead + ' ' + body
      : body.charAt(0).toUpperCase() + body.slice(1);
    if (!cite) return `${text} (observation ${sentenceCounter}).`;
    const count = 1 + Math.floor(random() * 3);
    const cited = Array.from({ length: count }, () => pick(keys));
    citations += new Set(cited).size;
    return `${text} (observation ${sentenceCounter})~\\cite{${[...new Set(cited)].join(',')}}.`;
  };
  const paragraph = (citeRate: number) => {
    paragraphs++;
    const target =
      shape.minChars +
      Math.floor(random() * (shape.maxChars - shape.minChars + 1));
    let text = '';
    while (text.length < target)
      text += (text ? ' ' : '') + sentence(random() < citeRate);
    if (paragraphs % 9 === 0)
      text += `\\footnote{Implementation detail ${paragraphs} is listed in the appendix.}`;
    return text.replace(/  +/g, ' ');
  };
  const sections = shape.sections.map((section, index) => {
    const body: string[] = [`\\section{${section.title}}`];
    for (let i = 0; i < section.paragraphs; i++) {
      body.push(paragraph(section.citeRate));
      if (section.title === 'Method' && i === 2)
        body.push(
          '\\begin{equation}\n  \\mathcal{L} = \\sum_{i=1}^{n} \\ell(f(x_i), y_i) + \\lambda \\lVert \\theta \\rVert_2^2\n\\end{equation}',
        );
      if (section.title === 'Experiments' && i === 4)
        body.push(
          `\\begin{figure}[t]\n  \\centering\n  \\fbox{Synthetic placeholder}\n  \\caption{Synthetic figure ${index}.}\n  \\label{fig:s${index}}\n\\end{figure}`,
        );
    }
    return {
      file: `sections/${section.title.toLowerCase().replace(/\s+/g, '-')}.tex`,
      text: body.join('\n\n') + '\n',
    };
  });
  const sources: Record<string, string> = {};
  const preamble =
    '\\documentclass{article}\n\\usepackage{amsmath}\n\\title{A Synthetic Capacity Fixture}\n\\author{Fixture Author}\n\\begin{document}\n\\maketitle\n\\begin{abstract}\n' +
    paragraph(0) +
    '\n\\end{abstract}\n\n';
  const closing =
    '\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n';
  if (shape.inputs) {
    for (const section of sections) sources[section.file] = section.text;
    sources['main.tex'] =
      preamble +
      sections
        .map((s) => `\\input{${s.file.replace(/\.tex$/, '')}}`)
        .join('\n') +
      '\n' +
      closing;
  } else
    sources['main.tex'] =
      preamble + sections.map((s) => s.text).join('\n') + closing;
  const references = keys.map((key, index) => {
    const year = 2008 + (index % 17);
    const title = `${pick(subjects)
      .replace(/^the /, '')
      .replace(/^./, (c) =>
        c.toUpperCase(),
      )} for ${pick(objects)}: a study ${index + 1}`;
    return {
      key,
      title,
      authors: [
        `Alex Author${index + 1}`,
        `Sam Writer${(index * 7) % 31}`,
        `Kim Researcher${(index * 3) % 19}`,
      ],
      year,
      venue: 'Proceedings of the Synthetic Conference on Fixtures',
      doi: `10.0000/synthetic.${year}.${index + 1}`,
      pages: `${index * 10 + 1}--${index * 10 + 9}`,
    };
  });
  sources['refs.bib'] = references
    .map(
      (ref) =>
        `@inproceedings{${ref.key},
  title = {${ref.title}},
  author = {${ref.authors
    .map((name) => name.split(' ').reverse().join(', '))
    .join(' and ')}},
  booktitle = {${ref.venue}},
  year = {${ref.year}},
  pages = {${ref.pages}},
  doi = {${ref.doi}}
}
`,
    )
    .join('\n');
  const sourceBytes = Object.entries(sources).reduce(
    (sum, [, text]) => sum + Buffer.byteLength(text),
    0,
  );
  return {
    version: syntheticPaperVersion,
    shape: shapeName,
    draft: { root: 'main.tex', sources },
    references: references.map((ref) => ({
      key: ref.key,
      title: ref.title,
      authors: ref.authors,
      year: ref.year,
      venue: ref.venue,
      doi: ref.doi,
    })),
    stats: {
      files: Object.keys(sources).length,
      sourceBytes,
      bibBytes: Buffer.byteLength(sources['refs.bib']!),
      paragraphs,
      citations,
      sha256: createHash('sha256')
        .update(JSON.stringify(sources))
        .digest('hex'),
    },
  };
}
