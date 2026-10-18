# Persisted drafts and internal review

Production composition binds Radar, EML import, draft generation and review to REST and local MCP.
It uses PostgreSQL, with no production memory fallback. Migration 0003 depends on EML migration 0002
from PR #14, reviewed and merged by Jiany at 0de33aa. Apply them in order with `pnpm db:migrate`.
Migration 0003 and shared integration contracts were reviewed and merged in PR #15.

## Generation and configuration

Draft generation requires an owned project/email association and the current profile version.
Persistence rechecks those conditions under a project share lock. Each draft records exact content,
SHA-256 hash, email, version, mode, validated usage, timestamps and pending status. Content is bounded
to 8,000 characters, rejects terminal/bidirectional format controls and remains untrusted data.

- `offline_template` is a deterministic local template, explicitly labeled, with zero model tokens/cost.
- `pretrained` requires `BEDROCK_DRAFT_MODEL_ID`, an AWS region (configured or standard AWS chain),
  approved IAM credentials and model access. Missing configuration or failure returns an error; it
  never substitutes a template. The SDK makes one attempt per workflow retry; the bounded workflow
  loop owns retries. Measured tokens persist; unknown cost stays absent. Do not commit AWS keys.
- `OPENALEX_API_KEY` is optional for limited anonymous live retrieval. Live and fixture Radar never
  substitute for one another. Partial status/warnings survive both output adapters.

Compose forwards optional model ID, AWS region and OpenAlex key. It does not provision IAM or embed
AWS secrets. Configuration tests do not imply paid model execution.

## Trusted human boundary

Run `pnpm drafts:review <project-id> <draft-id>` in an authenticated local operator terminal. It uses
the subject selected by `RAI_REVIEW_TOKEN`, a credential separate from `RAI_MCP_TOKEN`, displays the owned draft's exact text, hash, version and expiry,
then asks for APPROVE, REJECT or CANCEL. Optional `--edit path` reads bounded UTF-8, normalizes CRLF,
persists the edit and invalidates old proofs before displaying the edited text. Edits require pending,
unexpired state and the current profile version.

An explicit interactive decision issues a random proof and immediately consumes it. Piped approval
is refused. No proof-issuance HTTP endpoint/MCP tool, automated approval flag, raw-token output or
send capability exists. A TTY is a trusted operator boundary, not biometric evidence of a human;
protect local credentials and database/terminal access. Normal auth tokens cannot prove review.

`RAI_REVIEW_TOKEN` must be an entry in `RAI_AUTH_TOKENS` for the same subject but a different value
from `RAI_MCP_TOKEN`. The command fails with `REVIEW_CREDENTIAL_REQUIRED` if it is missing and
`REVIEW_CREDENTIAL_NOT_SEPARATE` if it equals the MCP token; it never falls back to the MCP token and
never prints the value. Do not put it in any `.env` or environment given to agent, MCP or REST
processes. `pnpm auth:init` creates both tokens in a protected local bootstrap `.env`; that combined
file is operator-owned and must not be exposed to an agent. Give the agent only its selected token,
corresponding `RAI_AUTH_TOKENS` entry, database URL and required settings; omit both the review token
and its auth-map entry. All three demos enforce this allowlist for their MCP child and never reload
`.env` there. Direct MCP launches must use the same operator-managed environment separation.
The bootstrap is not a production vault or protection against local filesystem/database access.
For an existing `.env`, add a second
`RAI_AUTH_TOKENS` entry for your subject by hand and set `RAI_REVIEW_TOKEN` to it.

Terminal text is rejected if it contains C0 or C1 control characters (including CSI U+009B and NEL
U+0085), DEL, directional or zero-width marks (U+200B-U+200F, U+061C), line/paragraph separators,
bidi embeddings/overrides/isolates or a byte order mark. Tab and newline are allowed.

Proofs bind owner/project/draft/version/exact content hash. Only token hashes persist. Draft validity
is 24 hours; proofs last at most 15 minutes and never outlive drafts. Reissuance invalidates earlier
unconsumed proofs under the draft lock. Expiry is enforced at use, without a sweep or deletion job.

## Atomic decision

Mutations lock project (share), draft (update), then proof (update), as applicable. Review validates
bindings, current version/hash, expiry, pending state and unused proof, then consumes the proof and
records the decision in one transaction. Failure rolls back both. Concurrent reuse returns
`APPROVAL_REPLAYED`; owner/decision unique constraints also reject cross-draft decision-ID races.
Decisions are final; regeneration creates a new draft. Output stays `delivery: internal_only`, with
provider `internal_review` and zero model tokens/cost.

A timeout or lost response may follow a commit; inspect persisted state before retrying. Consumed
tokens never authorize another decision. Profile updates invalidate outstanding drafts/proofs.
Approval TTL limits decision validity, not storage retention. Retention/deletion remains unresolved.

## Demonstration and limits

`pnpm demo:workflows` runs actual HTTP plus compiled MCP with synthetic inputs and explicit offline
modes, then stops for manual review. `--live` adds separately labeled real OpenAlex retrieval using
the public synthetic project. Neither command calls a model or simulates a person. Integration tests
explicitly simulate a trusted human fixture to validate transactions; this is engineering evidence.

No dashboard/browser UI is added. Terminal output and reproducible commands cover this surface.
Expert-labeled triage/Radar quality, real-model quality, institutional permissions, retention/deletion
and production auth/TLS remain separate pending work.
