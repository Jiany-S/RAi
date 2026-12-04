import type {
  ReviewExportKind,
  ReviewPanel,
} from '../chatgpt-review/contracts.js';

const nativeReviewLocation =
  "Reopen your saved review and decisions in ChatGPT's RAi app.";
const sourceDeliverables =
  'rai-review.html records the findings and decisions. rai-corrected-project.zip keeps the project files and assets with only accepted edits applied. rai-accepted-sources.zip contains only changed TeX/Bib files.';
const sourceLimits =
  'RAi reviews available source text. It does not inspect compiled layout.';

export const reviewOutputCopy = {
  manuscriptPdf: {
    label: 'Manuscript PDF',
    preserved: 'Your original PDF stays unchanged.',
    deliverables:
      'rai-review.html contains page-anchored recommendations and all decisions.',
    saved: nativeReviewLocation,
    limits:
      'RAi reads available PDF text only. Scanned pages yield no text. There is no OCR or edited PDF.',
  },
  sourceZip: {
    label: 'Complete LaTeX/BibTeX source ZIP',
    preserved: 'Your original ZIP and its files and assets are preserved.',
    deliverables: sourceDeliverables,
    saved:
      'RAi stores an owned source snapshot and a native review. ' +
      nativeReviewLocation,
    limits: sourceLimits + ' Source ZIP downloads require accepted edits.',
  },
  selectedSources: {
    label: 'Selected TeX/Bib/asset files',
    preserved: 'Your original files are preserved.',
    deliverables: sourceDeliverables,
    saved:
      'RAi stores the prepared set of supplied files and a native review. ' +
      nativeReviewLocation,
    limits:
      'These outputs cover only the files you supplied. ' +
      sourceLimits +
      ' Source ZIP downloads require accepted edits.',
  },
  supportingPdf: {
    label: 'Supporting-paper PDF',
    preserved:
      'Your manuscript and the supporting PDF stay unchanged. The paper is attached as evidence for the current manuscript.',
    deliverables:
      'The evidence includes inspected page text and any access and identity limits.',
    saved:
      'The portal’s Supporting papers section lists each paper and shows any available page text.',
    limits:
      'Changing a supporting paper invalidates older decisions. Only available PDF text can be inspected, and paper identity is supplied by you.',
  },
} as const;

export type ReviewOutputDescription =
  (typeof reviewOutputCopy)[keyof typeof reviewOutputCopy];

export const reviewIntakeSummary =
  "A manuscript PDF gives you an HTML report with page-anchored recommendations. Your original PDF stays unchanged. A LaTeX/BibTeX source ZIP gives you an HTML review report, plus a project ZIP with accepted edits and a ZIP of only the changed TeX/Bib files. Your review and decisions are saved in ChatGPT's RAi app.";

const nativeSourceDownloadLabels = {
  'corrected-project-zip': 'Download project with accepted edits (ZIP)',
  'accepted-source-zip': 'Download changed TeX/Bib files (ZIP)',
} as const satisfies Record<Exclude<ReviewExportKind, 'review-report'>, string>;

export function nativeDownloadLabel(
  kind: ReviewExportKind,
  format: ReviewPanel['manuscript']['format'],
): string {
  if (kind === 'review-report')
    return format === 'pdf'
      ? 'Download page-anchored review report (HTML)'
      : 'Download review report (HTML)';
  return nativeSourceDownloadLabels[kind];
}

export const legacyReviewPath =
  "This portal's review page is the legacy LaTeX/BibTeX source-review path.";

export const portalNativePdfSummary =
  "Native PDF reviews and decisions are saved in ChatGPT's RAi app and are not shown here yet. " +
  reviewOutputCopy.manuscriptPdf.deliverables;
