# Proposal: expose retrieval status on Radar output

- Author: Jadjnm (Radar, issue #6)
- Reviewer/decision: Jiany-S (shared contract owner)
- Status: Implemented in the integration branch; Jiany's shared-contract review remains pending.

## Problem

`PaperProvider.search` returns `status: 'complete' | 'partial'` and warning codes
(`RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `OUTPUT_INVALID`, `PAGE_LIMIT`, `INVALID_RECORDS`,
`INCOMPLETE_METADATA`). [openalex.md](../openalex.md) requires Radar to handle partial results
deliberately rather than discard warnings, but `workflowOutputs.radar` has no field for them.
The earlier workflow kept partial recommendations without exposing degradation. The integration
change adds the field below and tests partial status through production REST and MCP composition.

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
- Implemented invariant: complete requires no warnings; partial requires at least one warning.
  Inconsistent provider status returns `OUTPUT_INVALID`.

## Alternatives considered

1. **Refuse partial results** (throw the first warning code): simple, but discards usable,
   source-backed evidence that the OpenAlex provider deliberately preserves.
2. **Encode warnings in `explanation` text**: not machine-readable; mixes trusted status with
   untrusted text.

## Ask

Review the additive field and implementation. Radar now sets it from `PaperSearchResult`; no
migration is involved. HTTP success with partial retrieval does not mean complete evidence.
