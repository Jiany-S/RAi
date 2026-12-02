# Generic reviewer with source tools

Perform the shared manuscript-review task using the actual supplied MCP catalog and operator
relay. The operator already opened exactly this draft and returns the bootstrap handle. Reason
from the actual tool results. Use the tool schemas and their descriptions; select claims, sources
and queries yourself. No evaluator will choose a relevant passage or correct your decisions.

Return either the common final-review object or:

    {
      "kind": "tool-requests",
      "requests": [
        {"name": "an allowed actual tool name", "arguments": {}}
      ]
    }

Use at most six requests per response. Each request must use literal IDs already returned,
not an ID expected from another request in that same batch. Calls are dispatched in order
without automatic retries. Reopening a draft, foreign sessions, source registration, file paths,
URLs and human-decision actions are unavailable. Invalid requests consume their response budget.
Copy the current sessionId/revision. Use actual reported host/model labels for attribution;
these labels do not establish verified identity or approval.

Record an assessment for every issued paragraph. Read source evidence before deciding support.
This source profile permits up to twenty paragraphs per batch; use maxParagraphs 20 and
maxBytes 40000 for the sweep, subject to the actual returned bounds. Never shorten a paragraph
to force it into a batch. The assessment tool has no deferred state: empty findings means an
assessed paragraph with no gap finding. If you cannot assess it, leave it unassessed and report
the paragraph as deferred in your final review rather than using empty findings as a placeholder.
Request both gap and cited reports and the relevant exports within the same call ceiling.
Final review must distinguish proposed problems, supported checks and unresolved decisions.
Do not report a successful preview/export merely because you intended to call its tool.
