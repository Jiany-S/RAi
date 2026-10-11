# Lightweight threat model

## Assets

Unpublished research; PI/student email content; applicant/student PII; OAuth access/refresh tokens;
collaborator communications/contact history; API/model secrets and billing; Project Profile
facts/provenance; approval/run records.

## Trust boundaries

| Boundary                       | Risks                                          | Controls required                                                           |
| ------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------- |
| ChatGPT/MCP client → RAi       | Spoofing, broad tools, client injection        | Fixed local launch identity; per-call owned project checks; strict DTOs     |
| University mail provider → RAi | Malicious email/attachments, OAuth faults      | Least privilege, provider abstraction, token vault, limits/untrusted labels |
| Academic APIs → RAi            | Poisoned abstracts, ambiguity, rate limits     | Sources, identity validation, deadlines/bounded retries                     |
| RAi ↔ model providers          | Private-data disclosure, invalid output, spend | Approved/minimal context, egress controls, schema validation/budgets        |
| RAi ↔ database                 | Unauthorized reads, injection, replay/leaks    | Parameterized ORM; scoped roles/encryption/transactional approval           |
| Human → consequential action   | Wrong actor, stale content, replay             | Authenticated content-bound single-use approval                             |

Retrieval is not trust. Source/model/client instructions cannot expand tools, grant permissions,
or stand in for human approval.

## State and abuse cases

Implemented: local per-user project authorization, owner-scoped parameterized SQL, atomic version
updates, strict DTOs, bounded dispatch/cancellation, sanitized provider errors/output validation,
private request/errors omitted, allowlisted metadata, untrusted text and loopback Compose/non-root app.
Authorized manual EML now checks core owner/project/attestation and byte/MIME limits, discards HTML,
rejects attachments and persists only untrusted subject/body with digested source identity. Composite
foreign keys and unique owner/identity constraints enforce association isolation and import races.
No EML content grants capabilities or supplies consent. The caller's authorized:true is an attestation,
not independent third-party consent evidence. New tests cover injection, no fetch, private logging
and real PostgreSQL import persistence. Sender headers are not authenticated by DKIM/SPF.
Missing: institutional auth, production TLS, token vault, DB access policy and Radar/draft/review bindings.
Normal client/model credentials never establish human review. A human proof must be issued separately,
bound to actor/project/draft/version/hash/expiry and consumed transactionally by Jad's implementation.
Generic adapters and post-run version checks do not prove transactional approval replay protection.
Trust labels alone do not stop injection; arbitrary custom log strings may leak.

Platform tests exercise forged identity/project, no-send capability, untrusted source text,
malformed provider output, private logging and timeouts using labeled doubles.
Future connector/model tests: email exfiltration, model action fields, same-name
collision; malicious URL/SSRF; token leak; duplicate jobs; approval replay.
Validate outbound destinations before fetch tools; never execute external code/shell/HTML instructions.
Use separate runtime/migration roles and rotated scoped credentials.

Review on each connector/transport/data/effect change. On disclosure, stop processing, revoke
credentials, preserve sanitized evidence, notify privately, and add a regression/failure row.
