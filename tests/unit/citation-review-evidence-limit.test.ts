import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SourceEvidence } from '../../src/references/audit/evidence.js';
import {
  MAX_CLAIM_DISCOVERY_LEADS,
  MAX_CLAIM_EVIDENCE,
  MAX_SESSION_EVIDENCE,
  ReviewSessions,
} from '../../src/review-ui/service.js';
import type { EvidencePort } from '../../src/review-ui/service.js';

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const signal = () => new AbortController().signal;

function observation(
  gap: { id: string; revision: string },
  key: string,
  identity: SourceEvidence['identity'],
): SourceEvidence {
  return {
    id: hash(gap.id + ':' + key),
    revision: gap.revision,
    claimId: gap.id,
    identity,
    relevance: 'candidate',
    original: { reference: { title: 'Synthetic ' + key } },
    scope: 'none',
    support: 'not-assessed',
    chain: [],
    limitations:
      identity === 'unverified' ? ['discovery-observation'] : ['fixture'],
  } as SourceEvidence;
}

/** Offline port: `{ leads: n }` returns n discovery leads, `{ verified: n }` n verified records. */
const port: EvidencePort = {
  async prepare(_draft, gap, input) {
    const { leads = 0, verified = 0 } = input as {
      leads?: number;
      verified?: number;
    };
    return {
      status: 'partial',
      candidates: [
        ...Array.from({ length: leads }, (_, n) =>
          observation(gap, 'lead-' + n, 'unverified'),
        ),
        ...Array.from({ length: verified }, (_, n) =>
          observation(gap, 'verified-' + n, 'verified'),
        ),
      ],
      limitations: ['discovery-only'],
    };
  },
  async prepareSelected(_draft, gap, candidate) {
    return {
      status: 'complete',
      candidates: [observation(gap, 'selected-' + candidate.id, 'verified')],
      limitations: [],
    };
  },
  assess() {
    return { status: 'review-needed', reason: 'not used in this test' };
  },
};

function reviewWithClaims(count: number) {
  const sessions = new ReviewSessions({ evidence: port });
  const claims = Array.from(
    { length: count },
    (_, n) => `Synthetic claim number ${n + 1} needs a source.`,
  );
  const opened = sessions.open({
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        claims.join('\n\n') +
        '\n\\end{document}\n',
    },
  });
  const ref = { sessionId: opened.sessionId, revision: opened.revision };
  for (
    let batch = sessions.nextBatch(ref);
    batch;
    batch = sessions.nextBatch(ref)
  )
    sessions.recordAssessment({
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'offline-limit-test', model: 'no-model-called' },
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: claims
            .filter((claim) => paragraph.text.includes(claim))
            .map((claim) => ({
              claim,
              kind: 'uncited-claim',
              reason: 'Synthetic limit regression.',
              ambiguous: false,
            })),
        })),
      },
    });
  const gaps = sessions.report(ref).findings.map(({ gap }) => gap);
  expect(gaps).toHaveLength(count);
  return { sessions, ref, gaps };
}

describe('citation review evidence limits', () => {
  it('keeps discovery on many claims from using up the session', async () => {
    const { sessions, ref, gaps } = reviewWithClaims(30);
    for (const gap of gaps) {
      const result = await sessions.inspectEvidence(
        { ...ref, claimId: gap.id, input: { leads: 12 } },
        signal(),
      );
      expect(result.candidates).toHaveLength(MAX_CLAIM_DISCOVERY_LEADS);
      expect(result.limitations).toContain('discovery-lead-limit');
    }
    // Well past the former session-wide cap of 50 records.
    expect(sessions.report(ref).evidence).toHaveLength(
      30 * MAX_CLAIM_DISCOVERY_LEADS,
    );
    sessions.close();
  });

  it('reserves room to verify leads after a claim is full of them', async () => {
    const { sessions, ref, gaps } = reviewWithClaims(1);
    const claimId = gaps[0]!.id;
    const { candidates } = await sessions.inspectEvidence(
      { ...ref, claimId, input: { leads: 20 } },
      signal(),
    );
    const room = MAX_CLAIM_EVIDENCE - MAX_CLAIM_DISCOVERY_LEADS;
    for (const lead of candidates.slice(0, room)) {
      const verified = await sessions.inspectEvidence(
        { ...ref, claimId, input: { candidateId: lead.id } },
        signal(),
      );
      expect(verified.candidates[0]?.identity).toBe('verified');
    }
    await expect(
      sessions.inspectEvidence(
        { ...ref, claimId, input: { candidateId: candidates[room]!.id } },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT' });
    expect(sessions.report(ref).evidence).toHaveLength(MAX_CLAIM_EVIDENCE);
    sessions.close();
  });

  it('returns already stored leads again without counting them twice', async () => {
    const { sessions, ref, gaps } = reviewWithClaims(1);
    const claimId = gaps[0]!.id;
    const first = await sessions.inspectEvidence(
      { ...ref, claimId, input: { leads: 4 } },
      signal(),
    );
    const again = await sessions.inspectEvidence(
      { ...ref, claimId, input: { leads: 4 } },
      signal(),
    );
    expect(again.candidates.map(({ id }) => id)).toEqual(
      first.candidates.map(({ id }) => id),
    );
    expect(again.limitations).not.toContain('discovery-lead-limit');
    expect(sessions.report(ref).evidence).toHaveLength(4);
    sessions.close();
  });

  it('stores verified evidence whole or not at all when a claim has no room', async () => {
    const { sessions, ref, gaps } = reviewWithClaims(1);
    await expect(
      sessions.inspectEvidence(
        {
          ...ref,
          claimId: gaps[0]!.id,
          input: { verified: MAX_CLAIM_EVIDENCE + 1 },
        },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT' });
    expect(sessions.report(ref).evidence).toHaveLength(0);
    sessions.close();
  });

  it('still bounds the whole session', async () => {
    const perClaim = MAX_CLAIM_DISCOVERY_LEADS;
    const full = MAX_SESSION_EVIDENCE / perClaim;
    const { sessions, ref, gaps } = reviewWithClaims(full + 1);
    for (const gap of gaps.slice(0, full))
      await sessions.inspectEvidence(
        { ...ref, claimId: gap.id, input: { leads: perClaim } },
        signal(),
      );
    expect(sessions.report(ref).evidence).toHaveLength(MAX_SESSION_EVIDENCE);
    await expect(
      sessions.inspectEvidence(
        { ...ref, claimId: gaps[full]!.id, input: { leads: 1 } },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT' });
    sessions.close();
  });
});
