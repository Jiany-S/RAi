import { createHash } from 'node:crypto';
import { z } from 'zod';
import { externalText } from '../../security/input.js';
import type { SourceReference } from '../../domain/project-profile/contracts.js';
import {
  evidenceSchema,
  researcherSchema,
  type Evidence,
  type Researcher,
} from '../researchers.js';

export function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
export function text(value: unknown, max = 256): string | undefined {
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= max
    ? value.trim()
    : undefined;
}
export function canonicalAuthorId(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 256) return undefined;
  const match = /^(?:https?:\/\/openalex\.org\/)?(A[1-9][0-9]*)\/?$/i.exec(
    value.trim(),
  );
  if (!match) return undefined;
  const canonical = `https://openalex.org/${match[1]!.toUpperCase()}`;
  return canonical.length <= 256 ? canonical : undefined;
}
/** ISO 7064 MOD 11-2 validation, not just ORCID-shaped text. */
export function canonicalOrcid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const id = value
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, '')
    .toUpperCase();
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)) return undefined;
  const digits = id.replaceAll('-', '');
  let total = 0;
  for (const digit of digits.slice(0, 15)) total = (total + Number(digit)) * 2;
  const checksum = (12 - (total % 11)) % 11;
  return digits[15] === (checksum === 10 ? 'X' : String(checksum))
    ? id
    : undefined;
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  const record = object(value);
  return record
    ? Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, sorted(record[key])]),
      )
    : value;
}
export function contentHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(sorted(value)).replace(/\r\n?/g, '\n'))
    .digest('hex');
}
export type Observation = {
  mode: 'live' | 'offline';
  recordedAt: string;
  fixtureId?: string;
};
export function sourceFor(
  reference: string,
  observation: Observation,
  locator?: string,
): SourceReference {
  return {
    kind: observation.mode === 'live' ? 'openalex' : 'fixture',
    reference: observation.mode === 'live' ? reference : observation.fixtureId!,
    recordedAt: observation.recordedAt,
    ...(observation.mode === 'live' ? { url: reference } : {}),
    ...(locator ? { locator } : {}),
  };
}
export function evidenceFor(
  raw: unknown,
  claim: string,
  source: SourceReference,
  authorIds: string[],
  workIds: string[] = [],
  kind: Evidence['kind'] = 'retrieved_claim',
  sourceDate?: string,
): Evidence {
  const hash = contentHash(raw);
  return evidenceSchema.parse({
    id: `E-${contentHash({ hash, claim, source, authorIds, workIds, kind })}`,
    kind,
    claim: externalText(claim, source.reference.slice(0, 256)),
    authorIds,
    workIds,
    source,
    observedAt: source.recordedAt,
    contentHash: hash,
    ...(sourceDate ? { sourceDate } : {}),
  });
}
export function normalizeResearcher(
  raw: unknown,
  observation: Observation,
  suppliedSource?: SourceReference,
):
  | { researcher: Researcher; evidence: Evidence[]; incomplete: boolean }
  | undefined {
  const author = object(raw);
  const id = canonicalAuthorId(author?.id);
  const name = text(author?.display_name);
  if (!author || !id || !name) return undefined;
  const source = suppliedSource ?? sourceFor(id, observation);
  const orcid = canonicalOrcid(author.orcid);
  let incomplete = author.orcid != null && !orcid;
  const recordEvidence = evidenceFor(
    author,
    `OpenAlex reports the author name ${name}${orcid ? ` and ORCID ${orcid}` : ''}. This is a source claim.`,
    source,
    [id],
  );
  const evidence: Evidence[] = [recordEvidence];
  const affiliations: Researcher['affiliations'] = [];
  if (
    author.affiliations != null &&
    (!Array.isArray(author.affiliations) || author.affiliations.length > 100)
  )
    incomplete = true;
  else if (Array.isArray(author.affiliations)) {
    for (const rawAffiliation of author.affiliations.slice(0, 10)) {
      const affiliation = object(rawAffiliation);
      const institution = object(affiliation?.institution);
      const institutionName = text(institution?.display_name);
      const years = z
        .array(z.number().int().min(1).max(9999))
        .max(100)
        .safeParse(affiliation?.years);
      if (!institutionName || !years.success) {
        incomplete = true;
        continue;
      }
      const affiliationEvidence = evidenceFor(
        rawAffiliation,
        `OpenAlex reports affiliation with ${institutionName} in years ${years.data.join(', ') || 'unknown'}. This does not establish current employment.`,
        { ...source, locator: `affiliations[${affiliations.length}]` },
        [id],
      );
      evidence.push(affiliationEvidence);
      affiliations.push({
        name: externalText(institutionName, source.reference.slice(0, 256)),
        years: [...new Set(years.data)].sort((a, b) => a - b),
        observedOn: observation.recordedAt.slice(0, 10),
        evidenceId: affiliationEvidence.id,
        ...(text(institution?.id)
          ? { institutionId: text(institution?.id)! }
          : {}),
      });
    }
    if (author.affiliations.length > 10) incomplete = true;
  }
  const researcher = researcherSchema.parse({
    id,
    displayName: externalText(name, source.reference.slice(0, 256)),
    ...(orcid ? { orcid } : {}),
    sources: [source],
    identity: {
      status: 'unverified',
      reasons: [
        ...(!orcid ? ['no_orcid'] : []),
        ...(!affiliations.length ? ['no_affiliation'] : []),
      ],
      evidenceIds: [recordEvidence.id],
    },
    affiliations,
    expertise: [],
  });
  return { researcher, evidence, incomplete };
}
/** Same names are distinct candidates and remain ambiguous even after a later profile fetch. */
export function markSameNames(
  researchers: Researcher[],
  evidence: Evidence[],
): void {
  for (const researcher of researchers) {
    const name = researcher.displayName.text
      .normalize('NFKC')
      .toLocaleLowerCase('en');
    const matches = researchers.filter(
      (other) =>
        other.displayName.text.normalize('NFKC').toLocaleLowerCase('en') ===
        name,
    );
    if (matches.length < 2) continue;
    const assessment = evidenceFor(
      { candidateIds: matches.map((candidate) => candidate.id) },
      'Multiple distinct OpenAlex author IDs share this display name; human identity resolution is required.',
      researcher.sources[0]!,
      matches.map((candidate) => candidate.id),
      [],
      'identity_assessment',
    );
    evidence.push(assessment);
    researcher.identity = {
      status:
        researcher.identity.status === 'conflicting'
          ? 'conflicting'
          : 'ambiguous',
      candidateIds: matches.map((candidate) => candidate.id),
      reasons: [
        ...researcher.identity.reasons.filter(
          (reason) => reason !== 'same_display_name',
        ),
        'same_display_name',
      ],
      evidenceIds: [...researcher.identity.evidenceIds, assessment.id].slice(
        -10,
      ),
    };
  }
}
