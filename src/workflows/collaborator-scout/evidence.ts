/**
 * LOCAL run evidence store for issue #24 (SC5). Reconcile `Evidence` with the #23 provider shape.
 *
 * Every assertion Scout makes must resolve to an evidence ID in this store. IDs are run-local and
 * deterministic. The store keeps contradictions and missing dates visible: a conflict is flagged,
 * never silently resolved, and an unknown date never proves recency.
 */
import { createHash } from 'node:crypto';
import { ApplicationError } from '../../domain/errors.js';
import type { SourceReference } from '../../domain/project-profile/contracts.js';
import { isIsoDate } from './dates.js';
import {
  evidenceSchema,
  type Evidence,
  type EvidenceKind,
} from './contracts.js';

export const MAX_EVIDENCE_ITEMS = 200;
const MAX_CLAIM_CHARS = 1000;

export interface EvidenceInput {
  readonly kind: EvidenceKind;
  readonly claim: string;
  readonly authorIds: readonly string[];
  readonly workIds?: readonly string[];
  readonly source: SourceReference;
  /** When this run fetched or derived the claim (an injected-clock value). */
  readonly observedAt: string;
  /** The date the source itself carries, when it has one. */
  readonly sourceDate?: string | undefined;
  /** Claims about the same subject with different values are flagged as contradictions. */
  readonly subject?: { readonly key: string; readonly value: string };
  /** Inferred fit and identity assessments must say which retrieved evidence they rest on. */
  readonly derivedFrom?: readonly string[];
}

export interface EvidenceFlags {
  readonly contradicted: boolean;
  readonly contradictedBy: readonly string[];
  /** `null` when the item has no source date: recency is unknown. */
  readonly stale: boolean | null;
}

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export function createEvidenceStore(options: { prefix?: string } = {}) {
  const prefix = options.prefix ?? 'EV';
  const items = new Map<string, Evidence>();
  const byKey = new Map<string, string>();
  const subjects = new Map<string, { id: string; value: string }[]>();
  const derived = new Map<string, readonly string[]>();
  const subjectOf = new Map<string, string>();

  const store = {
    /** Preserve source IDs and payloads supplied by the validated researcher boundary. */
    ingest(raw: unknown): Evidence {
      const parsed = evidenceSchema.safeParse(raw);
      if (!parsed.success) throw new ApplicationError('OUTPUT_INVALID');
      const item = parsed.data;
      const existing = items.get(item.id);
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(item))
          throw new ApplicationError('OUTPUT_INVALID');
        return existing;
      }
      if (items.size >= MAX_EVIDENCE_ITEMS)
        throw new ApplicationError('OUTPUT_INVALID');
      items.set(item.id, item);
      return item;
    },
    add(input: EvidenceInput): Evidence {
      if (input.claim.length === 0 || input.claim.length > MAX_CLAIM_CHARS)
        throw new ApplicationError('OUTPUT_INVALID');
      if (input.sourceDate !== undefined && !isIsoDate(input.sourceDate))
        throw new ApplicationError('OUTPUT_INVALID');
      if (input.kind !== 'retrieved_claim') {
        // Derived evidence is never a source on its own.
        const base = input.derivedFrom ?? [];
        if (
          (input.kind === 'inferred_fit' && base.length === 0) ||
          base.some((id) => items.get(id)?.kind !== 'retrieved_claim')
        )
          throw new ApplicationError('OUTPUT_INVALID');
      } else if (input.derivedFrom?.length)
        throw new ApplicationError('OUTPUT_INVALID');
      const hash = sha256(input.claim);
      const key = [
        input.kind,
        [...input.authorIds].sort().join(','),
        [...(input.workIds ?? [])].sort().join(','),
        input.source.reference,
        hash,
      ].join('|');
      const existing = byKey.get(key);
      if (existing) return items.get(existing)!;
      if (items.size >= MAX_EVIDENCE_ITEMS)
        throw new ApplicationError('INTERNAL_ERROR');
      const id = `${prefix}-${items.size + 1}`;
      const item = evidenceSchema.parse({
        id,
        kind: input.kind,
        claim: {
          trust: 'untrusted',
          text: input.claim,
          source: 'scout:evidence',
        },
        authorIds: [...input.authorIds],
        workIds: [...(input.workIds ?? [])],
        source: input.source,
        observedAt: input.observedAt,
        ...(input.sourceDate ? { sourceDate: input.sourceDate } : {}),
        contentHash: hash,
      });
      items.set(id, item);
      byKey.set(key, id);
      if (input.derivedFrom?.length) derived.set(id, [...input.derivedFrom]);
      if (input.subject) {
        const list = subjects.get(input.subject.key) ?? [];
        list.push({ id, value: input.subject.value });
        subjects.set(input.subject.key, list);
        subjectOf.set(id, input.subject.key);
      }
      return item;
    },
    get: (id: string): Evidence | undefined => items.get(id),
    has: (id: string): boolean => items.has(id),
    /** IDs the loop may hand to action checks. */
    idSet: (): ReadonlySet<string> => new Set(items.keys()),
    list: (): readonly Evidence[] => [...items.values()],
    size: (): number => items.size,
    resolve(ids: readonly string[]): {
      resolved: Evidence[];
      missing: string[];
    } {
      const resolved: Evidence[] = [];
      const missing: string[] = [];
      for (const id of ids) {
        const item = items.get(id);
        if (item) resolved.push(item);
        else missing.push(id);
      }
      return { resolved, missing };
    },
    /** Throws OUTPUT_INVALID if any ID does not resolve to evidence in this run. */
    assertResolvable(ids: readonly string[]): void {
      if (store.resolve(ids).missing.length > 0)
        throw new ApplicationError('OUTPUT_INVALID');
    },
    derivedFrom: (id: string): readonly string[] => derived.get(id) ?? [],
    /** Whether the item concerns the author. */
    concerns: (id: string, authorId: string): boolean =>
      items.get(id)?.authorIds.includes(authorId) ?? false,
    /** Groups of evidence about one subject whose values differ. */
    contradictions(): {
      subject: string;
      evidenceIds: string[];
      values: string[];
    }[] {
      const out: {
        subject: string;
        evidenceIds: string[];
        values: string[];
      }[] = [];
      for (const [subject, list] of [...subjects.entries()].sort(([a], [b]) =>
        a < b ? -1 : 1,
      )) {
        const values = [...new Set(list.map((entry) => entry.value))];
        if (values.length > 1)
          out.push({
            subject,
            evidenceIds: list.map((e) => e.id),
            values: values.sort(),
          });
      }
      return out;
    },
    flags(id: string, windowStart?: string): EvidenceFlags {
      const item = items.get(id);
      if (!item) throw new ApplicationError('OUTPUT_INVALID');
      const subject = subjectOf.get(id);
      const group = subject ? (subjects.get(subject) ?? []) : [];
      const mine = group.find((entry) => entry.id === id);
      const conflicting = mine
        ? group
            .filter((entry) => entry.value !== mine.value)
            .map((entry) => entry.id)
        : [];
      return {
        contradicted: conflicting.length > 0,
        contradictedBy: conflicting,
        stale:
          item.sourceDate === undefined || windowStart === undefined
            ? null
            : item.sourceDate < windowStart,
      };
    },
    /** Items with a source date before the window start. Undated items are not listed: unknown is not stale. */
    staleIds: (windowStart: string): string[] =>
      [...items.values()]
        .filter(
          (item) =>
            item.sourceDate !== undefined && item.sourceDate < windowStart,
        )
        .map((item) => item.id),
    /** Items with no source date, whose recency is unknown. */
    undatedIds: (): string[] =>
      [...items.values()]
        .filter((item) => item.sourceDate === undefined)
        .map((item) => item.id),
  };
  return store;
}
export type EvidenceStore = ReturnType<typeof createEvidenceStore>;
