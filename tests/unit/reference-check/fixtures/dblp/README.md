# Recorded public DBLP SPARQL results

Captured 2026-11-15 from `https://sparql.dblp.org/sparql` via sequential bounded
POSTs (10-second client, 5-second server query, 2 MiB), with at least 1.1 seconds
between capture requests. Request form fields: `query`, `timeout=5s`; Accept:
`application/sparql-results+json`. These `.srj` files preserve response bytes.
Queries are reproducible with the named source builder functions below.

| File               | Generated query                                            | Recorded HTTP 200 result                      |
| ------------------ | ---------------------------------------------------------- | --------------------------------------------- |
| title.srj          | `titleQuery('Heterogeneous Graph Transformer')`            | Two publication IDs (conference and preprint) |
| doi.srj            | `doiQuery('10.1145/3366423.3380027')`                      | One publication ID                            |
| missing.srj        | `doiQuery('10.1145/rai-nonexistent-reference-20261115')`   | Zero IDs                                      |
| metadata.srj       | `metadataQuery(['https://dblp.org/rec/conf/www/HuDWS20'])` | Four author rows                              |
| metadata-title.srj | `metadataQuery([...candidateIds(titleResponse)])`          | Eight rows for both selected IDs              |

SHA-256 of saved bytes:

```text
6e03c417f2a534186a0214ab3b91d3ba4e524e484743f4bf68fd9550b4cb273f  title.srj
a298d285f61f01855640a59a2b7f663ff17986a3456aecbcf3167dbaf35e3f53  doi.srj
38917c9b38028975684b58f61264e78190bca3601f7bfe9a1a2a45ca4f95ec24  missing.srj
52ffc97d451f464ddc85804ea5abf89b78ef6242ee05fcdafb28eb1adc9824c3  metadata.srj
5148f1d24033b0595e53c7a8fc26f332c78a9c869f04820d310f426333d9958c  metadata-title.srj
```

Initial broad optional-join probes reached their server timeout and returned
HTTP429 with an exception body. They are not empty results or successful captures;
diagnostics remain ignored in `.tools/`. The final bounded-ID expansion succeeds.
Error/rate/timeout and other mutated test envelopes are synthetic; tests never
replay a failure as a captured successful response or call the network.

Public historical bibliographic metadata only: no paper text, held-out sources or
labels, credentials, paid/model runs, sample changes or quality evaluation.
