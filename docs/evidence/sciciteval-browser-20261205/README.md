# Recorded 59-pair ChatGPT passage comparison

See [the report](../../citation-review-sciciteval-browser-results.md) for results and limitations.
This public export contains 118 counted first replies and two excluded first replies from the
three included batches. The later 11-case extension is excluded entirely. Evaluator gold must
remain inaccessible to a model during any new inference run.

From a clean repository checkout, with Python 3.10+ and no network, Node packages, credentials,
ChatGPT login or inference:

```sh
python scripts/replay-sciciteval-browser.py
python scripts/replay-sciciteval-browser.py --bootstrap
python docs/evidence/sciciteval-browser-20261205/archive/original30/scorer_test.py
```

The first command verifies archive bytes, the three original pre-inference manifests, all input
and response hashes, the scorer pin, selected paired denominators and sanitized capture receipts;
then recomputes all per-batch and combined metrics against `expected.json`. Expected output is
59 pairs/42 paper families, native 48/59, RAi 47/59; both detect 28/30 labelled errors. The second
also reproduces the 10,000 paper-family bootstrap draws with seed 6205. The third runs 23
synthetic scorer failure/boundary fixtures. Rescoring does not invoke or reproduce new inference.

`archive/` preserves exact bytes, including whitespace and original freeze-time status text.
Its child Git attributes and the root Prettier exclusion prevent CRLF conversion or formatting
from invalidating those historical pins. The manifests retain the originally planned 30/15/15
cases; `index.json` explicitly excludes extension15/case07 in both arms. Archive first-reply
files for that pair remain for denominator/exclusion auditing. No retry is scored.

`capture-receipts.json` is a deliberately sanitized export, not the original browser telemetry.
It omits chat URLs and unrelated account UI while retaining original private-capture SHA-256
values, observed settings, capture representation, timestamps and response hashes.
`provenance.json` discloses the sequential selection, later reporting-cutoff decision, unknown
model/backend revision and actual usage. `ATTRIBUTION.md` and `QASA-LICENSE` retain dataset credit.
Public task prompts, passages and raw replies have not been redacted or reflowed. Index hashes
detect changed bytes; they are integrity checks, not a trusted timestamp or semantic validation.
