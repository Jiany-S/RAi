# SciFact supplement execution — 2026-10-24

The protocol and membership were frozen at `b854e9300b107676d65d05dd17fa5f207fa32822` before scoring. Source `b854e9300b107676d65d05dd17fa5f207fa32822`, Node v24.21.0, manifest SHA-256 `18c45506b67d744d41ac373640ac8975d3f664f5426733924f15b635a80d7a53`, lockfile SHA-256 `9ec58465ba8da5fdedc4cd016cc1e89332711c1c00aefe946fd5ed31697c8628`. The export preserves its actual dirty-tree indicator (true); scientific files were checked byte-for-byte against the frozen commit.

All 32 scheduled query/baseline slots completed over the same 5,183-document corpus. No network or model requests ran during evaluation. Four of eight development and six of eight validation queries have annotated evidence; the other six queries remain in all-query denominators. No test/CV member or ScholarCatalyst final record was opened.

| Split       | Baseline |   k | nDCG (all 8) | Precision (all 8) | Recall (all 8) | nDCG (annotated-positive only) | Positive queries |
| ----------- | -------- | --: | -----------: | ----------------: | -------------: | -----------------------------: | ---------------: |
| development | keyword  |   5 |       0.3761 |            0.1500 |         0.5000 |                         0.7521 |                4 |
| development | keyword  |  10 |       0.3761 |            0.0750 |         0.5000 |                         0.7521 |                4 |
| development | bm25     |   5 |       0.4959 |            0.1500 |         0.5000 |                         0.9919 |                4 |
| development | bm25     |  10 |       0.4959 |            0.0750 |         0.5000 |                         0.9919 |                4 |
| validation  | keyword  |   5 |       0.7500 |            0.1500 |         0.7500 |                         1.0000 |                6 |
| validation  | keyword  |  10 |       0.7500 |            0.0750 |         0.7500 |                         1.0000 |                6 |
| validation  | bm25     |   5 |       0.7500 |            0.1500 |         0.7500 |                         1.0000 |                6 |
| validation  | bm25     |  10 |       0.7500 |            0.0750 |         0.7500 |                         1.0000 |                6 |

Per-case nDCG@5 (claim IDs identify upstream records; no text/judgments are redistributed):

| Split       | Claim | Annotated evidence papers | Keyword |   BM25 |
| ----------- | ----: | ------------------------: | ------: | -----: |
| development |   332 |                         1 |  1.0000 | 1.0000 |
| development |   483 |                         1 |  0.4307 | 1.0000 |
| development |  1033 |                         0 |  0.0000 | 0.0000 |
| development |   894 |                         0 |  0.0000 | 0.0000 |
| development |  1253 |                         0 |  0.0000 | 0.0000 |
| development |  1166 |                         0 |  0.0000 | 0.0000 |
| development |  1005 |                         3 |  0.9469 | 0.9675 |
| development |   371 |                         1 |  0.6309 | 1.0000 |
| validation  |   268 |                         0 |  0.0000 | 0.0000 |
| validation  |   852 |                         1 |  1.0000 | 1.0000 |
| validation  |   141 |                         1 |  1.0000 | 1.0000 |
| validation  |   130 |                         1 |  1.0000 | 1.0000 |
| validation  |  1389 |                         1 |  1.0000 | 1.0000 |
| validation  |  1262 |                         1 |  1.0000 | 1.0000 |
| validation  |  1199 |                         0 |  0.0000 | 0.0000 |
| validation  |  1273 |                         1 |  1.0000 | 1.0000 |

BM25 improves the development ranking here, while validation is tied. This eight-origin-per-split pilot cannot establish general relevance or inspiration quality. Unjudged papers are not established negatives; no-evidence annotation is not proof of absent relevant papers. Both supporting and refuting papers count as evidence retrieval relevance. Sparse labels, missing person/project identifiers and absent publication chronology are accepted limitations, not claimed guarantees. Scores remain separate from ScholarCatalyst inspiration retrieval and synthetic RAi-Lab collaborator fit.

The guard retained 356 train/development and 76 dev/validation claims after quarantining 165 crossing components and excluding unknown/ambiguous origins. Selected membership SHA-256: `800d3b70a742b7ed4e8cccd5c4ddf3d13a16ce1f2f40e761d8a7c516984885a8`. Frozen selection uses no ranking scores or evidence-density filter. Original licenses and raw pinned data remain local under ignored .tools storage; credit and reproduction commands are in [the supplement protocol](scifact-supplement.md). The full local report includes every case, all cutoffs, unjudged counts, denominator sizes and elapsed times. No post-validation tuning was performed.
