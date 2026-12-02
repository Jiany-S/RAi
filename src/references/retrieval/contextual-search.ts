import { normalizeText } from '../match/index.js';
import {
  createLexicalIndex,
  SOURCE_RANKING,
  validSourceQuery,
} from './lexical-index.js';

export const CONTEXTUAL_SEARCH_CONFIG = Object.freeze({
  version: 'contextual-reference-search@1',
  lexicalVersion: SOURCE_RANKING.version,
  maxQueryChars: SOURCE_RANKING.maxQueryChars,
  maxQueryTokens: SOURCE_RANKING.maxQueryTokens,
  rrfK: 60,
  rankLimit: 50,
  maxResults: 5,
  maxContextChars: 16_000,
  maxDocuments: 5_000,
  maxDocumentChars: 100_000,
  maxIdChars: 256,
  maxCorpusTextBytes: 2_000_000,
});

export interface ContextualSearchHit {
  id: string;
  focusRank: number | null;
  contextRank: number | null;
}

export interface ContextualSearchResult {
  focusQuery: string;
  contextQuery: string | null;
  contextQueryLimited: boolean;
  rankingPasses: 1 | 2;
  hits: ContextualSearchHit[];
}

const citationPlaceholder =
  /\[\s*(?:(?:other|context)[ _-]+)?(?:citations?|cites?|references?|refs?)\s*\]/giu;

function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function selectContextQuery(
  paragraph: string,
  documentFrequency: ReadonlyMap<string, number>,
) {
  const normalized = normalizeText(paragraph.replace(citationPlaceholder, ' '));
  const candidates = [...new Set(normalized.split(' '))].flatMap((term) => {
    const frequency = documentFrequency.get(term);
    return frequency === undefined ? [] : [{ term, frequency }];
  });
  candidates.sort(
    (left, right) =>
      left.frequency - right.frequency || compareText(left.term, right.term),
  );

  const selected: string[] = [];
  let queryLength = 0;
  for (const { term } of candidates) {
    if (selected.length === SOURCE_RANKING.maxQueryTokens) break;
    const nextLength = queryLength + term.length + Number(selected.length > 0);
    if (nextLength > SOURCE_RANKING.maxQueryChars) continue;
    selected.push(term);
    queryLength = nextLength;
  }
  return {
    contextQuery: selected.length ? selected.join(' ') : null,
    contextQueryLimited: selected.length < candidates.length,
  };
}

function reciprocalRank(rank: number | null) {
  return rank === null ? 0 : 1 / (CONTEXTUAL_SEARCH_CONFIG.rrfK + rank);
}

function fusionScore(hit: ContextualSearchHit) {
  return reciprocalRank(hit.focusRank) + reciprocalRank(hit.contextRank);
}

/** Search only the supplied metadata with the existing bounded lexical query rules. */
export function createContextualSearch(
  documents: readonly { id: string; text: string }[],
) {
  if (documents.length > CONTEXTUAL_SEARCH_CONFIG.maxDocuments)
    throw Error('CONTEXTUAL_SEARCH_CORPUS_LIMIT');

  const ids = new Set<string>();
  let corpusTextBytes = 0;
  for (const { id, text } of documents) {
    if (
      typeof id !== 'string' ||
      id.length > CONTEXTUAL_SEARCH_CONFIG.maxIdChars ||
      !id.trim() ||
      typeof text !== 'string'
    )
      throw Error('CONTEXTUAL_SEARCH_INVALID_DOCUMENT');
    if (ids.has(id)) throw Error('CONTEXTUAL_SEARCH_DUPLICATE_ID');
    ids.add(id);
    // The shared normalizer clips at this character count.
    if (text.length > CONTEXTUAL_SEARCH_CONFIG.maxDocumentChars)
      throw Error('CONTEXTUAL_SEARCH_CORPUS_LIMIT');
    corpusTextBytes += Buffer.byteLength(text);
    if (corpusTextBytes > CONTEXTUAL_SEARCH_CONFIG.maxCorpusTextBytes)
      throw Error('CONTEXTUAL_SEARCH_CORPUS_LIMIT');
  }

  const documentFrequency = new Map<string, number>();
  for (const { text } of documents) {
    for (const term of new Set(normalizeText(text).split(' '))) {
      if (term)
        documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }

  const rank = createLexicalIndex(documents);
  const rankAfterLast = CONTEXTUAL_SEARCH_CONFIG.rankLimit + 1;

  function contextFor(paragraph: string) {
    if (
      typeof paragraph !== 'string' ||
      paragraph.length > CONTEXTUAL_SEARCH_CONFIG.maxContextChars
    )
      throw Error('CONTEXTUAL_SEARCH_CONTEXT_LIMIT');
    return selectContextQuery(paragraph, documentFrequency);
  }

  function search(
    focusQuery: string,
    paragraph: string,
    maxResults: number,
  ): ContextualSearchResult {
    if (typeof focusQuery !== 'string' || !validSourceQuery(focusQuery))
      throw Error('CONTEXTUAL_SEARCH_INVALID_QUERY');
    if (
      !Number.isInteger(maxResults) ||
      maxResults < 1 ||
      maxResults > CONTEXTUAL_SEARCH_CONFIG.maxResults
    )
      throw Error('CONTEXTUAL_SEARCH_RESULT_LIMIT');

    const { contextQuery, contextQueryLimited } = contextFor(paragraph);
    const focused = rank(focusQuery).slice(
      0,
      CONTEXTUAL_SEARCH_CONFIG.rankLimit,
    );
    const contextual =
      contextQuery === null
        ? []
        : rank(contextQuery).slice(0, CONTEXTUAL_SEARCH_CONFIG.rankLimit);
    const hits = new Map<string, ContextualSearchHit>();
    for (const [index, { id }] of focused.entries())
      hits.set(id, { id, focusRank: index + 1, contextRank: null });
    for (const [index, { id }] of contextual.entries()) {
      const hit = hits.get(id);
      if (hit) hit.contextRank = index + 1;
      else hits.set(id, { id, focusRank: null, contextRank: index + 1 });
    }

    const ranked = [...hits.values()]
      .sort(
        (left, right) =>
          fusionScore(right) - fusionScore(left) ||
          (left.focusRank ?? rankAfterLast) -
            (right.focusRank ?? rankAfterLast) ||
          compareText(left.id, right.id),
      )
      .slice(0, maxResults);

    return {
      focusQuery,
      contextQuery,
      contextQueryLimited,
      rankingPasses: contextQuery === null ? 1 : 2,
      hits: ranked,
    };
  }

  return {
    queryForContext(paragraph: string) {
      return contextFor(paragraph).contextQuery ?? '';
    },
    focused(
      query: string,
      maxResults: number = CONTEXTUAL_SEARCH_CONFIG.maxResults,
    ) {
      return search(query, '', maxResults);
    },
    contextual(
      query: string,
      paragraph: string,
      maxResults: number = CONTEXTUAL_SEARCH_CONFIG.maxResults,
    ) {
      return search(query, paragraph, maxResults);
    },
  };
}
