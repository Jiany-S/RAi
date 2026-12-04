import type {
  ResolvedRecord,
  ReferenceResolver,
} from '../connectors/resolver.js';
import { canonicalQuery } from '../references/resolution-contracts.js';
import type { Observation } from '../references/resolution-contracts.js';
import { discoveryFromResolver } from '../references/audit/evidence.js';
import { deterministicEvidencePort, ReviewSessions } from './service.js';

/** Synthetic engineering walkthrough. Neither this record nor its support is a research result. */
const record: ResolvedRecord = {
  title: 'Synthetic exposure improves recall',
  authors: ['Demo, Alex'],
  year: 2026,
  venue: 'Synthetic Fixture Journal',
  type: 'journal-article',
  doi: '10.0000/rai.synthetic.example',
  arxivId: null,
  source: 'synthetic-offline-fixture',
  sourceUrl: 'https://example.invalid/rai-synthetic',
  retrievedAt: '2026-11-28T00:00:00Z',
  abstract: 'Synthetic exposure improved recall.',
};
const publicRecord: ResolvedRecord = {
  title: 'Attention Is All You Need',
  authors: [
    'Vaswani, Ashish',
    'Shazeer, Noam',
    'Parmar, Niki',
    'Uszkoreit, Jakob',
    'Jones, Llion',
    'Gomez, Aidan N.',
    'Kaiser, Lukasz',
    'Polosukhin, Illia',
  ],
  year: 2017,
  venue: 'Advances in Neural Information Processing Systems',
  type: 'journal-article',
  doi: '10.48550/arXiv.1706.03762',
  arxivId: '1706.03762',
  source: 'arxiv-public-offline-fixture',
  sourceUrl: 'https://arxiv.org/abs/1706.03762',
  retrievedAt: '2026-12-01T00:00:00Z',
  abstract:
    'We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely. Experiments on two machine translation tasks show these models to be superior in quality while being more parallelizable and requiring significantly less time to train.',
};
const publicReference = {
  title: publicRecord.title,
  authors: [...publicRecord.authors],
  year: publicRecord.year ?? 2017,
  venue:
    publicRecord.venue ?? 'Advances in Neural Information Processing Systems',
  ...(publicRecord.doi ? { doi: publicRecord.doi } : {}),
  ...(publicRecord.arxivId ? { arxivId: publicRecord.arxivId } : {}),
};
const publicAbstract = publicRecord.abstract ?? '';
const found = { status: 'found' as const, records: [record] };
const resolver: ReferenceResolver = {
  async lookupById(input) {
    return input.doi === record.doi ? found : { status: 'not-found' };
  },
  async lookupByEntry(input) {
    return input.title === record.title ? found : { status: 'not-found' };
  },
};
const publicFound = { status: 'found' as const, records: [publicRecord] };
const publicResolver: ReferenceResolver = {
  async lookupById(input) {
    return input.doi?.toLowerCase().includes('arxiv.1706.03762')
      ? publicFound
      : { status: 'not-found' };
  },
  async lookupByEntry(input) {
    return input.title?.toLowerCase().includes('attention is all you need')
      ? publicFound
      : { status: 'not-found' };
  },
};
export function createSyntheticDemoSessions() {
  const observations = new Map<string, Observation>();
  return new ReviewSessions({
    template: {
      id: 'synthetic-demo-template',
      citationCommand: 'cite',
      punctuation: 'before',
      bibliography: 'refs.bib',
      required: ['authors', 'year', 'venue'],
    },
    evidence: deterministicEvidencePort({
      discover: discoveryFromResolver(resolver),
      resolution: {
        resolvers: { crossref: resolver },
        cache: {
          async read(index, query) {
            return observations.get(index + canonicalQuery(query));
          },
          async write(index, query, value) {
            observations.set(index + canonicalQuery(query), value);
          },
        },
      },
    }),
  });
}

export async function seedSyntheticDemo(
  sessions: ReviewSessions,
  options: { emptyBibliography?: boolean } = {},
) {
  const claim = 'Synthetic exposure improved recall.';
  const opened = sessions.open({
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        claim +
        '\n\n' +
        (options.emptyBibliography ? '\\bibliographystyle{plain}\n' : '') +
        '\\bibliography{refs}\n\\end{document}\n',
      'refs.bib': options.emptyBibliography
        ? ''
        : '@article{synthetic,\n title={Synthetic exposure improves recall},\n author={Demo, Alex},\n year={2026},\n journal={Synthetic Fixture Journal},\n doi={10.0000/rai.synthetic.example}\n}\n',
    },
  });
  const ref = { sessionId: opened.sessionId, revision: opened.revision };
  const batch = sessions.nextBatch(ref);
  if (!batch) throw new Error('DEMO_BATCH_MISSING');
  sessions.recordAssessment({
    ...ref,
    assessment: {
      batchId: batch.id,
      revision: ref.revision,
      attribution: {
        host: 'synthetic-offline-fixture',
        model: 'no-model-called',
      },
      paragraphs: batch.paragraphs.map((paragraph) => ({
        paragraphId: paragraph.id,
        findings: paragraph.text.includes(claim)
          ? [
              {
                claim,
                kind: 'uncited-claim',
                reason:
                  'Synthetic walkthrough of an uncited claim; not a semantic evaluation.',
                ambiguous: false,
              },
            ]
          : [],
      })),
    },
  });
  const gap = sessions.report(ref).findings[0]?.gap;
  if (!gap) throw new Error('DEMO_CLAIM_MISSING');
  const prepared = await sessions.inspectEvidence(
    {
      ...ref,
      claimId: gap.id,
      input: options.emptyBibliography ? { searchTerms: record.title } : {},
    },
    AbortSignal.timeout(10_000),
  );
  const evidence = prepared.candidates.find(
    (candidate) => candidate.identity === 'verified',
  );
  if (!evidence) throw new Error('DEMO_EVIDENCE_MISSING');
  sessions.recordEvidenceAssessment({
    ...ref,
    claimId: gap.id,
    evidenceId: evidence.id,
    assessment: {
      attribution: {
        host: 'synthetic-offline-fixture',
        model: 'no-model-called',
      },
      answer: {
        label: 'supported',
        explanation:
          'Synthetic exact-text fixture only; no inference or research-quality claim.',
        sentenceQuotes: [{ text: claim, start: 0, end: claim.length }],
        abstractQuotes: [{ text: claim, start: 0, end: claim.length }],
      },
    },
  });
  sessions.previewCitation({
    ...ref,
    claimId: gap.id,
    evidenceId: evidence.id,
    templateId: 'synthetic-demo-template',
  });
  return ref;
}

/** Public scholarly example copied into a local fixture; the demo makes no network calls. */
export function createPublicDemoSessions() {
  const observations = new Map<string, Observation>();
  return new ReviewSessions({
    template: {
      id: 'public-demo-template',
      citationCommand: 'cite',
      punctuation: 'before',
      bibliography: 'refs.bib',
      required: ['authors', 'year', 'venue'],
    },
    evidence: deterministicEvidencePort({
      resolution: {
        resolvers: { crossref: publicResolver },
        cache: {
          async read(index, query) {
            return observations.get(index + canonicalQuery(query));
          },
          async write(index, query, value) {
            observations.set(index + canonicalQuery(query), value);
          },
        },
      },
      preferred: [
        {
          reference: publicReference,
          file: 'refs.bib',
          key: 'vaswani2017attention',
        },
      ],
    }),
  });
}

export async function seedPublicDemo(sessions: ReviewSessions) {
  const claims = [
    'The Transformer is a new sequence transduction architecture based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
    'The Transformer is more parallelizable and requires significantly less time to train than recurrent alternatives.',
  ];
  const abstractQuotes = [
    'We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
    'Experiments on two machine translation tasks show these models to be superior in quality while being more parallelizable and requiring significantly less time to train.',
  ];
  const opened = sessions.open({
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        'Attention-based sequence models have changed how researchers design neural systems. ' +
        claims[0] +
        '\n\n' +
        'This shift is also practical for experimentation: ' +
        claims[1] +
        '\n\nThe paper remains a useful starting point for studying modern sequence modeling.\n\n' +
        '\\bibliography{refs}\n\\end{document}\n',
      'refs.bib':
        '@article{vaswani2017attention,\n title={Attention Is All You Need},\n author={Vaswani, Ashish and Shazeer, Noam and Parmar, Niki and Uszkoreit, Jakob and Jones, Llion and Gomez, Aidan N. and Kaiser, Lukasz and Polosukhin, Illia},\n year={2017},\n journal={Advances in Neural Information Processing Systems},\n doi={10.48550/arXiv.1706.03762},\n url={https://arxiv.org/abs/1706.03762}\n}\n',
    },
  });
  const ref = { sessionId: opened.sessionId, revision: opened.revision };
  const batch = sessions.nextBatch(ref);
  if (!batch) throw new Error('PUBLIC_DEMO_BATCH_MISSING');
  sessions.recordAssessment({
    ...ref,
    assessment: {
      batchId: batch.id,
      revision: ref.revision,
      attribution: { host: 'public-offline-fixture', model: 'no-model-called' },
      paragraphs: batch.paragraphs.map((paragraph) => ({
        paragraphId: paragraph.id,
        findings: claims
          .filter((claim) => paragraph.text.includes(claim))
          .map((claim) => ({
            claim,
            kind: 'uncited-claim' as const,
            reason:
              'This claim is reproduced from the public paper abstract but is missing an in-text citation.',
            ambiguous: false,
          })),
      })),
    },
  });
  const report = sessions.report(ref);
  for (const [index, finding] of report.findings.entries()) {
    const prepared = await sessions.inspectEvidence(
      { ...ref, claimId: finding.gap.id, input: {} },
      AbortSignal.timeout(10_000),
    );
    const evidence = prepared.candidates.find(
      (candidate) => candidate.identity === 'verified',
    );
    if (!evidence) throw new Error('PUBLIC_DEMO_EVIDENCE_MISSING');
    sessions.recordEvidenceAssessment({
      ...ref,
      claimId: finding.gap.id,
      evidenceId: evidence.id,
      assessment: {
        attribution: {
          host: 'public-offline-fixture',
          model: 'no-model-called',
        },
        answer: {
          label: 'supported',
          explanation:
            'Exact excerpt from the public arXiv abstract, stored locally for this walkthrough.',
          sentenceQuotes: [
            {
              text: finding.gap.claim,
              start: 0,
              end: finding.gap.claim.length,
            },
          ],
          abstractQuotes: [
            {
              text: abstractQuotes[index]!,
              start: publicAbstract.indexOf(abstractQuotes[index]!),
              end:
                publicAbstract.indexOf(abstractQuotes[index]!) +
                abstractQuotes[index]!.length,
            },
          ],
        },
      },
    });
    sessions.previewCitation({
      ...ref,
      claimId: finding.gap.id,
      evidenceId: evidence.id,
      templateId: 'public-demo-template',
    });
  }
  return ref;
}
