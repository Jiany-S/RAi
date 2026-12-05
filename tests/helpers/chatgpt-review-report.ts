import type { ReviewPanel } from '../../src/chatgpt-review/contracts.js';

export function reportPanelFixture(): ReviewPanel {
  return {
    schemaVersion: 'rai-review-panel@1',
    ref: { handle: 'private-review-handle', version: 7 },
    state: 'ready',
    manuscript: { name: 'A controlled example.pdf', format: 'pdf' },
    progress: { assessed: 99, total: 99, prepared: 99, unit: 'text units' },
    saved: { state: 'saved', at: '2026-12-05T00:00:00.000Z' },
    counts: { pending: 1, accepted: 1, rejected: 1, unresolved: 1 },
    findings: [
      {
        id: 'private-finding-one',
        kind: 'partial-claim',
        reason:
          'The source evaluated one setting, so the broader claim needs qualification.',
        manuscript: {
          text: 'The method works in every setting.',
          locator: {
            kind: 'pdf',
            filename: 'A controlled example.pdf',
            physicalPage: 1,
          },
          receipt: 'private-manuscript-receipt',
        },
        evidence: [
          {
            id: 'private-evidence-id',
            title: 'A controlled source',
            access: 'fulltext-window',
            identityOrigin: 'supplied',
            passage: {
              text: 'Earlier context. The method was evaluated in one setting. Later context.',
              locator: { kind: 'pdf', filename: 'source.pdf', physicalPage: 4 },
              receipt: 'private-source-receipt',
            },
            sourceLink: {
              url: 'https://arxiv.org/pdf/1706.03762v7#page=4',
              label: 'Open source PDF · page 4',
            },
            limitations: [
              'Exact selected evidence quote: The method was evaluated in one setting.',
              'Only one setting was evaluated.',
            ],
          },
        ],
        proposal: {
          id: 'private-proposal-id',
          before: 'The method works in every setting.',
          after: 'The method was evaluated in one setting.',
          canAccept: true,
        },
        decision: 'accepted',
      },
      ...(['pending', 'rejected', 'unresolved'] as const).map(
        (decision, index) => ({
          id: `private-note-${index}`,
          kind: 'citation-support',
          reason: `Recorded question ${index + 1}.`,
          manuscript: {
            text: `Exact manuscript claim ${index + 1}.`,
            locator: {
              kind: 'pdf' as const,
              filename: 'A controlled example.pdf',
              physicalPage: index + 2,
            },
            receipt: `private-note-receipt-${index}`,
          },
          evidence: [],
          proposal: null,
          decision,
        }),
      ),
    ],
    nextCursor: null,
    limitations: [
      'Only the supplied manuscript and available source text were inspected.',
    ],
    exports: [{ kind: 'review-report', label: 'Report', available: true }],
  };
}
