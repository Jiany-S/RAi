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
const found = { status: 'found' as const, records: [record] };
const resolver: ReferenceResolver = {
  async lookupById(input) {
    return input.doi === record.doi ? found : { status: 'not-found' };
  },
  async lookupByEntry(input) {
    return input.title === record.title ? found : { status: 'not-found' };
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
