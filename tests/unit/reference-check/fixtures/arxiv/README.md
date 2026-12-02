# Public arXiv Atom captures

Captured on 2026-11-15 with bounded sequential curl requests (2 MiB, 25 seconds),
with at least three seconds between requests. Files are the unchanged response
bytes; successful headers and failed-probe notes remain in ignored `.tools/`. Public metadata
only: no paper source/PDF, held-out inputs or labels, keys or paid inference.

| File        | GET query on `https://export.arxiv.org/api/query`                                    | Result                             |
| ----------- | ------------------------------------------------------------------------------------ | ---------------------------------- |
| id.atom     | `id_list=1706.03762v1` (default paging)                                              | HTTP 200, one modern ID/version    |
| search.atom | `search_query=ti:"Attention Is All You Need" AND au:"Vaswani"&start=0&max_results=5` | HTTP 200, one candidate            |
| empty.atom  | `id_list=1511.99999&max_results=1`                                                   | HTTP 200, zero entries             |
| legacy.atom | `id_list=cs/9901002v1&max_results=1`                                                 | HTTP 200, one old-style ID/version |

The connector pins ID paging to one result and groups author clauses in
parentheses. The ID/search captures above have equivalent retrieval semantics,
but their feed query/paging strings are not fabricated to match those requests.
An earlier separate `hep-th/9901001v1` probe returned HTTP 500; it is not a
successful/empty-result fixture. Tests generate clearly synthetic faults and
XML variants from the captured/handwritten envelopes and make no network call.

SHA-256 of exact saved bytes:

```text
56741921682c63507cb2f1cf3dace56f8aaf75dec4bed6ff9c5f9d4eda4edbee  id.atom
3b946e51c42b961d7cb2e284151abaa8b4a4201f219e9427443e4ae668b07dfa  search.atom
252218680c1307ec3e7dbe4092f9141cc980fe80b7408e605ef5994319386064  empty.atom
b04a12540640c4121ce0fdc4d4641e62b09800674b7c5e2185345120d1aa6584  legacy.atom
```

The feed's `updated` is provider metadata. These observations establish provider
shape/mapping engineering evidence, not match accuracy, version-history
completeness, absence-based fabrication labels or benchmark/model quality.
