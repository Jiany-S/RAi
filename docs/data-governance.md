# Data governance

Development fixtures and tests are synthetic. The current platform also accepts and persists
user-submitted project facts under a local authenticated owner. .env is ignored and contains
generated local credentials; its example has placeholders. No mailbox connection is implemented.

Authorized manual EML now persists only normalized private subject/body and digest-based provenance,
with owner-scoped identity and explicit owner/project/attestation/version/time associations. Sender
header fields, raw headers, HTML and attachments are not retained; addresses within subject/body may
remain. Demonstration/test data stays synthetic. See email-import.md for import scope and limitations.

Profile facts require source kind/reference/recordedAt and optional URL/location. These are
submitted provenance claims, not independently verified facts. Owner and project version are
server-controlled. Distinguish evidence/human facts/inference; explanations are not sources.
Make stale/conflicting facts visible. Do not build a research graph.

Before real data: institutional/PI consent, authenticated project access, minimal fields/context,
approved model-provider processing, encrypted/scoped tokens and TLS/storage encryption.
Keep unrelated email/student PII out. Sprint 1 EML ingestion must explicitly attest authorized:true.
Draft approval is internal only; RAi cannot send.
Retention durations/provider agreements are unresolved; do not collect real data until resolved.

Prefer synthetic/replayed evaluation. Consented de-identified datasets stay outside Git with
versioned manifests/hashes, restricted annotators, and identity-separated development/held-out splits.
Never put private inputs in logs/results/CI. Deletion covers content/caches/profiles/embeddings/drafts
and provider copies; retain only approved audit metadata. Define backup expiration and test deletion.
A recommendation or log is never permission to disclose or send.
