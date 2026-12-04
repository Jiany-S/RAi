import { expect, it } from 'vitest';
import { ReviewSessions } from '../../src/review-ui/service.js';

it('keeps the preparation cap and batch-byte cap together', () => {
  const draft = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n\n' +
        Array.from(
          { length: 5 },
          (_, index) =>
            'Paragraph ' +
            index +
            '. ' +
            'Prior literature describes a reproducible effect. '.repeat(12),
        ).join('\n\n') +
        '\n\n\\end{document}',
    },
  };
  const ordinary = new ReviewSessions({
    maxParagraphs: 3,
    maxBatchParagraphs: 2,
  });
  let bounded: ReviewSessions | undefined;
  try {
    const opened = ordinary.open(draft);
    const batch = ordinary.nextBatch({
      sessionId: opened.sessionId,
      revision: opened.revision,
    })!;
    expect(batch.paragraphs).toHaveLength(2);
    const byteLimit = Buffer.byteLength(JSON.stringify(batch), 'utf8') - 100;
    bounded = new ReviewSessions({
      maxParagraphs: 3,
      maxBatchParagraphs: 2,
      maxBatchBytes: byteLimit,
    });
    const report = bounded.open(draft);
    expect(report.coverage.total).toBe(5);
    expect(report.paragraphTraversal).toMatchObject({
      maxPreparedParagraphs: 3,
      prepared: 3,
      unreachable: 2,
    });
    const limited = bounded.nextBatch({
      sessionId: report.sessionId,
      revision: report.revision,
    })!;
    expect(limited.paragraphs).toHaveLength(1);
    expect(
      Buffer.byteLength(JSON.stringify(limited), 'utf8'),
    ).toBeLessThanOrEqual(byteLimit);
  } finally {
    ordinary.close();
    bounded?.close();
  }
});
