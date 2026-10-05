# Security

Do not publish vulnerabilities with secrets, private research/email, or student/applicant PII.
Notify the course team privately through the agreed course channel. No security inbox is configured.

Implemented foundations: startup config validation with field-only errors; safe request/error
serializers and credential-key redaction; allowlisted dynamic log metadata; untrusted external-text
labels; health-only endpoints/local stdio; loopback Compose and non-root app. No real-data tools exist.

Trust labels alone do not stop injection. Arbitrary strings in developer log messages can still leak:
use static messages and sanitizeLogFields; never log raw objects or put secrets in IDs.

Before real data/remote MCP, implement authenticated PI/project authorization, TLS, encrypted
tokens, least-privilege OAuth, separate migration/runtime DB rights, approved retention,
outbound URL restrictions, output validation, and single-use content-bound approval tests.
On disclosure, stop processing, revoke grants, preserve sanitized evidence, and notify privately.
See threat-model.md, data-governance.md, and failure-matrix.md under docs.
