# Data governance

The [Sprint 3 integration](s3-delivery-integration.md) defaults source collection to
off. Its database deletion covers selected content and dependent memory/sync records;
project deletion preserves documents still selected by another owned project. This
does not erase provider or backup copies. Queue transport/dead-letter metadata has
a 24-hour TTL; application-record and backup retention still require an approved
policy. Passing synthetic tests does not authorize private-source collection.

Scout's development run store has a 90-day local retention window, owner-scoped read/export,
explicit cascade deletion and bounded owner-scoped expiry cleanup. Its step projection excludes
raw prompts, model rationale, private profile/email bodies and raw exception text. Source and
content hashes identify records; they are not anonymization. Presentation is explicitly asserted,
feedback is not truth, and verified outcomes require a separate trusted verifier path. Use
synthetic fixtures until real-data consent/provider/backup-retention requirements are resolved;
this policy does not clear real research data or erase external backups/provider copies.
See [Scout platform](scout-platform.md).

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
Draft text, mode, usage, hashes, timestamps and internal decisions persist in PostgreSQL. Proofs store
only token hashes with owner/project/version/content bindings and consumption timestamps. Raw tokens
exist only in the terminal process memory. Edits invalidate unconsumed proofs; expiry is enforced on
every decision, without a background deletion job. Existing records are retained until an approved
retention/deletion policy is implemented. The 24-hour draft TTL limits approval, not storage retention.
Retention durations/provider agreements are unresolved; do not collect real data until resolved.

Prefer synthetic/replayed evaluation. Consented de-identified datasets stay outside Git with
versioned manifests/hashes, restricted annotators, and identity-separated development/held-out splits.
Never put private inputs in logs/results/CI. Deletion covers content/caches/profiles/embeddings/drafts
and provider copies; retain only approved audit metadata. Define backup expiration and test deletion.
A recommendation or log is never permission to disclose or send.
