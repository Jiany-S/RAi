import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  createGrobidClient,
  parseReferencesTei,
} from '../../../src/connectors/grobid/index.js';
import { parse } from '../../../src/references/bibtex/index.js';

const fixture = readFileSync(
  new URL(
    './fixtures/grobid/upstream-bibliography-excerpt.tei.xml',
    import.meta.url,
  ),
  'utf8',
);
const pdf = Buffer.from(
  '%PDF-1.7\nsynthetic transport input, not a valid benchmark PDF',
);
const wrap = (records = '') =>
  `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><back><listBibl>${records}</listBibl></back></text></TEI>`;
const record = (content = '') =>
  `<biblStruct xml:id="b0">${content}</biblStruct>`;
const response = (source = fixture) =>
  new Response(source, {
    headers: { 'content-type': 'application/xml;charset=utf-8' },
  });
afterEach(() => vi.useRealTimers());

describe('GROBID TEI projection', () => {
  it('groups a corporate author without splitting its literal and into people', () => {
    const report = parseReferencesTei(
      wrap(
        record(
          '<analytic><title level="a">Work</title><author><orgName>Research and Development Council</orgName></author><author><persName><forename>Alice</forename><surname>Reed</surname></persName></author></analytic>',
        ),
      ),
    );
    expect(
      report.document.entries[0]!.fields.find(
        (field) => field.name === 'author',
      )!.expression,
    ).toBe('{{Research and Development Council} and Reed, Alice}');
  });
  it('replays an unmodified local GROBID 0.9.1 development response', () => {
    const bytes = readFileSync(
      new URL(
        './fixtures/grobid/local-0.9.1-2608.12689v1.tei.xml',
        import.meta.url,
      ),
    );
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      'f3b21a9bfb62ca301d0edd3bb60a17a0bd7514ab856d7f48fd053417ce61e1eb',
    );
    const report = parseReferencesTei(bytes.toString('utf8'));
    expect(report).toMatchObject({
      count: 59,
      patchable: false,
      provenance: {
        spanOrigin: 'generated-bibtex',
        pdfLocationsAvailable: false,
      },
    });
    expect(report.document.entries).toHaveLength(59);
    expect(report.references[0]?.teiId).toBe('b0');
    expect(report.references.at(-1)?.teiId).toBe('b58');
    expect(
      report.references.every((reference) => reference.rawCitation !== null),
    ).toBe(true);
    for (const entry of report.document.entries)
      for (const field of entry.fields)
        expect(
          report.document.source.slice(
            field.valueSpan.start,
            field.valueSpan.end,
          ),
        ).toBe(field.expression);
  });
  it('replays an explicitly excerpted saved upstream TEI artifact', () => {
    expect(createHash('sha256').update(fixture).digest('hex')).toBe(
      'a6413cf78b744449f26422adef098244dc3e6f9e2dab8da80dfbf4f80ad216a5',
    );
    const report = parseReferencesTei(fixture);
    expect(report.count).toBe(2);
    expect(report.patchable).toBe(false);
    expect(report.kind).toBe('pdf-reference-report');
    expect(report.document.entries.map((e) => [e.type, e.key])).toEqual([
      ['inproceedings', 'pdf_ref_1'],
      ['article', 'pdf_ref_2'],
    ]);
    expect(report.references).toEqual([
      { key: 'pdf_ref_1', teiId: 'b0', rawCitation: null },
      { key: 'pdf_ref_2', teiId: 'b1', rawCitation: null },
    ]);
    expect(report.document.source).toContain(
      'title = {Interface promiscuity obscurity}',
    );
    expect(report.document.source).toContain('year = {1998}');
    expect(report.document.source).toContain('volume = {8}');
    expect(parse(report.document.source)).toEqual({
      ok: true,
      document: report.document,
    });
    for (const entry of report.document.entries)
      for (const field of entry.fields)
        expect(
          report.document.source.slice(
            field.valueSpan.start,
            field.valueSpan.end,
          ),
        ).toBe(field.expression);
  });
  it('maps synthetic Unicode, mixed text, identifiers, page ranges and raw evidence', () => {
    const report = parseReferencesTei(
      wrap(
        record(
          '<analytic><title level="a">A <hi>résumé</hi> &amp; &#x3b2;</title><author><persName><forename>Zoë</forename><surname>Ng</surname></persName></author></analytic><monogr><title level="j">J</title><imprint><date type="published" when="2024-01-02"/><publisher>P</publisher><biblScope unit="page" from="1" to="9"/></imprint></monogr><idno type="DOI">10.1/test</idno><idno type="arXiv">1706.03762</idno><note type="raw_reference">Raw &amp; literal</note>',
        ),
      ),
    );
    expect(report.document.source).toContain('title = {A résumé \\& β}');
    expect(report.document.source).toContain('author = {Ng, Zoë}');
    expect(report.document.source).toContain('pages = {1--9}');
    expect(report.document.source).toContain('doi = {10.1/test}');
    expect(report.document.source).toContain('eprint = {1706.03762}');
    expect(report.references[0]?.rawCitation).toBe('Raw & literal');
  });
  it('escapes untrusted TEI text before RC07 parsing without entry injection', () => {
    const report = parseReferencesTei(
      wrap(
        record(
          '<monogr><title level="m">} @misc{evil, title={x}} % # \\input{secret} $ &amp; _ ^ ~</title></monogr>',
        ),
      ),
    );
    expect(report.document.entries).toHaveLength(1);
    expect(report.document.entries[0]?.fields).toHaveLength(1);
    expect(report.document.source).toContain(
      '\\textbackslash{}input\\{secret\\}',
    );
  });
  it('retains record order and generates keys independently of duplicate or hostile TEI IDs', () => {
    const rawOnly = record(
      '<note type="raw_reference">Unstructured reference</note>',
    );
    const report = parseReferencesTei(wrap(rawOnly + rawOnly));
    expect(report.references.map((r) => r.key)).toEqual([
      'pdf_ref_1',
      'pdf_ref_2',
    ]);
    expect(report.document.entries.map((e) => e.type)).toEqual([
      'misc',
      'misc',
    ]);
  });
  it('accepts explicit empty bibliography but rejects missing bibliography', () => {
    expect(parseReferencesTei(wrap()).count).toBe(0);
    expect(() =>
      parseReferencesTei('<TEI xmlns="http://www.tei-c.org/ns/1.0"/>'),
    ).toThrow('INVALID_TEI');
  });
  it('supports prefixed TEI without fetching schema locations', () => {
    expect(
      parseReferencesTei(
        '<t:TEI xmlns:t="http://www.tei-c.org/ns/1.0"><t:text><t:back><t:div><t:listBibl/></t:div></t:back></t:text></t:TEI>',
      ).count,
    ).toBe(0);
  });
  it('ignores header bibliographic metadata when counting references', () => {
    expect(
      parseReferencesTei(
        wrap(
          record('<note type="raw_reference">Unstructured reference</note>'),
        ).replace('<text>', '<teiHeader><biblStruct/></teiHeader><text>'),
      ).count,
    ).toBe(1);
  });
  it.each([
    '<!DOCTYPE TEI [<!ENTITY x SYSTEM "http://evil/">]>' + wrap(),
    '<?unsafe fetch="file:///secret"?>' + wrap(),
    wrap(record('<note type="raw_reference">&unknown;</note>')),
    wrap(record('<note type="raw_reference">&#0;</note>')),
    wrap(record('<note type="raw_reference">&#x110000;</note>')),
    wrap(record('<monogr><title level="m">unterminated</monogr>')),
    wrap().replace('http://www.tei-c.org/ns/1.0', 'https://evil'),
    wrap('<bibl/>'),
    wrap('server error'),
    wrap(record()),
    wrap(record('<idno type="arXiv"/>')),
    wrap(
      record('<idno type="DOI">10.1/a</idno><idno type="DOI">10.1/b</idno>'),
    ),
    wrap(
      record(
        '<idno type="arXiv">1706.03762</idno><idno type="arXiv">1706.03763</idno>',
      ),
    ),
    wrap(
      record(
        '<monogr><title level="m">One</title><title level="m">Two</title></monogr>',
      ),
    ),
    wrap(
      record(
        '<monogr><date/><imprint><date type="published" when="2023"/><date type="published" when="2024"/></imprint></monogr>',
      ),
    ),
    wrap('<x:biblStruct xmlns:x="https://evil"/>'),
    wrap(
      record(
        '<note type="raw_reference">a</note><note type="raw_reference">b</note>',
      ),
    ),
    wrap().replace('</back>', '<listBibl/></back>'),
    wrap().replace('</back>', '<biblStruct/></back>'),
    wrap(
      record(
        '<monogr><title level="m"><x:hi xmlns:x="https://evil">bad</x:hi></title></monogr>',
      ),
    ),
    wrap(record('<monogr><title level="m">\u0000</title></monogr>')),
    wrap(record('<monogr><title level="m">\uD800</title></monogr>')),
    wrap(record('<monogr><title level="m">\uDC00</title></monogr>')),
    wrap(record('<monogr><title level="m">\uFFFE</title></monogr>')),
    wrap(record('<monogr><title level="m">\uFFFF</title></monogr>')),
    wrap(
      record(
        '<monogr><title level="m">' + 'x'.repeat(16385) + '</title></monogr>',
      ),
    ),
    wrap(record().repeat(1001)),
    wrap('<div>'.repeat(32) + '</div>'.repeat(32)),
    wrap('x'.repeat(4194305)),
  ])('rejects synthetic malformed/hostile/oversized XML case %#', (source) => {
    expect(() => parseReferencesTei(source)).toThrow('INVALID_TEI');
  });
  it('preserves valid supplementary Unicode in direct TEI input', () => {
    expect(
      parseReferencesTei(
        wrap(record('<monogr><title level="m">📖 &#x1f600;</title></monogr>')),
      ).document.source,
    ).toContain('📖 😀');
  });
});

describe('GROBID fixed local transport', () => {
  it('posts only to loopback with local-only parameters, anonymous filename and bounded options', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(response());
    const result = await createGrobidClient({ fetch }).processReferences(pdf);
    expect(result.ok).toBe(true);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:8070/api/processReferences');
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: { accept: 'application/xml' },
    });
    const form = init!.body as FormData;
    expect(form.get('consolidateCitations')).toBe('0');
    expect(form.get('consolidateHeader')).toBe('0');
    expect(form.get('includeRawCitations')).toBe('1');
    expect((form.get('input') as File).name).toBe('document.pdf');
    expect(
      Buffer.from(await (form.get('input') as File).arrayBuffer()),
    ).toEqual(pdf);
  });
  it('rejects invalid and oversized PDF input before HTTP', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const client = createGrobidClient({ fetch });
    for (const input of [
      Buffer.from('html'),
      new Uint8Array(20 * 1024 * 1024 + 1),
    ])
      expect(await client.processReferences(input)).toEqual({
        ok: false,
        reason: 'invalid-input',
      });
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([0, NaN, 120001, 1.5])('rejects invalid deadline %s', (timeoutMs) =>
    expect(() => createGrobidClient({ timeoutMs })).toThrow(
      'Invalid GROBID timeout',
    ),
  );
  it('never dispatches already cancelled input', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    expect(
      await createGrobidClient({ fetch }).processReferences(pdf, {
        signal: AbortSignal.abort(),
      }),
    ).toEqual({ ok: false, reason: 'aborted' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('has no queue and bounds an uncooperative fetch, then releases the slot', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(response());
    const client = createGrobidClient({ fetch, timeoutMs: 100 });
    const pending = client.processReferences(pdf);
    expect(await client.processReferences(pdf)).toEqual({
      ok: false,
      reason: 'busy',
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual({ ok: false, reason: 'timeout' });
    expect((await client.processReferences(pdf)).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('bounds an uncooperative response body', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(new ReadableStream({ start() {} }), {
        headers: { 'content-type': 'application/xml' },
      }),
    );
    const pending = createGrobidClient({
      fetch,
      timeoutMs: 100,
    }).processReferences(pdf);
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual({ ok: false, reason: 'timeout' });
  });
  it('honors cancellation during uncooperative HTTP without raw error leakage', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(() => new Promise(() => {}));
    const controller = new AbortController();
    const pending = createGrobidClient({ fetch }).processReferences(pdf, {
      signal: controller.signal,
    });
    controller.abort(new Error('private error'));
    expect(await pending).toEqual({ ok: false, reason: 'aborted' });
  });
  it.each([204, 400, 404, 429, 500, 503])(
    'returns visible HTTP %s without retry or parsing absence',
    async (status) => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(new Response(null, { status }));
      expect(
        await createGrobidClient({ fetch }).processReferences(pdf),
      ).toEqual({
        ok: false,
        reason: status === 503 ? 'busy' : 'http-error',
        status,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
  it('returns static unreachable for network/redirect exceptions', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValue(new Error('secret http://remote'));
    expect(await createGrobidClient({ fetch }).processReferences(pdf)).toEqual({
      ok: false,
      reason: 'unreachable',
    });
  });
  it.each([
    new Response('private HTML', { headers: { 'content-type': 'text/html' } }),
    response('<malformed'),
    new Response(new Uint8Array([0xff]), {
      headers: { 'content-type': 'application/xml' },
    }),
  ])('rejects synthetic invalid server response %#', async (result) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(result);
    expect(await createGrobidClient({ fetch }).processReferences(pdf)).toEqual({
      ok: false,
      reason: 'invalid-response',
    });
  });
  it('rejects declared and streamed body overlimits', async () => {
    for (const result of [
      new Response('', {
        headers: {
          'content-type': 'application/xml',
          'content-length': '4194305',
        },
      }),
      response('x'.repeat(4194305)),
    ]) {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(result);
      expect(
        await createGrobidClient({ fetch }).processReferences(pdf),
      ).toEqual({ ok: false, reason: 'response-too-large' });
    }
  });
});
