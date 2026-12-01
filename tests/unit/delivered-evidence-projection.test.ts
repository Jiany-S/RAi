import { describe, expect, it } from 'vitest';
import { projectDeliveredEvidence } from '../../evals/agents/delivered-evidence-projection.js';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';

function sourceWindow(sourceId = 'selected-paper') {
  return createSourceCorpus([
    {
      work: 'arxiv:2410.01234v1',
      sourceId,
      authorization: 'open-license',
      text: 'Header. "🧪" Method [1]. More text.',
      references: [{ offset: 20, marker: '[1]', target: { title: 'Study' } }],
    },
  ]).read({ sourceId, start: 8, maxBytes: 17 }).window!;
}

function value(result: ReturnType<typeof projectDeliveredEvidence>) {
  if (!result.ok) throw new Error(result.code);
  return result.value;
}

describe('delivered evidence projection', () => {
  it('preserves exact UTF-16 offsets, text, PDF geometry, and provenance without sharing input objects', () => {
    const window = sourceWindow();
    const delivered = {
      ...window,
      receiptId: window.id,
      manifestSha256: 'c'.repeat(64),
      pdfScope: { textPages: 4, extractionComplete: false },
      pageIntersections: [
        { page: 2, start: 0, end: 7 },
        { page: 3, start: 7, end: window.text.length },
      ],
    };
    const before = structuredClone(delivered);
    Object.freeze(delivered.pageIntersections[0]);
    Object.freeze(delivered.pageIntersections);
    Object.freeze(delivered);
    const result = value(projectDeliveredEvidence(Object.freeze([delivered])));
    const projected = result.groups[0]!.windows[0]!;
    expect(projected).toStrictEqual(before);
    expect(delivered).toStrictEqual(before);
    expect(projected).not.toBe(delivered);
    expect(projected.pageIntersections).not.toBe(delivered.pageIntersections);
    expect(projected.end - projected.start).toBe(projected.text.length);
    expect(projected.references[0]?.offset).toBe(12);
  });

  it('deduplicates repeated receipt contents and rejects conflicts, even beyond the output window limit', () => {
    const first = sourceWindow();
    const duplicate = Object.fromEntries(Object.entries(first).reverse());
    expect(value(projectDeliveredEvidence([first, duplicate])).counts).toEqual({
      inputWindows: 2,
      uniqueWindows: 1,
      duplicateWindows: 1,
      includedWindows: 1,
      omittedWindows: 0,
    });
    expect(
      projectDeliveredEvidence(
        [first, { ...first, limitations: ['different'] }],
        { maxWindows: 0 },
      ),
    ).toEqual({ ok: false, code: 'receipt-conflict' });
  });

  it('keeps first-seen groups and distinguishes separate versions, hashes, and unknown work', () => {
    const first = sourceWindow();
    const version = {
      ...first,
      id: 'a'.repeat(64),
      work: 'arxiv:2410.01234v2',
    };
    const sameGroup = { ...first, id: 'b'.repeat(64) };
    const differentHash = {
      ...first,
      id: 'c'.repeat(64),
      sourceTextSha256: 'd'.repeat(64),
    };
    const unknownWork = { ...first, id: 'e'.repeat(64), work: null };
    const differentSource = sourceWindow('another-selection');
    const result = value(
      projectDeliveredEvidence([
        first,
        version,
        sameGroup,
        differentHash,
        unknownWork,
        differentSource,
      ]),
    );
    expect(result.groups.map((group) => group.windows)).toEqual([
      [first, sameGroup],
      [version],
      [differentHash],
      [unknownWork],
      [differentSource],
    ]);
  });

  it('bounds the complete serialized UTF-8 result and omits whole windows', () => {
    const windows = [sourceWindow(), sourceWindow('another-selection')];
    const complete = projectDeliveredEvidence(windows);
    const completeBytes = Buffer.byteLength(JSON.stringify(complete), 'utf8');
    expect(
      projectDeliveredEvidence(windows, { maxBytes: completeBytes }),
    ).toEqual(complete);

    const maxBytes = completeBytes - 1;
    const partial = projectDeliveredEvidence(windows, { maxBytes });
    expect(
      Buffer.byteLength(JSON.stringify(partial), 'utf8'),
    ).toBeLessThanOrEqual(maxBytes);
    expect(value(partial).groups.flatMap((group) => group.windows)).toEqual(
      windows.slice(0, 1),
    );
    expect(value(partial).counts.omittedWindows).toBe(1);
    expect(value(partial).limitations).toContain('projection-limit');
    expect(value(projectDeliveredEvidence(windows, { maxWindows: 1 }))).toEqual(
      value(partial),
    );
    expect(projectDeliveredEvidence(windows, { maxBytes: 1 })).toEqual({
      ok: false,
      code: 'output-limit',
    });
  });

  it('rejects malformed lengths, identifiers, hashes, text, and reference offsets', () => {
    const first = sourceWindow();
    const malformed = [
      { ...first, id: 'unknown' },
      { ...first, sourceId: 'invalid source' },
      { ...first, sourceTextSha256: 'bad' },
      { ...first, start: -1, end: first.text.length - 1 },
      { ...first, end: first.end + 1 },
      { ...first, text: '\uD800' + first.text.slice(1) },
      { ...first, references: [{ ...first.references[0], offset: 0 }] },
      { ...first, extensionThatWouldDisappear: undefined },
    ];
    for (const window of malformed) {
      expect(projectDeliveredEvidence([window])).toEqual({
        ok: false,
        code: 'invalid-window',
      });
    }
  });

  it('rejects oversized input count and aggregate bytes before deduplication', () => {
    const window = sourceWindow();
    const bigWindow = { ...window, extra: 'é'.repeat(250_000) };
    for (const input of [
      Array(257).fill(window) as unknown[],
      [bigWindow, bigWindow],
    ]) {
      expect(projectDeliveredEvidence(input, { maxWindows: 1 })).toEqual({
        ok: false,
        code: 'input-limit',
      });
    }
  });
});
