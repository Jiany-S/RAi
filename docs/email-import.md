# Authorized manual EML imports

Issue #5, Amir Bou Ghanem. AI-assisted implementation with Codex; human review is pending.
No mailbox OAuth, sending, model call, attachment extraction or background worker is installed.

## Invoke and authorize

After the README setup, migration and build, start REST and run `pnpm demo:email` in another terminal.
It creates a synthetic project, imports evals/fixtures/eml/research.eml over REST, reimports through
the compiled MCP stdio server, and rejects missing authorization. Output omits headers/body/addresses.
It requires no paid credentials. The fixture is synthetic; it does not demonstrate a real mailbox.

REST: POST /v1/projects/:projectId/emails/import with the authenticated credential and
`{ "authorized": true, "eml": "raw message string" }`. MCP: rai_email_import with the same fields plus
projectId. Both use the same production composition, core service and PostgreSQL repository. There
is no production memory fallback. Missing/false authorization gives INVALID_INPUT; foreign/absent
projects both give PROJECT_NOT_FOUND. Caller-supplied owner IDs are rejected.

authorized:true is an explicit caller attestation that this message may be imported into this project,
not independent proof of third-party consent or a cryptographic human approval token. Text inside the
message cannot supply it, change actor/project, authorize tools or approve drafts. Each project/email
link records authenticated owner, project, profile version, authorized=true and server timestamp.
The core importer rechecks the owned project even when called directly; persistence checks owner/version
again under a PostgreSQL shared row lock. Transaction cancellation checks prevent new writes where
possible; a write already committed before cancellation is not undone.

## Supported import profile

MailParser 3.9.38 decodes MIME/headers after strict bounded preflight. Its HTML is not sanitized, so
we discard HTML, disable HTML-to-text/linkification/embedded image conversion, and never render or
fetch source resources. See [MailParser documentation](https://nodemailer.com/extras/mailparser).

- Maximum input: 256,000 UTF-8 bytes, plus existing shared string/HTTP limits.
- Headers: 16,384 characters, at most 100 physical lines, 998 bytes per line. Validate folding and
  UTF-8/ASCII RFC 2047 B/Q words. Reject duplicate headers except Received and malformed encoded words.
  Encoded header words cannot introduce CR/LF. Decoded body lines may use valid CRLF, but not bare CR.
- Require nonempty Subject, one syntactically valid From address and nonempty plain text. Optional
  Message-ID/Date must be valid when supplied. Sender is a source claim; no DKIM/SPF verification.
- Accept text/plain or nonnested multipart/alternative with one plain-text part and at most one HTML
  part. Preamble/epilogue must be empty; boundaries at most 70 characters.
- Accept UTF-8/ASCII with 7bit/8bit, canonical base64 and valid quoted-printable. Reject other
  charsets/encodings, malformed sequences, control/binary/replacement characters, nested messages,
  attachments, Content-Disposition/Content-ID and HTML-only messages.
- Subject at most 4,096 characters, body at most 100,000. Normalize CRLF and trim outer whitespace
  without rewriting inner content. Fields retain trust:untrusted.

This is a restricted EML importer, not arbitrary mailbox MIME compatibility. Rejected input returns
only INVALID_INPUT; parser messages and raw data never enter logs.

## Identity and persistence

contentHash is SHA-256 of JSON `[normalized subject, normalized plain-text body]`. Identity is SHA-256
of JSON `[parsed sender with lowercase domain, Message-ID or null, contentHash]`. Preserve sender local-part
case rather than assuming an unverified mailbox is case-insensitive. Raw source headers,
sender-address fields, HTML and attachment data are not persisted. Addresses within subject/body
remain part of the authorized private text. Changed content with a reused Message-ID is
distinct. Different MIME transfer encodings/line endings decoding identically dedupe. Different
senders/Message-IDs remain distinct; removing a supplied Message-ID changes identity. Missing
Message-ID falls back to sender+content. Do not infer delivery authentication from these digests.

Migration 0002 adds imported_emails (unique owner+identity digest) and project_emails (explicit owned
associations). Composite foreign keys prevent cross-owner associations; the supporting unique indexes
precede the foreign keys in SQL. Existing migrations remain unchanged. Concurrent imports use INSERT
ON CONFLICT and an owner-scoped read in one transaction: one creates the message, others return
duplicate=true and the same ID/provenance. SQL predicates are owner-scoped.

A second owned project needs an explicit authorized reimport to create its association; this returns
the existing owner message with duplicate=true. Another owner creates an independent ID and never sees
the first owner's duplicate state. Sources use stable eml:identityDigest, kind eml and original server
import timestamp. Association timestamp/profile version describe its first authorization. Triage is
recomputed against the current profile, not silently mapped to other projects.

EmailRepository implements the shared EmailLookup.getOwned(ownerId, projectId, emailId) interface
used by Jad's drafting code, preserving owner/project isolation without an adapter.
Email text remains private plaintext in the configured local PostgreSQL store; encryption/retention
UI is not implemented. No inbox client or email-sending operation exists.

## Deterministic triage

academic-keywords-v1 uses lowercase Unicode letter/number tokens, exact matching, no stemming. Keep
tokens of 3–100 characters and drop the fixed common-word set in triage.ts. Category precedence:
opportunity (scholarship/fellowship/grant/funding/internship), administrative (invoice/registration/
enrollment/tuition/committee/administration), research (research/paper/manuscript/experiment/dataset/
publication/reviewer/microscopy), otherwise other. Match subject/body; cite exact field/term signals.

Priority high uses subject urgent/deadline/overdue or declared high-priority headers; otherwise declared
low gives low, then normal. These are unverified signals, not policy. Body instructions cannot set
priority/authorization. Arbitrary subject words can affect lexical classification; no semantic
injection-proofness or measured quality claim is made.

Project match intersects email terms with title/aims/methods/keywords/context in that fixed order.
Signals identify field/index, sorted terms (at most 10) and fact provenance where available; at most
20 signals. Title has a field/index but no invented source. No shared terms gives matched=false.
This is transparent lexical matching, not a relevance score or Jad's Radar baseline.

Shared importEmail output adds required projectMatch `{matched, signals}`; usage.provider gains
deterministic_eml. Email DTO is unchanged. No model inference occurs, so model tokens/cost are zero.
Jiany should review the additive contract/composition/sequential migration; Jad can consume the email
DTO and scoped repository. Radar and draft helpers have merged, but production Radar/draft/review
bindings and draft/review persistence remain uninstalled and return WORKFLOW_UNAVAILABLE.
This branch was refreshed onto main 413fb19 on 2026-10-15, including the merged cancellation fix #11.

## Validation

See [email-validation.md](email-validation.md) for acceptance evidence and executed commands.
Synthetic fixtures/tests are not expert annotations or held-out quality evaluation.
