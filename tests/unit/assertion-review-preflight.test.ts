import { describe, expect, it } from 'vitest';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import {
  assertionDigest,
  assertionSourceContainers,
  bindAssertionSourceQuote,
  preflightAssertionInputs,
} from '../../evals/agents/assertion-review-preflight.js';

const pin = (value: unknown) => {
  const bytes = Buffer.from(JSON.stringify(value));
  return {
    bytes,
    sha256: assertionDigest(bytes),
    version: 'authored-development@1',
  };
};
function inputs() {
  const draft = {
    root: 'paper.tex',
    sources: {
      'paper.tex':
        '\\begin{document}\nAlpha 🧪 retains \\alpha and 35\\% text. % hidden comment\nThe qualifier remains.\n\nThe next paragraph compares a result.\n\\end{document}',
    },
  };
  const prepared = prepareCitationParagraphs(draft);
  const inventory = {
    revision: prepared.revision,
    paragraphs: prepared.paragraphs,
  };
  const sources = {
    schemaVersion: 'citation-review-sources@1',
    documents: [
      {
        sourceId: 'unit-a',
        work: 'arxiv:9999.00001v2',
        kind: 'source-text',
        section: 'provided excerpt only',
        text: 'Methods 🧪 used a four-day endpoint.',
      },
    ],
    records: [
      {
        title: 'Independent frozen abstract',
        doi: null,
        arxivId: '9999.00002v3',
        abstract: 'Contrary to the universal claim, one arm improved.',
      },
    ],
  };
  return { draft, inventory, sources };
}
function check(data = inputs()) {
  return preflightAssertionInputs({
    draft: pin(data.draft),
    inventory: pin(data.inventory),
    sources: pin(data.sources),
    permittedContainers: assertionSourceContainers,
  });
}

describe('new-run assertion input compatibility', () => {
  it('accepts native masked comments while retaining UTF16, Unicode, TeX and escaped percent', () => {
    const data = inputs();
    const before = JSON.stringify(data);
    const result = check(data);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.maskedParagraphs).toBe(1);
    expect(result.inventory.paragraphs[0]!.text).toContain(
      '🧪 retains \\alpha and 35\\%',
    );
    expect(result.inventory.paragraphs[0]!.text).not.toContain(
      'hidden comment',
    );
    expect(JSON.stringify(data)).toBe(before);
    expect(result.semanticSupportVerified).toBe(false);
  });

  it('rejects a raw-literal substitution for a legitimately masked paragraph', () => {
    const data = inputs();
    const row = data.inventory.paragraphs[0]!;
    row.text = data.draft.sources['paper.tex'].slice(row.start, row.end);
    expect(check(data)).toMatchObject({
      ok: false,
      code: 'PARAGRAPH_INVENTORY_MISMATCH',
    });
  });

  it('rejects drifted hashes before parsing or any inference', () => {
    const data = inputs();
    const draft = pin(data.draft);
    draft.bytes = Buffer.from('not the pinned input');
    expect(
      preflightAssertionInputs({
        draft,
        inventory: pin(data.inventory),
        sources: pin(data.sources),
        permittedContainers: assertionSourceContainers,
      }),
    ).toMatchObject({ ok: false, code: 'INPUT_HASH_MISMATCH' });
  });

  it('rejects missing paragraphs, duplicate inventory IDs and context drift', () => {
    const dropped = inputs();
    dropped.inventory.paragraphs.pop();
    expect(check(dropped)).toMatchObject({
      ok: false,
      code: 'PARAGRAPH_INVENTORY_MISMATCH',
    });
    const duplicate = inputs();
    duplicate.inventory.paragraphs[1]!.id =
      duplicate.inventory.paragraphs[0]!.id;
    expect(check(duplicate)).toMatchObject({
      ok: false,
      code: 'PARAGRAPH_INVENTORY_MISMATCH',
    });
    const context = inputs();
    context.inventory.paragraphs[0]!.context.after =
      'invented neighboring source';
    expect(check(context)).toMatchObject({
      ok: false,
      code: 'PARAGRAPH_INVENTORY_MISMATCH',
    });
  });

  it('rejects stale native revisions and scalar-splitting anchors', () => {
    const stale = inputs();
    stale.draft.sources['paper.tex'] += '\n% new revision';
    expect(check(stale)).toMatchObject({
      ok: false,
      code: 'REVISION_MISMATCH',
    });
    const scalarSplit = inputs();
    const row = scalarSplit.inventory.paragraphs[0]!;
    row.start = scalarSplit.draft.sources['paper.tex'].indexOf('🧪') + 1;
    expect(check(scalarSplit)).toMatchObject({
      ok: false,
      code: 'UTF16_ANCHOR_INVALID',
    });
  });

  it('indexes a supplied record abstract outside documents and keeps its exact version/scope', () => {
    const result = check();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.units.map(({ id }) => id)).toEqual([
      'documents[0].text',
      'records[0].abstract',
    ]);
    const unit = result.units[1]!;
    expect(unit).toMatchObject({
      sourceId: null,
      work: 'arxiv:9999.00002v3',
      availableScope: 'abstract-only',
      identityBasis: 'provided-record-metadata',
    });
    expect(
      bindAssertionSourceQuote(result.units, {
        unitId: unit.id,
        snapshotSha256: unit.snapshotSha256,
        textSha256: unit.textSha256,
        start: 0,
        end: unit.text.length,
        text: unit.text,
      }),
    ).toBe(true);
  });

  it('rejects a quote assigned to another version/container or an old snapshot', () => {
    const result = check();
    if (!result.ok) throw new Error('EXPECTED_PREFLIGHT');
    const unit = result.units[1]!;
    const quote = {
      unitId: unit.id,
      snapshotSha256: unit.snapshotSha256,
      textSha256: unit.textSha256,
      start: 0,
      end: unit.text.length,
      text: unit.text,
    };
    expect(
      bindAssertionSourceQuote(result.units, {
        ...quote,
        unitId: 'documents[0].text',
      }),
    ).toBe(false);
    expect(
      bindAssertionSourceQuote(result.units, {
        ...quote,
        snapshotSha256: '0'.repeat(64),
      }),
    ).toBe(false);
  });

  it('does not permit a documents-only converter or duplicate source IDs', () => {
    const data = inputs();
    expect(
      preflightAssertionInputs({
        draft: pin(data.draft),
        inventory: pin(data.inventory),
        sources: pin(data.sources),
        permittedContainers: ['documents[].text'],
      }),
    ).toMatchObject({ ok: false, code: 'SOURCE_CONTAINER_SCOPE_MISMATCH' });
    data.sources.documents.push({
      ...data.sources.documents[0]!,
      text: 'A different unit cannot reuse an identity.',
    });
    expect(check(data)).toMatchObject({
      ok: false,
      code: 'SOURCE_UNIT_DUPLICATE',
    });
  });
});
