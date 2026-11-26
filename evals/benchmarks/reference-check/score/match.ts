import type {
  Citation,
  Location,
} from '../../../../src/references/latex/index.js';
import type {
  GoldItem,
  GoldManifest,
  ItemKind,
  SystemVerdicts,
  Verdict,
} from '../schema.js';
import { repairIsCorrect } from './repair.js';

// Matching gold items to verdicts. The rules are written out in README.md.

type Label = Verdict['verdict'];

export const errorKinds = [
  'E1',
  'E2-authors',
  'E2-year',
  'E2-title',
  'E2-venue',
  'E2-id',
  'E3',
  'E4',
] as const satisfies readonly ItemKind[];
export const e2Kinds = [
  'E2-authors',
  'E2-year',
  'E2-title',
  'E2-venue',
  'E2-id',
] as const satisfies readonly ItemKind[];
export const controlKinds = [
  'control',
  'hard-control',
] as const satisfies readonly ItemKind[];

export const isError = (kind: ItemKind): boolean =>
  (errorKinds as readonly ItemKind[]).includes(kind);
export const isControl = (kind: ItemKind): boolean =>
  (controlKinds as readonly ItemKind[]).includes(kind);

/** The verdict label that counts as the right kind for an error item. */
export function rightLabel(kind: ItemKind): Label | null {
  if (kind === 'E1') return 'fabricated';
  if (kind === 'E3') return 'misplaced';
  if (kind === 'E4') return 'irrelevant';
  if ((e2Kinds as readonly ItemKind[]).includes(kind)) return 'wrong-metadata';
  return null;
}

const unflagged: readonly Label[] = ['ok', 'unresolved', 'skipped'];
export const isFlaggedLabel = (label: Label): boolean =>
  !unflagged.includes(label);
const uncovered: readonly Label[] = ['unresolved', 'skipped'];

/** What the scorer keeps about one gold item in one run. */
export interface ScoredItem {
  id: string;
  kind: ItemKind;
  controlNote?: string;
  /** The deciding verdict has a flagged label (thresholds aside). */
  flagged: boolean;
  /** The deciding verdict has the right label for this kind. */
  right: boolean;
  /** Probability of the deciding verdict; null flags at every threshold. */
  probability: number | null;
  /** Some verdict for the item has a label other than unresolved/skipped. */
  covered: boolean;
  /** Probability used for calibration; null when there is none. */
  calibration: number | null;
  /** Whether the proposed fix equals the gold repair; null for controls. */
  repair: boolean | null;
}

/** Flagged at threshold t: flagged label and (no probability or p >= t). */
export const flaggedAt = (item: ScoredItem, threshold: number): boolean =>
  item.flagged && (item.probability === null || item.probability >= threshold);
export const rightAt = (item: ScoredItem, threshold: number): boolean =>
  item.right && flaggedAt(item, threshold);

// Highest probability first; null ranks below every number; ties keep file order.
function best(verdicts: readonly Verdict[]): Verdict | null {
  let chosen: Verdict | null = null;
  for (const verdict of verdicts)
    if (
      chosen === null ||
      (verdict.probability ?? -1) > (chosen.probability ?? -1)
    )
      chosen = verdict;
  return chosen;
}

/** Rule 1: the entry-level verdict if there is one, else the most probable. */
export function entryVerdict(verdicts: readonly Verdict[]): Verdict | null {
  return verdicts.find((verdict) => !verdict.location) ?? best(verdicts);
}

const sameLocation = (left: Location | undefined, right: Location) =>
  left?.file === right.file &&
  left.line === right.line &&
  left.column === right.column;

/** Rule 2: verdicts at the E3 citation's key or command position. */
export function locatedVerdict(
  item: GoldItem,
  verdicts: readonly Verdict[],
  citations: readonly Citation[] = [],
): Verdict | null {
  const sameKey = citations.filter((citation) => citation.key === item.citeKey);
  const target = sameKey.find((citation) =>
    sameLocation(citation.keyLocation, item.location),
  );
  // A command position identifies an occurrence only if the key is unique
  // within that command.
  const command =
    target &&
    sameKey.filter((citation) => sameLocation(citation, target)).length === 1
      ? target
      : undefined;
  const at = verdicts.filter(
    (verdict) =>
      sameLocation(verdict.location, item.location) ||
      (command && sameLocation(verdict.location, command)),
  );
  const rank = (verdict: Verdict) =>
    (verdict.verdict === 'misplaced' ? 2 : 0) +
    (sameLocation(verdict.location, item.location) ? 1 : 0);
  const top = Math.max(-1, ...at.map(rank));
  return best(at.filter((verdict) => rank(verdict) === top));
}

export interface MatchedRun {
  items: ScoredItem[];
  /** Verdicts whose cite key is in no gold item. */
  unmatchedVerdicts: number;
}

export function matchRun(
  gold: GoldManifest,
  { references }: Pick<SystemVerdicts, 'references'>,
  citations?: readonly Citation[],
): MatchedRun {
  const byKey = new Map<string, Verdict[]>();
  for (const verdict of references)
    byKey.set(verdict.citeKey, [
      ...(byKey.get(verdict.citeKey) ?? []),
      verdict,
    ]);
  const goldKeys = new Set(gold.items.map((item) => item.citeKey));
  const unmatchedVerdicts = references.filter(
    (verdict) => !goldKeys.has(verdict.citeKey),
  ).length;
  const items = gold.items.map((item): ScoredItem => {
    const verdicts = byKey.get(item.citeKey) ?? [];
    const decision =
      item.kind === 'E3'
        ? locatedVerdict(item, verdicts, citations)
        : entryVerdict(verdicts);
    // An E3 item with no verdict at its location still counts as covered (and
    // gets a calibration probability) from the key's entry-level verdict.
    const fallback = decision ?? entryVerdict(verdicts);
    const label = rightLabel(item.kind);
    return {
      id: item.id,
      kind: item.kind,
      ...(item.kind === 'hard-control' && item.note
        ? { controlNote: item.note }
        : {}),
      flagged: decision !== null && isFlaggedLabel(decision.verdict),
      right: decision !== null && label !== null && decision.verdict === label,
      probability: decision?.probability ?? null,
      covered: fallback !== null && !uncovered.includes(fallback.verdict),
      calibration: fallback?.probability ?? null,
      repair: isControl(item.kind)
        ? null
        : repairIsCorrect(item.goldRepair, decision?.proposedFix ?? null),
    };
  });
  return { items, unmatchedVerdicts };
}
