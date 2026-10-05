# Data governance

Current data is synthetic fixtures/infrastructure probes only. .env is ignored; its example has
placeholders. No inbox/private research/PII/provider-token ingestion is authorized by this setup.

Future profiles need source/location, provenance, verification time, project scope, confidence
or PI confirmation. Distinguish evidence/human facts/inference; explanations are not sources.
Make stale/conflicting facts visible. Do not build a research graph.

Before real data: institutional/PI consent, authenticated project access, minimal fields/context,
approved model-provider processing, encrypted/scoped tokens and TLS/storage encryption.
Keep unrelated email/student PII out. Sending needs explicit reviewed approval.
Retention durations/provider agreements are unresolved; do not collect real data until resolved.

Prefer synthetic/replayed evaluation. Consented de-identified datasets stay outside Git with
versioned manifests/hashes, restricted annotators, and identity-separated development/held-out splits.
Never put private inputs in logs/results/CI. Deletion covers content/caches/profiles/embeddings/drafts
and provider copies; retain only approved audit metadata. Define backup expiration and test deletion.
A recommendation or log is never permission to disclose or send.
