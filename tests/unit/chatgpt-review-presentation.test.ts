import { expect, it } from 'vitest';
import {
  explanationSummary,
  findingLabel,
  publicSourceUrl,
  sourceNotes,
} from '../../src/chatgpt-review/presentation.js';

it('uses researcher language for every current issue kind without exposing unknown protocol slugs', () => {
  for (const kind of [
    'uncited-claim',
    'partial-claim',
    'missing-credit',
    'original-attribution',
    'possible-omission',
    'citation-support',
  ]) {
    expect(findingLabel(kind)).not.toContain('-');
    expect(findingLabel(kind)).not.toBe('Citation concern');
  }
  expect(findingLabel('Claim scope')).toBe('Claim scope');
  expect(findingLabel('unknown_issue_enum')).toBe('Citation concern');
  const reason =
    'The source describes one setting, so broader support is uncertain. ' +
    'Additional recorded context. '.repeat(30);
  const summary = explanationSummary(reason);
  expect(reason.startsWith(summary.summary)).toBe(true);
  expect(summary.expanded).toBe(true);
  expect(summary.summary.length).toBeLessThan(360);
});

it.each([
  'https://api.crossref.org/works/10.1234%2Fexample',
  'https://doi.org/10.1234/example',
  'https://arxiv.org/abs/1706.04599v2',
  'https://proceedings.mlr.press/v70/guo17a/guo17a.pdf#page=6',
])('preserves an exact public source target: %s', (url) => {
  expect(publicSourceUrl(url)).toBe(url);
});

it.each([
  'javascript:alert(1)',
  'http://arxiv.org/abs/1706.04599',
  'https://researcher:secret@arxiv.org/abs/1706.04599',
  'https://arxiv.org:8443/abs/1706.04599',
  'https://arxiv.org/abs/1706.04599?token=private',
  'https://arxiv.org/abs/1706.04599#private-token',
  'https://arxiv.org.attacker.example/abs/1706.04599',
  'https://127.0.0.1/source.pdf',
  'https://[::1]/source.pdf',
  'https://internal.local/source.pdf',
  'https://chatgpt.com/backend-api/files/private',
  'https://files.oaiusercontent.com/private?sig=secret',
  'https://rai.example/chatgpt/download/private-ticket',
])(
  'does not turn private, unrecognized or active content into source navigation: %s',
  (url) => {
    expect(publicSourceUrl(url)).toBeUndefined();
  },
);

it('separates model judgments and technical replay details without dropping meaningful source limits', () => {
  const checksum = 'a'.repeat(64);
  const raw = [
    'snapshot-replay-not-fresh-identity-validation',
    'snapshot-cache-read-through-not-persistent',
    'PMLR_PDF_PAGE_LIMIT',
    'The abstract alone cannot establish this claim.',
    'Uploaded file original.pdf; uploaded 2026-12-04; SHA-256 ' +
      checksum +
      '; arXiv version 1706.04599v2.',
    'ChatGPT proposed insufficient: The experiment used a single setting.',
    'Exact selected evidence quote: One setting.',
    'Publication https://proceedings.mlr.press/v70/guo17a.html; PDF SHA-256 ' +
      checksum +
      '; physical page 6 of 10.',
  ];
  const original = [...raw];
  const notes = sourceNotes(raw, 6);
  expect(notes.assessments).toEqual([
    {
      verdict: 'Insufficient evidence',
      reason: 'The experiment used a single setting.',
    },
  ]);
  expect(notes.qualifications.join(' ')).toContain('not been checked again');
  expect(notes.qualifications.join(' ')).toContain(
    'later pages were not inspected',
  );
  expect(notes.qualifications).toContain(raw[3]);
  expect(notes.qualifications.join(' ')).toContain('1706.04599v2');
  expect(notes.qualifications.join(' ')).not.toContain(checksum);
  expect(notes.technical.join(' ')).toContain(checksum);
  expect(notes.technical).not.toContain(raw[6]);
  expect(notes.qualifications.join(' ')).not.toContain('Publication https://');
  expect(notes.technical).toContain(raw[7]);
  expect(raw).toEqual(original);
});
