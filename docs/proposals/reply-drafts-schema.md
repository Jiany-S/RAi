# Proposal: reply draft and human review tables

Status: **proposal for review by Jiany. No migration has been generated.**
Do not generate the migration until the migration number is confirmed and the email table from
issue #5 exists (`reply_drafts.email_id` needs it as a foreign key).

Covers issue #7. Related: ADR-0004, `src/domain/approvals/validate.ts` (the pure validator the
transaction will call), `workflowOutputs.draftReply` and `workflowInputs.reviewDraft`.

## Goals

- A draft is stored once as `pending_review` and never sent. Delivery stays `internal_only`.
- A human review proof is bound to owner, project, draft, project version and content hash, expires,
  and is consumed by exactly one decision. Only a hash of the token is stored.
- Replays, concurrent double-consumes and stale versions fail closed at the database as well as in code.

## `reply_drafts`

| Column            | Type          | Notes                                                                          |
| ----------------- | ------------- | ------------------------------------------------------------------------------ |
| `id`              | `uuid` PK     | Application-generated.                                                         |
| `owner_id`        | `uuid`        | NOT NULL. Every read and update filters by owner, as in `projects`.            |
| `project_id`      | `uuid`        | NOT NULL, FK to `projects(id)`.                                                |
| `email_id`        | `uuid`        | NOT NULL, FK to the emails table from #5 (`ON DELETE RESTRICT`). Name TBD.     |
| `project_version` | `integer`     | NOT NULL. Project version the draft was generated against.                     |
| `mode`            | `text`        | NOT NULL: `pretrained` or `offline_template`.                                  |
| `content`         | `text`        | NOT NULL. Untrusted draft text, at most 100000 characters (contract limit).    |
| `content_hash`    | `text`        | NOT NULL. Lowercase SHA-256 hex of `content`.                                  |
| `status`          | `text`        | NOT NULL: `pending_review`, `approved`, `rejected` or `expired`.               |
| `decision_id`     | `uuid`        | NULL until decided. UNIQUE. Replay key supplied by the reviewer.               |
| `decided_at`      | `timestamptz` | NULL until decided.                                                            |
| `usage`           | `jsonb`       | NOT NULL. Validated `usageSchema` (provider, model, retries, measured tokens). |
| `created_at`      | `timestamptz` | NOT NULL, default `now()`.                                                     |
| `expires_at`      | `timestamptz` | NOT NULL. `created_at` plus 24 h (`DRAFT_TTL_MS`, approved).                   |

Constraints:

- `CHECK (project_version > 0)`.
- `CHECK (mode IN ('pretrained', 'offline_template'))`.
- `CHECK (status IN ('pending_review', 'approved', 'rejected', 'expired'))`.
- `CHECK (content_hash ~ '^[a-f0-9]{64}$')`.
- `CHECK (expires_at > created_at)`.
- `CHECK (status IN ('pending_review', 'expired') OR (decision_id IS NOT NULL AND decided_at IS NOT NULL))`
  so an approved or rejected draft always records its decision. Whether a pending draft must also have both
  columns NULL is to be confirmed (see open question 3).
- `UNIQUE (decision_id)`.

Indexes:

- `(owner_id, project_id, created_at DESC, id)` for listing a project's drafts.
- `(owner_id, id)` for owner-scoped point lookups.
- `(email_id)` for the foreign key.
- Partial `(expires_at) WHERE status = 'pending_review'` for the expiry sweep.

## `human_review_proofs`

| Column            | Type          | Notes                                                                  |
| ----------------- | ------------- | ---------------------------------------------------------------------- |
| `id`              | `uuid` PK     | Application-generated.                                                 |
| `owner_id`        | `uuid`        | NOT NULL. Must equal the actor on review.                              |
| `project_id`      | `uuid`        | NOT NULL, FK to `projects(id)`.                                        |
| `draft_id`        | `uuid`        | NOT NULL, FK to `reply_drafts(id)`.                                    |
| `project_version` | `integer`     | NOT NULL. Version the reviewer saw.                                    |
| `content_hash`    | `text`        | NOT NULL. Hash of the exact draft text shown to the reviewer.          |
| `token_hash`      | `text`        | NOT NULL, UNIQUE. SHA-256 hex of the token. The token is never stored. |
| `created_at`      | `timestamptz` | NOT NULL, default `now()`.                                             |
| `expires_at`      | `timestamptz` | NOT NULL. `created_at` plus 15 min (`REVIEW_TOKEN_TTL_MS`, approved).  |
| `consumed_at`     | `timestamptz` | NULL until used.                                                       |
| `decision_id`     | `uuid`        | NULL until used. UNIQUE.                                               |

Constraints:

- `UNIQUE (token_hash)` and `UNIQUE (decision_id)`.
- `CHECK (project_version > 0)`.
- `CHECK (content_hash ~ '^[a-f0-9]{64}$')` and `CHECK (token_hash ~ '^[a-f0-9]{64}$')`.
- `CHECK (expires_at > created_at)`.
- `CHECK ((consumed_at IS NULL) = (decision_id IS NULL))`.
- Possibly a partial `UNIQUE (draft_id) WHERE consumed_at IS NULL` so a draft has at most one live proof
  (see open question 4).

Indexes: `token_hash` is covered by its unique constraint; `(draft_id)` for the foreign key.

## Transaction sketch for `reviewDraft`

1. Look up the proof by `token_hash` and owner; `SELECT ... FOR UPDATE` the proof and its draft.
2. Load the project (owner-filtered) and call
   `validateReview({ proof, draft, project, request, actor, now })` with an injected clock.
3. On `'ok'`: set `proof.consumed_at` and `proof.decision_id`, and `draft.status`, `decision_id` and
   `decided_at`, in the same transaction. Any `APPROVAL_*` result rolls back with no write.
4. A concurrent second consume blocks on the row lock, then sees the consumed proof and returns
   `APPROVAL_REPLAYED`. The `decision_id` unique constraints are the backstop if the lock is bypassed.

## Open questions

1. Migration number and ordering relative to #5's email table (Jiany).
2. Name and primary key of the email table from #5.
3. Whether `expired` is written by a sweep or derived at read time from `expires_at`.
4. One live proof per draft (partial unique index), or several, each single-use?
5. Should `reply_drafts.content` be kept indefinitely, or is a retention limit wanted for email-derived text?
