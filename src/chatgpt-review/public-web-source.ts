import { createHash } from 'node:crypto';
import { DomUtils, parseDocument } from 'htmlparser2';
import { FileFetchError } from '../citation-projects/file-fetch.js';
import type { SelectedFileFetcher } from '../citation-projects/file-fetch.js';
import type { PreparedSource } from './preparation.js';
import { digest } from './preparation.js';
import { publicEvidenceUrl } from '../references/audit/public-web-url.js';

export const publicWebLimits = {
  maxBytes: 2 * 1024 * 1024,
  timeoutMs: 12_000,
  textCharacters: 36_000,
};
export const defaultPublicWebHosts = [
  'openai.com',
  'developers.openai.com',
  'developer.mozilla.org',
];

export class PublicWebSourceError extends Error {
  constructor(
    readonly code:
      | 'WEB_SOURCE_URL_REFUSED'
      | 'WEB_SOURCE_UNAVAILABLE'
      | 'WEB_SOURCE_LIMIT'
      | 'WEB_SOURCE_CANCELLED',
  ) {
    super(code);
  }
}

const ignored = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'nav',
  'footer',
  'aside',
  'svg',
  'form',
  'button',
  'head',
]);
const breaks = new Set([
  'p',
  'li',
  'div',
  'section',
  'article',
  'h1',
  'h2',
  'h3',
  'h4',
  'tr',
  'table',
  'pre',
]);
const clean = (value: string) =>
  value.replace(/[\s\x00-\x1f\x7f]+/gu, ' ').trim();

/** Read inert document text and preserve table row/cell boundaries. */
function visibleText(
  root: ReturnType<typeof parseDocument>['children'][number],
) {
  const pending = [{ node: root, after: '' }];
  const chunks: string[] = [];
  while (pending.length) {
    const { node, after } = pending.pop()!;
    if (after) {
      chunks.push(after);
      continue;
    }
    if (DomUtils.isText(node)) {
      chunks.push(node.data.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/gu, ' '));
      continue;
    }
    if (
      !DomUtils.isTag(node) ||
      ignored.has(node.name) ||
      Object.hasOwn(node.attribs, 'hidden') ||
      node.attribs['aria-hidden'] === 'true'
    )
      continue;
    const separator = ['td', 'th'].includes(node.name)
      ? '\x1f'
      : node.name === 'tr'
        ? '\x1e'
        : '\n';
    if (breaks.has(node.name) || node.name === 'br') chunks.push('\n');
    if (breaks.has(node.name) || separator === '\x1f')
      pending.push({ node, after: separator });
    for (let index = node.children.length - 1; index >= 0; index--)
      pending.push({ node: node.children[index]!, after: '' });
  }
  return chunks
    .join('')
    .replace(/[\t\f\v\r\u00a0 ]+/gu, ' ')
    .replace(/ *\n+ */gu, '\n')
    .replace(/\s*\x1f(?=\s*(?:\x1e|$))/gu, '')
    .replace(/\s*\x1f\s*/gu, ' | ')
    .replace(/\s*\x1e\s*/gu, '\n')
    .trim();
}

export function createPublicWebSource(fetchFile: SelectedFileFetcher) {
  return async (
    url: string,
    signal: AbortSignal,
  ): Promise<PreparedSource[]> => {
    let bytes: Buffer;
    try {
      bytes = await fetchFile(url, signal, {
        maxBytes: publicWebLimits.maxBytes,
      });
    } catch (error) {
      throw new PublicWebSourceError(
        signal.aborted
          ? 'WEB_SOURCE_CANCELLED'
          : error instanceof FileFetchError && error.code === 'FILE_TOO_LARGE'
            ? 'WEB_SOURCE_LIMIT'
            : 'WEB_SOURCE_UNAVAILABLE',
      );
    }
    if (signal.aborted) throw new PublicWebSourceError('WEB_SOURCE_CANCELLED');
    if (bytes.length > publicWebLimits.maxBytes)
      throw new PublicWebSourceError('WEB_SOURCE_LIMIT');
    const document = parseDocument(bytes.toString('utf8'));
    const tags = (name: string) =>
      DomUtils.getElementsByTagName(name, document.children);
    const main =
      tags('main')[0] ??
      DomUtils.findOne((tag) => tag.attribs.role === 'main', document.children);
    const article =
      (main
        ? DomUtils.getElementsByTagName('article', main.children)[0]
        : tags('article')[0]) ?? main;
    if (!article) throw new PublicWebSourceError('WEB_SOURCE_UNAVAILABLE');

    const canonicals = tags('link')
      .filter((tag) => tag.attribs.rel?.split(/\s+/u).includes('canonical'))
      .map((tag) => tag.attribs.href);
    if (
      canonicals.some(
        (canonical) => !canonical || publicEvidenceUrl(canonical) !== url,
      )
    )
      throw new PublicWebSourceError('WEB_SOURCE_UNAVAILABLE');

    const meta = (key: string) =>
      clean(
        tags('meta').find(
          (tag) => tag.attribs.name === key || tag.attribs.property === key,
        )?.attribs.content ?? '',
      );
    const title = (
      meta('citation_title') ||
      meta('og:title') ||
      clean(DomUtils.textContent(tags('h1')[0] ?? tags('title')[0] ?? []))
    ).slice(0, 500);
    const host = new URL(url).hostname;
    const authors = tags('meta')
      .filter((tag) => tag.attribs.name === 'citation_author')
      .map((tag) => clean(tag.attribs.content ?? '').slice(0, 300))
      .filter(Boolean)
      .slice(0, 30);
    if (!authors.length) {
      const author =
        meta('author') ||
        (host === 'openai.com' && meta('og:site_name') === 'OpenAI'
          ? 'OpenAI'
          : '');
      if (author) authors.push(author.slice(0, 300));
    }
    const openAiDate =
      host === 'openai.com'
        ? DomUtils.findOne(
            (tag) => tag.attribs['data-article-hero-copy-region'] === 'meta',
            [article],
          )
        : null;
    const published =
      meta('citation_publication_date') ||
      meta('article:published_time') ||
      tags('time').find((tag) => tag.attribs.itemprop === 'datePublished')
        ?.attribs.datetime ||
      (openAiDate ? visibleText(openAiDate) : '');
    const year = /\b(?:19|20)\d{2}\b/u.exec(published)?.[0];
    const extracted = visibleText(article);
    if (!title || !extracted)
      throw new PublicWebSourceError('WEB_SOURCE_UNAVAILABLE');
    const text = extracted
      .slice(0, publicWebLimits.textCharacters)
      .replace(/[\uD800-\uDBFF]$/u, '');
    const rawHash = createHash('sha256').update(bytes).digest('hex');
    const limitations = [
      'Bounded visible text from a public webpage. Tables retain row order and use vertical bars between cells. The page may change.',
      ...(extracted.length > text.length
        ? ['The text exceeded the public webpage extraction limit.']
        : []),
    ];
    return [
      {
        id: 'web-' + digest(['rai-public-web@1', url, rawHash, text]),
        work: url,
        title,
        text,
        locator: { kind: 'web', url, label: title },
        access: 'fulltext-window',
        identityOrigin: 'retrieved',
        limitations,
        record: {
          title,
          authors,
          year: year ? Number(year) : null,
          venue: meta('og:site_name').slice(0, 300) || null,
          type: 'webpage',
          doi: null,
          arxivId: null,
          source: 'public-web',
          sourceUrl: url,
          retrievedAt: new Date().toISOString(),
        },
      },
    ];
  };
}
