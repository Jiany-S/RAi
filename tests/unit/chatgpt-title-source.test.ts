import { expect, it, vi } from 'vitest';
import { createPublicChatEvidence } from '../../src/chatgpt-review/evidence.js';

// Offline provider controls only; these are not paper evidence or native acceptance.
const abstract = 'Original controlled abstract, not scientific evidence.';
const signal = () => AbortSignal.timeout(12000);
const entry = (id = '1706.03762v7', summary = abstract, doi = '') =>
  `<entry><id>https://arxiv.org/abs/${id}</id><title>CONTROL ONLY source</title><summary>${summary}</summary><published>2017-06-12T00:00:00Z</published><updated>2023-08-02T00:00:00Z</updated><author><name>Test Researcher</name></author>${doi ? '<arxiv:doi>' + doi + '</arxiv:doi>' : ''}</entry>`;
const feed = (entries: string[] = []) =>
  `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>${entries.length}</o:totalResults>${entries.join('')}</feed>`;
const rows = [1, 2, 3].map((index) => ({
  DOI: '10.1234/title-control.' + index,
  title: ['Unrelated controlled record ' + index],
  type: 'journal-article',
  abstract,
}));
function harness(
  arxiv: (url: URL) => string,
  maxRequests = 60,
  discovered = rows,
) {
  const urls: URL[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    if (url.hostname === 'export.arxiv.org') return new Response(arxiv(url));
    if (url.hostname !== 'api.crossref.org') throw Error('UNEXPECTED_HOST');
    return Response.json({
      message:
        url.pathname === '/works'
          ? { items: discovered }
          : rows.find(
              (row) => row.DOI === decodeURIComponent(url.pathname.slice(7)),
            ),
    });
  });
  return {
    urls,
    fetcher,
    port: createPublicChatEvidence({ fetch: fetcher, maxRequests }),
  };
}

it('includes arXiv despite three unrelated Crossref abstracts, within the three-result cap', async () => {
  const h = harness(() => feed([entry()]));
  const sources = await h.port.search('CONTROL ONLY title', signal());
  expect(sources.map((source) => source.work)).toEqual([
    'doi:10.1234/title-control.1',
    'arxiv:1706.03762v7',
    'doi:10.1234/title-control.2',
  ]);
  expect(
    h.urls.filter((url) => url.hostname === 'export.arxiv.org'),
  ).toHaveLength(2);
  expect(
    h.urls
      .find((url) => url.searchParams.has('id_list'))!
      .searchParams.get('id_list'),
  ).toBe('1706.03762v7');
  expect(h.urls).toHaveLength(6);
  expect(sources.every((source) => source.access === 'abstract')).toBe(true);
  expect(sources.every((source) => source.publication === undefined)).toBe(
    true,
  );
});

it('rechecks a DOI-bearing arXiv title result through its observed revision, not its DOI', async () => {
  const h = harness(
    () => feed([entry('1706.03762v7', abstract, '10.1234/registration')]),
    60,
    [],
  );
  const sources = await h.port.search('CONTROL ONLY title', signal());
  const selected = sources.find((source) => source.record?.source === 'arxiv');
  expect(selected).toMatchObject({
    work: 'arxiv:1706.03762v7',
    record: { doi: '10.1234/registration', version: 7 },
  });
  expect(
    h.urls
      .find((url) => url.searchParams.has('id_list'))!
      .searchParams.get('id_list'),
  ).toBe('1706.03762v7');
  expect(h.urls).toHaveLength(3);
});

it.each(['1706.03762v8', '1706.03762', '1706.03761v7'])(
  'does not substitute rechecked %s for the arXiv revision discovered by title',
  async (returned) => {
    const h = harness(
      (url) =>
        feed([
          entry(url.searchParams.has('id_list') ? returned : '1706.03762v7'),
        ]),
      60,
      [],
    );
    const sources = await h.port.search('CONTROL ONLY title', signal());
    expect(sources).toEqual([]);
    expect(
      h.urls
        .find((url) => url.searchParams.has('id_list'))!
        .searchParams.get('id_list'),
    ).toBe('1706.03762v7');
  },
);

it('checks the bounded third arXiv candidate before applying the shared result cap', async () => {
  const ids = ['1706.03760v1', '1706.03761v1', '1706.03762v7'];
  const h = harness((url) => {
    const selected = url.searchParams.get('id_list');
    return feed(
      selected
        ? [entry(selected, selected === ids[2] ? abstract : '')]
        : ids.map((id) => entry(id)),
    );
  });
  const sources = await h.port.search('CONTROL ONLY title', signal());
  expect(sources).toHaveLength(3);
  expect(sources[1]!.work).toBe('arxiv:1706.03762v7');
  expect(h.urls).toHaveLength(8);
});

it('keeps both title providers within the unchanged per-search dispatch ceiling', async () => {
  const h = harness(() => feed([entry()]), 1);
  expect(await h.port.search('CONTROL ONLY title', signal())).toEqual([]);
  expect(h.fetcher).toHaveBeenCalledTimes(1);
});

it('does not replace an unversioned arXiv title hit with an unobserved revision', async () => {
  const h = harness(
    (url) =>
      feed([
        entry(url.searchParams.has('id_list') ? '1706.03762v8' : '1706.03762'),
      ]),
    60,
    [],
  );
  expect(await h.port.search('CONTROL ONLY title', signal())).toEqual([]);
});
