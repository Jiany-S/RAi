import { describe, expect, it } from 'vitest';
import type {
  ResolvedRecord,
  ReferenceResolver,
} from '../../src/connectors/resolver.js';
import { parse } from '../../src/references/bibtex/index.js';
import { locate } from '../../src/references/latex/index.js';
import { fingerprint } from '../../src/references/audit/scan.js';
import {
  deterministicEvidencePort,
  ReviewSessions,
} from '../../src/review-ui/service.js';

const claims = [
  'Synthetic exposure improved recall.',
  'Synthetic replication reduced failures.',
];
const attribution = {
  host: 'offline-append-regression',
  model: 'no-model-called',
};
const prior =
  '@article{prior, title={Existing source}, doi={10.0000/existing}}';
type Preview = Extract<
  ReturnType<ReviewSessions['previewCitation']>,
  { status: 'proposed' }
>;

async function proposals(
  options: {
    bibliography?: string;
    sameEntry?: boolean;
    collideKeys?: boolean;
    overlapping?: boolean;
  } = {},
) {
  const selectedClaims = options.overlapping
    ? [claims[0]!, 'exposure improved recall.']
    : claims;
  const records: ResolvedRecord[] = [0, 1].map((index) => ({
    doi: '10.0000/append-' + (options.sameEntry ? 0 : index),
    title: 'Synthetic append source ' + (options.sameEntry ? 0 : index),
    authors: ['Fixture Author'],
    year: 2026,
    type: 'journal-article',
    venue: 'Synthetic Fixture Journal',
    arxivId: null,
    source: 'offline-fixture',
    sourceUrl: 'https://example.invalid/append',
    retrievedAt: '2026-11-28T00:00:00Z',
    abstract: selectedClaims.join(' '),
  }));
  const resolver: ReferenceResolver = {
    async lookupById({ doi }) {
      const record = records.find((value) => value.doi === doi);
      return record
        ? { status: 'found', records: [record] }
        : { status: 'not-found' };
    },
    async lookupByEntry() {
      return { status: 'not-found' };
    },
  };
  const evidence = deterministicEvidencePort({
    discover: async (terms) => {
      const record = records[Number(terms)]!;
      return [
        {
          reference: {
            doi: record.doi!,
            title: record.title,
            authors: record.authors,
            year: record.year!,
          },
        },
      ];
    },
    resolution: {
      resolvers: { crossref: resolver },
      cache: {
        async read() {
          return undefined;
        },
        async write() {},
      },
    },
  });
  if (options.collideKeys) {
    // Force the rare generated-key collision through a trusted fixture port.
    // Production assessment/quote validation still runs under the original ID.
    const originals = new Map<string, string>(),
      prepare = evidence.prepare,
      assess = evidence.assess;
    evidence.prepare = async (...args) => {
      const result = await prepare(...args);
      for (const candidate of result.candidates) {
        const original = candidate.id;
        candidate.id = 'a'.repeat(12) + fingerprint(original).slice(12);
        originals.set(candidate.id, original);
      }
      return result;
    };
    evidence.assess = (draft, gap, candidate, answer) => {
      const result = assess(
        draft,
        gap,
        { ...candidate, id: originals.get(candidate.id)! },
        answer,
      );
      if (result.status === 'assessed') result.evidence.id = candidate.id;
      return result;
    };
  }
  const sessions = new ReviewSessions({
    evidence,
    template: {
      id: 'append-fixture',
      bibliography: 'refs.bib',
      citationCommand: 'cite',
      punctuation: 'before',
      required: [],
    },
  });
  try {
    const opened = sessions.open({
      root: 'main.tex',
      sources: {
        'main.tex':
          '\\documentclass{article}\n\\begin{document}\n' +
          (options.overlapping ? claims[0] : claims.join('\n\n')) +
          '\n\n\\bibliography{refs}\n\\end{document}\n',
        'refs.bib': options.bibliography ?? '',
      },
    });
    const ref = { sessionId: opened.sessionId, revision: opened.revision },
      batch = sessions.nextBatch(ref)!;
    sessions.recordAssessment({
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution,
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: selectedClaims
            .filter((claim) => paragraph.text.includes(claim))
            .map((claim) => ({
              claim,
              kind: 'uncited-claim',
              reason: 'Synthetic append regression.',
              ambiguous: false,
            })),
        })),
      },
    });
    const previews: Preview[] = [];
    for (const [index, { gap }] of sessions.report(ref).findings.entries()) {
      const prepared = await sessions.inspectEvidence(
        { ...ref, claimId: gap.id, input: { searchTerms: String(index) } },
        new AbortController().signal,
      );
      const candidate = prepared.candidates.find(
        (value) => value.record?.doi === records[index]!.doi,
      )!;
      const offset = candidate.inspectedText!.indexOf(gap.claim);
      expect(
        sessions.recordEvidenceAssessment({
          ...ref,
          claimId: gap.id,
          evidenceId: candidate.id,
          assessment: {
            attribution,
            answer: {
              label: 'supported',
              explanation: 'Synthetic exact-text fixture.',
              sentenceQuotes: [
                { start: 0, end: gap.claim.length, text: gap.claim },
              ],
              abstractQuotes: [
                {
                  start: offset,
                  end: offset + gap.claim.length,
                  text: gap.claim,
                },
              ],
            },
          },
        }).status,
      ).toBe('assessed');
      const preview = sessions.previewCitation({
        ...ref,
        claimId: gap.id,
        evidenceId: candidate.id,
        templateId: 'append-fixture',
      });
      if (preview.status !== 'proposed') throw new Error(preview.reason);
      previews.push(preview);
    }
    return {
      sessions,
      ref,
      previews,
      accept(index: number) {
        const preview = previews[index]!;
        return sessions.decide({
          ...ref,
          generation: opened.generation,
          claimId: preview.claimId,
          evidenceId: preview.evidenceId,
          previewId: preview.id,
          action: 'accept',
        });
      },
    };
  } catch (error) {
    sessions.close();
    throw error;
  }
}

describe('accepted bibliography append composition', () => {
  it.each(['', prior, prior + '\r\n'])(
    'accepts independent new citations into bibliography %j and re-reviews their applied revision',
    async (bibliography) => {
      const run = await proposals({ bibliography });
      try {
        const approved = structuredClone(run.previews);
        expect(run.previews[0]!.key).not.toBe(run.previews[1]!.key);
        run.accept(0);
        run.accept(1);
        expect(run.sessions.report(run.ref).resolution.accepted).toBe(2);
        expect(run.sessions.report(run.ref).previews).toEqual(approved);
        const exported = run.sessions.export(run.ref),
          sources = exported.proposedSources;
        expect(sources['refs.bib']!.startsWith(bibliography)).toBe(true);
        const bibliographyResult = parse(sources['refs.bib']!);
        expect(bibliographyResult.ok).toBe(true);
        if (!bibliographyResult.ok) throw new Error('INVALID_BIBLIOGRAPHY');
        expect(bibliographyResult.document.warnings).toEqual([]);
        expect(
          bibliographyResult.document.entries.map((entry) => entry.key),
        ).toEqual([
          ...(bibliography ? ['prior'] : []),
          ...approved.map((preview) => preview.key).sort(),
        ]);
        const project = locate(sources, { root: 'main.tex' });
        expect(project.ok).toBe(true);
        if (!project.ok) throw new Error('INVALID_PROJECT');
        expect(
          project.project.citations.map((citation) => citation.key),
        ).toEqual(approved.map((preview) => preview.key));
        const applied = run.sessions.applyAccepted({
          ...run.ref,
          generation: exported.report.generation,
        });
        expect(applied.revision).not.toBe(run.ref.revision);
        expect(applied.previews).toEqual([]);
        expect(applied.decisions).toEqual([]);
        expect(applied.staleDecisions).toHaveLength(2);
        expect(applied.coverage.status).not.toBe('complete');
        const fresh = {
          sessionId: run.ref.sessionId,
          revision: applied.revision,
        };
        expect(run.sessions.draft(fresh).sources).toEqual(sources);
        expect(() =>
          run.sessions.decide({
            ...run.ref,
            generation: exported.report.generation,
            claimId: approved[0]!.claimId,
            evidenceId: approved[0]!.evidenceId,
            previewId: approved[0]!.id,
            action: 'accept',
          }),
        ).toThrow('STALE_REVISION');
        const batch = run.sessions.nextBatch(fresh)!;
        const rescanned = run.sessions.recordAssessment({
          ...fresh,
          assessment: {
            batchId: batch.id,
            revision: applied.revision,
            attribution,
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [],
            })),
          },
        });
        expect(rescanned.coverage.status).toBe('complete');
        expect(rescanned.findings).toEqual([]);
        expect(rescanned.decisions).toEqual([]);
      } finally {
        run.sessions.close();
      }
    },
  );

  it('deduplicates identical same-key entries while retaining both approved citation placements', async () => {
    const run = await proposals({ sameEntry: true, collideKeys: true });
    try {
      expect(run.previews[0]!.key).toBe(run.previews[1]!.key);
      run.accept(0);
      run.accept(1);
      const exported = run.sessions.export(run.ref),
        bib = parse(exported.proposedSources['refs.bib']!);
      expect(bib.ok).toBe(true);
      if (!bib.ok) throw new Error('INVALID_BIBLIOGRAPHY');
      expect(bib.document.entries).toHaveLength(1);
      expect(bib.document.warnings).toEqual([]);
      expect(
        exported.proposedSources['main.tex']!.match(/\\cite\{/g),
      ).toHaveLength(2);
      expect(exported.report.resolution.accepted).toBe(2);
    } finally {
      run.sessions.close();
    }
  });

  it('produces the same sources regardless of which compatible proposal is accepted first', async () => {
    const forward = await proposals(),
      reverse = await proposals();
    try {
      forward.accept(0);
      forward.accept(1);
      reverse.accept(1);
      reverse.accept(0);
      expect(forward.sessions.export(forward.ref).proposedSources).toEqual(
        reverse.sessions.export(reverse.ref).proposedSources,
      );
    } finally {
      forward.sessions.close();
      reverse.sessions.close();
    }
  });

  it('rejects conflicting contents under the same generated key without recording a second acceptance', async () => {
    const run = await proposals({ collideKeys: true });
    try {
      expect(run.previews[0]!.key).toBe(run.previews[1]!.key);
      expect(run.previews[0]!.edits[1]!.after).not.toBe(
        run.previews[1]!.edits[1]!.after,
      );
      run.accept(0);
      expect(() => run.accept(1)).toThrow('EDIT_CONFLICT');
      expect(run.sessions.report(run.ref).resolution.accepted).toBe(1);
      expect(run.sessions.report(run.ref).decisions).toHaveLength(1);
      expect(run.sessions.export(run.ref).proposedSources['refs.bib']).toBe(
        run.previews[0]!.edits[1]!.after,
      );
    } finally {
      run.sessions.close();
    }
  });

  it('still rejects overlapping citation insertions even when their bibliography additions are compatible', async () => {
    const run = await proposals({ overlapping: true });
    try {
      expect(run.previews[0]!.edits[0]!.start).toBe(
        run.previews[1]!.edits[0]!.start,
      );
      run.accept(0);
      expect(() => run.accept(1)).toThrow('EDIT_CONFLICT');
      expect(run.sessions.report(run.ref).decisions).toHaveLength(1);
    } finally {
      run.sessions.close();
    }
  });
});
