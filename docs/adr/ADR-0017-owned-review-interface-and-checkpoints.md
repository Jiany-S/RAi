# ADR-0017: authenticated review interface and saved checkpoints

Status: implemented locally under #150; deployment/actual-host acceptance is separate.

The existing owned source bridge lacked evidence, operator decisions and recoverable reports.
Reuse its snapshot/revision authority and the existing review engine. Add explicit evidence and
template configuration, a browser-session operator page, and a PostgreSQL report journal. Do not
expose the anonymous loopback panel or add backend model inference.

Model tools propose support and previews. Only authenticated browser routes call the operator
capability, with server-derived identity, CSRF and source-version checks. Persist accepted/rejected
decisions with their report; downloads remain proposals and source files remain immutable. Failed
storage is explicit and leaves recoverable, unsaved guidance. Checkpoint reads and deletion retain
the current owner/source lifecycle. Saved data does not rehydrate an engine or authorize an old edit.
Checkpoint v2 retains the owned source descriptor and every parser/intake/review warning, so saved
guidance remains interpretable after restart. For a current v2 checkpoint, the signed-in owner can
download the recorded accepted changes as a ZIP of proposed source copies after expiry or restart.
The download validates the exact snapshot and accepted previews against the original TeX and
rechecks browser authorization, the checkpoint and current snapshot before sending bytes. Legacy
v1 reports disclose missing extraction scope and are available as guidance only.

Tradeoffs: plain DOM assets avoid a frontend framework/build dependency; an authenticated review
link works when inline MCP Apps UI is unavailable. Active sessions remain bounded and process-local.
The initial public-index adapter inspects metadata/available abstracts only. Private source grants,
existing-citation support and primary-source chains are a separate #144 composition, not inferred
from co-located code. The new fifteen-tool hosted surface is versioned separately from the frozen
eight-tool evaluator and local thirteen-tool source extension.

Evidence: actual SDK/HTTP/browser-session/SQL fixture journey, owner/CSRF/stale tests, checkpoint
restart/deletion checks, failed-save and retrieval-revocation tests, and inert DOM rendering tests.
These fixtures supply neither actual user approval nor semantic quality evidence.

Actual-client follow-up exposed two deployment settings and an identity-selection defect. Preserve
the existing OAuth client/issuer and exact callback allowlist; the operator separately authorized
bounded rotating refresh rather than increasing access-token lifetime. An exact identifier record
must not be vetoed by an unlinked title-search manifestation. Preserve that alternative as a
limitation without asserting equivalence; retain blocking same-identifier/version conflict controls.
The failed native run is retained before fresh retesting. See the hosted journey and #150 for
live progress, not the synthetic tests as a substitute for actual acceptance.
