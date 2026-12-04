# Synthetic resume/list fixtures

These are local UI/contract fixtures, not account data, a successful import, live API evidence, or researcher decisions. Handles and UUIDs are synthetic and grant no authority.

- `review-list-current.json`, `review-list-empty.json`, `review-list-stale.json`: HTTP 200 success payloads.
- `review-list-changed.json`: HTTP 409, refresh the list.
- `review-list-unavailable.json`: HTTP 503, keep existing saved state and show retry/unavailable guidance.
- `review-list-tool-result.json`: the MCP structured result wrapper for the same success payload.

Jad can inject these into browser fetch/controller tests or the actual-component preview without starting Amir's server. Amir implements and tests the same schema using the real memory/PostgreSQL store and authorized MCP/HTTP adapters. Run strict owner/source checks on the server; a fixture is not authorization.
