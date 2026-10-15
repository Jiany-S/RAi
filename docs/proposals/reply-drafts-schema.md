# Reply draft and human review schema decision

Status: implemented in additive migration `0003_draft_review.sql` on the integration branch;
Jiany's migration/contract review remains pending. This follows EML migration 0002 from PR #14.
The original proposal is resolved in code as follows; this document does not imply approval.

- `reply_drafts` stores owned project/email association, generating version, mode, exact content/hash,
  validated usage, creation/expiry, pending/approved/rejected state and decision metadata.
- Composite foreign key `(owner_id, project_id, email_id)` references `project_emails`, preventing
  foreign-owner or unrelated-project source associations. Proofs similarly reference owned drafts.
- Content is bounded to 8,000 characters (the actual generator bound), with SHA-256 hex checks.
- Expiry is derived from timestamps; no expired sweep state or background job is required.
- Pending rows require null decision fields; decided rows require both decision ID and time.
- Replay keys are unique per owner on both tables, covering cross-draft concurrent decision reuse.
- `human_review_proofs` uses token hash as primary key; raw tokens never persist. It records
  owner/project/draft/version/content bindings, expiry and paired consumption/decision fields.
- One unconsumed proof per draft is maintained by invalidating prior proofs under the draft update
  lock before issuance. Edits invalidate proofs through the same lock. Consumption is atomic with
  the decision and uses consistent project -> draft -> proof locking.
- Draft validity is 24 hours; proof validity is at most 15 minutes, capped by draft expiry. Approval
  expiry is not deletion. Retention/deletion policy remains unresolved before real data.

See [workflow review](../workflow-review.md), `src/db/schema/drafts.ts` and
`src/db/repositories/drafts.ts` for the implementation. Migration 0003 must merge/apply after 0002.
Teammates must coordinate further migration numbering before merge.
