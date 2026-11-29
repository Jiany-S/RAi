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
guidance remains interpretable after restart. Legacy v1 reports disclose missing extraction scope.

Tradeoffs: plain DOM assets avoid a frontend framework/build dependency; an authenticated review
link works when inline MCP Apps UI is unavailable. Active sessions remain bounded and process-local.
The initial public-index adapter inspects metadata/available abstracts only. Private source grants,
existing-citation support and primary-source chains are a separate #144 composition, not inferred
from co-located code. The new fifteen-tool hosted surface is versioned separately from the frozen
eight-tool evaluator and local thirteen-tool source extension.

Evidence: actual SDK/HTTP/browser-session/SQL fixture journey, owner/CSRF/stale tests, checkpoint
restart/deletion checks, failed-save and retrieval-revocation tests, and inert DOM rendering tests.
These fixtures supply neither actual user approval nor semantic quality evidence.
