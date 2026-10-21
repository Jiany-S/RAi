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
the subject named by the separate, hash-verified review credential, displays the owned draft's exact text, hash, version and expiry,
then asks for APPROVE, REJECT or CANCEL. Optional `--edit path` reads bounded UTF-8, normalizes CRLF,
persists the edit and invalidates old proofs before displaying the edited text. Edits require pending,
unexpired state and the current profile version.

An explicit interactive decision issues a random proof and immediately consumes it. Piped approval
is refused. No proof-issuance HTTP endpoint/MCP tool, automated approval flag, raw-token output or
send capability exists. A TTY is a trusted operator boundary, not biometric evidence of a human;
protect local credentials and database/terminal access. Normal auth tokens cannot prove review.

### Review credential setup and migration

`pnpm auth:init` writes the server credential to `.env` (one `RAI_AUTH_TOKENS` entry and `RAI_MCP_TOKEN`) and splits the
review credential in two:

- `.env` gets `RAI_REVIEW_SUBJECT` and `RAI_REVIEW_TOKEN_SHA256`, the SHA-256 of the review token. Neither is secret;
  servers may see them, and an agent that reads `.env` cannot derive the token from the hash.
- A separate ignored, owner-only `.env.review` gets the secret `RAI_REVIEW_TOKEN`. Only `pnpm drafts:review` reads this
  file (the command merges it in memory; it is never loaded into a server or written to the environment).

`pnpm drafts:review` accepts the token only if all of these hold, and otherwise fails without printing any value:

- the token, the hash and the subject are all present (`REVIEW_CREDENTIAL_REQUIRED`);
- the token differs from `RAI_MCP_TOKEN` and from every token in `RAI_AUTH_TOKENS` (`REVIEW_CREDENTIAL_NOT_SEPARATE`);
- the SHA-256 of the token equals `RAI_REVIEW_TOKEN_SHA256`, compared in constant time (`REVIEW_CREDENTIAL_INVALID`);
- the subject is one of the configured local subjects (checked when configuration loads).

There is no fallback to the MCP token. `pnpm auth:init` refuses to overwrite existing credentials in either file.

The REST and MCP servers refuse to start (`REVIEW_CREDENTIAL_NOT_ALLOWED`) if `RAI_REVIEW_TOKEN` is present in their
environment. They start normally with the hash and subject present. The Compose app container does not read `.env.review`.

**Migrating an existing `.env`** that has `RAI_REVIEW_TOKEN` and a second `RAI_AUTH_TOKENS` entry for it (the earlier
layout). The servers exit with `REVIEW_CREDENTIAL_NOT_ALLOWED` until this is done:

```sh
pnpm auth:init --review-only
```

This generates a new review token into `.env.review`, writes its SHA-256 and the subject to `.env`, removes the old
`RAI_REVIEW_TOKEN` line and the `RAI_AUTH_TOKENS` entry that used it (other entries are kept), and prints no secret. It
refuses if `.env.review` already holds a token. The old review token stops working because it is no longer an accepted
credential. To migrate by hand instead, generate a token, put it in `.env.review` as `RAI_REVIEW_TOKEN`, put
`RAI_REVIEW_SUBJECT` and `RAI_REVIEW_TOKEN_SHA256` (the hex SHA-256 of that token) in `.env`, and delete the old line
and entry.

Setup and migration use Node's native dotenv parser, matching `node --env-file` and the review
CLI: exported, indented, quoted, multiline and duplicate declarations cannot bypass credential
checks. A declared review token, including an empty declaration, prevents review-only rotation.
Migration rewrites the effective parsed server values, dropping comments and normalizing layout;
unrelated values and other server credentials are preserved. Shadowed duplicate assignments are
not copied back. Every serialized value is checked with the same parser before any credential
file is written; an unrepresentable value fails without changing either file. Only run this
command as the trusted operator; the secret remains confined to `.env.review`.

**What this guards.** The review credential guards the operator command, not the database. The repository methods that
issue and consume proofs do not check which credential was used, so any process with `DATABASE_URL` can call them or
write the tables directly, and the REST and MCP servers must hold `DATABASE_URL` to work. Scoped database roles for
agent processes are the real fix and remain future work.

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
