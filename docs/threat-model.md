# Lightweight threat model

## Assets

Unpublished research; PI/student email content; applicant/student PII; OAuth access/refresh tokens;
collaborator communications/contact history; API/model secrets and billing; Project Profile
facts/provenance; approval/run records.

## Trust boundaries

| Boundary                       | Risks                                          | Controls required                                                           |
| ------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------- |
| ChatGPT/MCP client → RAi       | Spoofing, broad tools, client injection        | Local health-only stdio now; future identity/project authorization          |
| University mail provider → RAi | Malicious email/attachments, OAuth faults      | Least privilege, provider abstraction, token vault, limits/untrusted labels |
| Academic APIs → RAi            | Poisoned abstracts, ambiguity, rate limits     | Sources, identity validation, deadlines/bounded retries                     |
| RAi ↔ model providers          | Private-data disclosure, invalid output, spend | Approved/minimal context, egress controls, schema validation/budgets        |
| RAi ↔ database                 | Unauthorized reads, injection, replay/leaks    | Parameterized ORM; scoped roles/encryption/transactional approval           |
| Human → consequential action   | Wrong actor, stale content, replay             | Authenticated content-bound single-use approval                             |

Retrieval is not trust. Source/model/client instructions cannot expand tools, grant permissions,
or stand in for human approval.

## State and abuse cases

Implemented: no sensitive tools/endpoints, validated config, private request/errors omitted,
allowlisted metadata, untrusted text convention, loopback Compose/non-root app.
Missing: PI/project auth, production TLS, token vault, DB access policy.
Trust labels alone do not stop injection; arbitrary custom log strings may leak.

Future tests: forged identity/project; email/abstract exfiltration; model action fields; same-name
collision; malicious URL/SSRF; token leak; duplicate jobs; approval replay.
Validate outbound destinations before fetch tools; never execute external code/shell/HTML instructions.
Use separate runtime/migration roles and rotated scoped credentials.

Review on each connector/transport/data/effect change. On disclosure, stop processing, revoke
credentials, preserve sanitized evidence, notify privately, and add a regression/failure row.
