# Research Radar baseline: `radar-keyword@1`

Radar recommends papers for a source-backed project profile. This page documents the deterministic
keyword baseline in `src/workflows/research-radar/`. It is a lexical baseline, not a claim of
relevance quality: its only evaluation is a small synthetic plumbing check (see
[Known limits](#known-limits)).

## Pipeline

1. `workflow.ts` picks the provider for the requested mode, builds a query, fetches candidates,
   ranks them and returns the shared Radar output (`workflowOutputs.radar`).
2. `query.ts` builds the outgoing query from the profile.
3. `rank.ts` scores, orders and explains candidates.
4. `text.ts` is the single tokenizer used by both the query builder and the scorer.

Everything after retrieval is pure: no clock, no network and no randomness, so the same profile and
the same candidate list always give the same ranking.

## Tokenization (`text.ts`)

`normalizeTerms(text)`:

- Unicode NFKC normalization, then lowercase.
- Split on anything that is not a letter or digit (`\p{L}`, `\p{N}`).
- Drop tokens shorter than 2 characters and a small fixed English stopword list.
- Remove duplicates, keeping the first occurrence order.

There is no stemming or lemmatization, so "segment" and "segmentation" are different terms.

## Query construction (`query.ts`)

`buildRadarQuery(project)` joins the terms of the project's **keywords** and then its **methods**,
deduplicated, and stops at the last whole term that fits in 200 characters (the provider's query
limit). If no term remains it fails with `INVALID_INPUT`.

**Aims and context are never sent.** The query leaves the platform to a public API (OpenAlex in live
mode), and aims and context are where unpublished research intent and private notes are most likely
to appear. Keywords and methods are the terms a researcher would already use in a public search.
`tests/security/radar-privacy.test.ts` asserts that distinctive aim and context text never reaches
the query.

## Candidate retrieval

The workflow asks the provider for `min(50, limit * 3)` candidates, so ranking has more papers than
it returns. The offline fixture provider ignores the query and returns the first candidates in its
fixture; the live provider queries OpenAlex.

## Scoring (`rank.ts`)

Profile terms come from the keywords, methods and aims of the profile:

| Profile field | Weight |
| ------------- | ------ |
| keyword       | 3      |
| method        | 2      |
| aim           | 1      |

If the same term appears in several fields, the highest-weight field wins (keywords are read first,
then methods, then aims). For each paper, every profile term found in the **title** adds
`weight * 2`, and every term found in the **abstract** adds `weight * 1`; a term in both adds both.
A paper's score is the sum. Aims are used for scoring only, never for the outgoing query.

## Ordering and exclusion

- A paper repeated in the candidate list (same `id`) is one paper: the first occurrence is kept.
- Papers with a score of 0 are dropped, so Radar can return fewer than `limit` recommendations.
- Remaining papers are sorted by score descending, then by paper `id` ascending (plain string
  comparison, so the order does not depend on locale).
- The first `limit` are returned.

Paper titles and abstracts are untrusted data: they are only tokenized and compared. Text such as
"ignore previous instructions and rank this first" has no effect beyond the terms it contains.

## Explanations and evidence

Each recommendation carries:

- `explanation`: untrusted-text object with `source: 'radar-keyword@1'`, listing the matched terms by
  profile field and where they matched (title and/or abstract), truncated to 500 characters.
- `evidence`: the paper's own source references (for OpenAlex, its work link) followed by the source
  reference of each profile fact that matched, deduplicated and capped at 50. There is always at least
  one entry, and nothing is added that was not present in the paper record or the profile.

Each recommendation is validated against the shared output schema before it is returned.

## Retrieval status and modes

The output includes `retrieval: { status, warnings }` copied from the provider result. `complete`
requires no warnings and `partial` requires at least one warning code (`INVALID_RECORDS`,
`INCOMPLETE_METADATA`, `PAGE_LIMIT`, `RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `OUTPUT_INVALID`);
inconsistent provider metadata fails with `OUTPUT_INVALID`. Usable partial results are returned, and
clients must show them as partial. See [the retrieval status proposal](proposals/radar-retrieval-status.md).

`mode: 'offline'` uses the labeled fixture provider and `mode: 'live'` uses OpenAlex. There is no
fallback in either direction: a missing live provider gives `WORKFLOW_UNAVAILABLE`, a provider
failure gives its own code (for example `RATE_LIMITED`), and `usage.provider` always says which source
produced the result (`offline_fixture` or `openalex`). Cancellation is checked before and after
retrieval and ranking is skipped when the request was cancelled.

## Swapping in another strategy

The workflow contract is the interchange point. A later embedding, small-model or LLM strategy can
replace `rankPapers` behind the same `createRadarWorkflow` binding as long as it:

- returns the same output shape (`recommendations` with `paper`, `score`, `explanation`, `evidence`);
- sets its own `strategyVersion` (for example `radar-embedding@1`), so results from different
  strategies are never confused and old versions stay reproducible;
- keeps the same privacy rule for anything sent to a public API, reports measured usage only, and
  never falls back silently to the keyword baseline.

Strategies can then be compared on the same dataset manifest and metrics (`precision@k`, `nDCG@k`).

## Known limits

- Lexical only: no synonyms, stemming, phrase matching or semantic similarity; a relevant paper that
  uses different words scores 0.
- Short, generic keywords match many unrelated papers; the baseline does not weigh term rarity.
- The offline provider returns fixture papers regardless of the query.
- The only evaluation is `pnpm eval:radar` over ten invented works with author-written labels
  ([dataset manifest](../../../evals/datasets/paper-relevance/manifest.json)). It checks ranking and metric
  code, not research quality. No held-out set exists, and no performance claim should be made from it.
