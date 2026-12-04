import { expect, it } from 'vitest';
import { reviewPanelSchema } from '../../src/chatgpt-review/contracts.js';
import {
  nativeDownloadLabel,
  reviewIntakeSummary,
  reviewOutputCopy,
} from '../../src/citation-projects/review-output-copy.js';

it('explains manuscript PDF output, PDF text limits, and the native save location before selection', () => {
  const pdf = reviewOutputCopy.manuscriptPdf;
  expect(pdf.label).toBe('Manuscript PDF');
  expect(pdf.preserved).toBe('Your original PDF stays unchanged.');
  expect(pdf.deliverables).toBe(
    'rai-review.html contains page-anchored recommendations and all decisions.',
  );
  expect(pdf.saved).toBe(
    "Reopen your saved review and decisions in ChatGPT's RAi app.",
  );
  expect(pdf.limits).toContain(
    'Scanned pages yield no text. There is no OCR or edited PDF.',
  );
  for (const copy of [Object.values(pdf).join(' '), reviewIntakeSummary]) {
    expect(copy).not.toMatch(/sync|also (appear|show)|updated PDF/i);
  }
  expect(reviewIntakeSummary).toBe(
    "A manuscript PDF gives you an HTML report with page-anchored recommendations. Your original PDF stays unchanged. A LaTeX/BibTeX source ZIP gives you an HTML review report, plus a project ZIP with accepted edits and a ZIP of only the changed TeX/Bib files. Your review and decisions are saved in ChatGPT's RAi app.",
  );
});

it.each([
  [
    'sourceZip',
    'Complete LaTeX/BibTeX source ZIP',
    'original ZIP',
    'owned source snapshot',
  ],
  [
    'selectedSources',
    'Selected TeX/Bib/asset files',
    'original files',
    'prepared set of supplied files',
  ],
] as const)(
  'explains preservation, saved work, and the three deliverables for %s',
  (key, label, originals, saved) => {
    const copy = reviewOutputCopy[key];
    expect(copy.label).toBe(label);
    expect(copy.preserved).toContain(originals);
    expect(copy.saved).toContain(saved);
    expect(copy.saved).toContain("ChatGPT's RAi app");
    expect(copy.deliverables).toContain(
      'rai-review.html records the findings and decisions',
    );
    expect(copy.deliverables).toContain(
      'rai-corrected-project.zip keeps the project files and assets with only accepted edits applied',
    );
    expect(copy.deliverables).toContain(
      'rai-accepted-sources.zip contains only changed TeX/Bib files',
    );
    expect(copy.limits).toContain(
      'Source ZIP downloads require accepted edits.',
    );
    if (key === 'selectedSources')
      expect(copy.limits).toContain('only the files you supplied');
  },
);

it('describes supporting PDF evidence, preservation, and where portal users can find it', () => {
  const paper = reviewOutputCopy.supportingPdf;
  expect(paper.label).toBe('Supporting-paper PDF');
  expect(paper.preserved).toContain(
    'Your manuscript and the supporting PDF stay unchanged.',
  );
  expect(paper.preserved).toContain('evidence for the current manuscript');
  expect(paper.deliverables).toContain(
    'inspected page text and any access and identity limits',
  );
  expect(paper.saved).toBe(
    'The portal’s Supporting papers section lists each paper and shows any available page text.',
  );
  expect(paper.limits).toContain(
    'Changing a supporting paper invalidates older decisions.',
  );
});

it.each([
  ['pdf', 'Download page-anchored review report (HTML)'],
  ['latex', 'Download review report (HTML)'],
] as const)(
  'matches the %s HTML and ZIP download labels to the native export contract',
  (format, reportLabel) => {
    const kinds = reviewPanelSchema.shape.exports.element.shape.kind.options;
    expect(
      Object.fromEntries(
        kinds.map((kind) => [kind, nativeDownloadLabel(kind, format)]),
      ),
    ).toEqual({
      'review-report': reportLabel,
      'corrected-project-zip': 'Download project with accepted edits (ZIP)',
      'accepted-source-zip': 'Download changed TeX/Bib files (ZIP)',
    });
  },
);
