# Proposal: expose retrieval status on Radar output

- Author: Jadjnm (Radar, issue #6)
- Reviewer/decision: Jiany-S (shared contract owner)
- Status: Proposed

## Problem

`PaperProvider.search` returns `status: 'complete' | 'partial'` and warning codes
(`RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `OUTPUT_INVALID`, `PAGE_LIMIT`, `INVALID_RECORDS`,
`INCOMPLETE_METADATA`). [openalex.md](../openalex.md) requires Radar to handle partial results
deliberately rather than discard warnings, but `workflowOutputs.radar` has no field for them.
Today Radar keeps partial recommendations and the caller cannot tell retrieval was degraded.

## Proposed change (additive, `src/workflows/contracts.ts`)

```ts
radar: bound.extend({
  // ...existing fields unchanged...
  retrieval: z
    .strictObject({
      status: z.enum(['complete', 'partial']),
      warnings: z
        .array(
          z.enum([
            'INVALID_RECORDS',
            'INCOMPLETE_METADATA',
            'PAGE_LIMIT',
            'RATE_LIMITED',
            'PROVIDER_UNAVAILABLE',
            'OUTPUT_INVALID',
          ]),
        )
        .max(6),
    })
    .optional(),
}),
```

- Optional, so existing callers and tests stay valid; Radar always sets it.
- Warning codes are static constants (no provider text), so no new leak surface.
- REST/MCP output schemas derive from `workflowOutputs`, so both adapters pick it up automatically.
- Platform check (optional): `status === 'complete'` implies `warnings.length === 0`.

## Alternatives considered

1. **Refuse partial results** (throw the first warning code): simple, but discards usable,
   source-backed evidence that the OpenAlex provider deliberately preserves.
2. **Encode warnings in `explanation` text**: not machine-readable; mixes trusted status with
   untrusted text.

## Ask

Approve the additive field (or an alternative shape). After approval, Radar sets it from
`PaperSearchResult` and adds tests; no migration involved.
