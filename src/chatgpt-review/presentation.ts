import type { ReviewFinding, ReviewPanel } from './contracts.js';
import { hasCorrection } from './correction.js';

export type FindingGroup = 'corrections' | 'review';

/** Actionability comes from the validated proposal, never the assistant's prose. */
export function findingGroup(
  finding: ReviewFinding,
  format: ReviewPanel['manuscript']['format'],
): FindingGroup {
  return finding.proposal?.canAccept && hasCorrection(finding.proposal, format)
    ? 'corrections'
    : 'review';
}

/** Presentation only. These labels never alter a finding or its acceptance rules. */
const findingLabels: Readonly<Record<string, string>> = {
  'uncited-claim': 'A citation may be needed',
  'partial-claim': 'The citation may cover only part of this claim',
  'missing-credit': 'Earlier work may need credit',
  'original-attribution': 'Check the original attribution',
  'possible-omission': 'A relevant source may be missing',
  'citation-support': 'Check whether the source supports this claim',
};

export function findingLabel(kind: string): string {
  return (
    findingLabels[kind] ??
    (/^[\p{L}\p{N}][\p{L}\p{N} ,’'()?.]{0,100}$/u.test(kind)
      ? kind
      : 'Citation concern')
  );
}

/** Keep summaries grounded in the recorded explanation, without generating a new claim. */
export function explanationSummary(reason: string): {
  summary: string;
  expanded: boolean;
} {
  if (reason.length <= 160) return { summary: reason, expanded: false };
  const firstSentence = /^(.{40,200}?[.!?])(?:\s|$)/u.exec(reason)?.[1];
  if (firstSentence)
    return { summary: firstSentence, expanded: firstSentence !== reason };
  const boundary = reason.lastIndexOf(' ', 200);
  return {
    summary: reason.slice(0, boundary > 120 ? boundary : 200) + '…',
    expanded: true,
  };
}

/** Exact saved coverage describes available text, never literature or evidence completeness. */
export function preparedCoverage(progress: ReviewPanel['progress']): {
  prepared: number | null;
  remaining: number | null;
  unavailable: number | null;
  checked: boolean;
} {
  const candidate = progress.prepared;
  const prepared =
    candidate !== undefined &&
    Number.isSafeInteger(candidate) &&
    candidate >= progress.assessed &&
    candidate <= progress.total
      ? candidate
      : null;
  return {
    prepared,
    remaining: prepared === null ? null : prepared - progress.assessed,
    unavailable: prepared === null ? null : progress.total - prepared,
    checked:
      prepared !== null && prepared > 0 && prepared === progress.assessed,
  };
}

/** One bounded changed range; concatenating each side still reproduces its exact text. */
export function textChange(
  before: string,
  after: string,
):
  | { prefix: string; removed: string; added: string; suffix: string }
  | undefined {
  if (before === after) return undefined;
  const tokens = (text: string) =>
    text.match(/\s+|[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu) ?? [];
  const left = tokens(before),
    right = tokens(after);
  let start = 0;
  while (
    start < left.length &&
    start < right.length &&
    left[start] === right[start]
  )
    start++;
  let endLeft = left.length,
    endRight = right.length;
  while (
    endLeft > start &&
    endRight > start &&
    left[endLeft - 1] === right[endRight - 1]
  ) {
    endLeft--;
    endRight--;
  }
  return {
    prefix: left.slice(0, start).join(''),
    removed: left.slice(start, endLeft).join(''),
    added: right.slice(start, endRight).join(''),
    suffix: left.slice(endLeft).join(''),
  };
}

/** Only the current public evidence providers are linkable. No URL is extracted from prose. */
export function publicSourceUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      (url.hash && !/^#page=[1-9]\d{0,3}$/u.test(url.hash))
    )
      return undefined;
    const allowed =
      (url.hostname === 'api.crossref.org' &&
        url.pathname.startsWith('/works/')) ||
      (url.hostname === 'doi.org' && url.pathname.startsWith('/10.')) ||
      (url.hostname === 'arxiv.org' &&
        /^\/(?:abs|pdf)\//u.test(url.pathname)) ||
      (url.hostname === 'proceedings.mlr.press' &&
        /^\/v[1-9]\d{0,5}\/[a-z][a-z0-9/-]*\.(?:html|pdf)$/u.test(
          url.pathname,
        ));
    return allowed ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const readableLimits: Readonly<Record<string, string>> = {
  'snapshot-replay-not-fresh-identity-validation':
    'Source identity comes from the saved upload and has not been checked again.',
  'metadata-trusted-host-supplied-not-independently-attested':
    'Supplied source metadata has not been independently verified.',
  'not-found-is-snapshot-local-not-fabrication':
    'A missing source in this upload does not establish fabrication.',
  PMLR_PDF_TEXT_LIMIT: 'Only part of the source text could be extracted.',
  PMLR_PDF_PAGE_LIMIT:
    'The extraction reached its page limit; later pages were not inspected.',
  PMLR_PDF_EMPTY_PAGES: 'Some source pages contained no extractable text.',
};
export interface SourceNotes {
  qualifications: string[];
  assessments: { verdict: string; reason: string }[];
  technical: string[];
}

/** Known protocol fields are disclosed; unfamiliar qualifications remain visible. */
export function sourceNotes(
  items: string[],
  promotedQuoteIndex = -1,
): SourceNotes {
  const notes: SourceNotes = {
    qualifications: [],
    assessments: [],
    technical: [],
  };
  for (const [index, item] of items.entries()) {
    if (index === promotedQuoteIndex) continue;
    const assessment =
      /^ChatGPT proposed (supported|contradicted|insufficient): ([\s\S]*)$/u.exec(
        item,
      );
    if (assessment) {
      notes.assessments.push({
        verdict: {
          supported: 'Supported',
          contradicted: 'Contradicted',
          insufficient: 'Insufficient evidence',
        }[assessment[1]!]!,
        reason: assessment[2]!,
      });
      continue;
    }
    if (item.startsWith('Exact selected evidence quote: ')) {
      notes.technical.push(item);
      continue;
    }
    const readable = readableLimits[item];
    if (readable) {
      notes.qualifications.push(readable);
      notes.technical.push(item);
    } else if (
      item === 'snapshot-cache-read-through-not-persistent' ||
      item.startsWith('Extracted physical pages: ') ||
      /^Publication https:\/\/\S+; PDF SHA-256 [a-f\d]{64}; physical page \d+ of \d+\.$/u.test(
        item,
      )
    ) {
      notes.technical.push(item);
    } else {
      const withoutHash = item.replace(
        /;\s*(?:PDF )?SHA-256 [a-f\d]{64}/gu,
        '',
      );
      if (withoutHash !== item) notes.technical.push(item);
      notes.qualifications.push(withoutHash);
    }
  }
  notes.qualifications = [...new Set(notes.qualifications)];
  return notes;
}
