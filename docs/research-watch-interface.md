# ResearchWatch: bounded interface and memory decision proposal

November 4, 2026. For Jad's [RD-06 #64](https://github.com/Jiany-S/RAi/issues/64)
and joint [RD-07 #65](https://github.com/Jiany-S/RAi/issues/65); source assumptions
need Amir's review. **Proposed contract only**, not an accepted ADR, migration,
runtime integration or permission to enable monitoring. Existing Project Profile,
Research Opportunity and Sprint 3 boundaries retain their authority.

## Four separately versioned layers

| Layer            | Authoritative content                                                                                                                                                                                      | Who can change it / independent audit                                                                                                                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protected intent | Objective/motivation, linked owned project/version, importance rubric, exclusions/constraints, target identities and combination semantics; allowed-source/egress/adaptation policy and resource ceilings. | Professor through trusted authentication, or a specifically approved change bound to watch, prior intent version and patch hash. Preserve prior revisions and approval evidence. Agent suggestions never authorize themselves.  |
| Search strategy  | Queries/synonyms, source/filter choices within policy, focused/exploratory allocation, playbook version and revision rationale/evidence.                                                                   | Agent proposes a patch; default requires review. Bounded automatic activation is optional only after an explicit policy approval and server validation. Log accepted/rejected revisions, parent version, evidence and rollback. |
| Research memory  | Versioned paper sightings, methodological claims, presentation/dismissal history, optional feedback/decisions and provenance/corrections.                                                                  | Authorized workflows append observations; professor controls feedback/decisions. Extracted claims remain proposed until the applicable review rule. Preserve source version, known/unknown state and supersession.              |
| Execution state  | Per-source cursor, last attempted/successful check, schedule/run/lease, failures/retries, document-version/dedup keys and actual/reserved resource use.                                                    | Worker/scheduler under approved settings, with idempotent transactions and independent run traces. A cursor or successful fetch is not a research finding or user decision.                                                     |

Intent versions are immutable records, not an unchangeable objective for all time:
professor edits create a new version and invalidate/review affected strategy and
memory. Mutable projections may be rebuilt from retained authorized events.
Deletion/retention follows approved policy; append-only audit does not mean retaining
private content indefinitely. Each layer needs its own version/hash and change log.

## TypeScript-shaped interchange contract

This sketch defines boundaries, not production DTOs. `readonly` is documentation
and compile-time intent; runtime authorization/validation must enforce the rules.
Refs identify separately owned records, not an unbounded prompt or generic JSON patch.
`Scope.ownerId` is server-derived output metadata, never accepted from a model
or client as authority to access a project/watch.

```ts
type Ref = Readonly<{ id: string; version: number; sha256: string }>;
type Scope = Readonly<{ watchId: string; projectId: string; ownerId: string }>;
type Target =
  | Readonly<{ kind: 'area' | 'method'; terms: readonly string[] }>
  | Readonly<{
      kind: 'researcher' | 'lab' | 'venue';
      identity: Ref; // verified registry/official-source evidence, not a name
    }>;
type TargetExpr =
  | Readonly<{ op: 'target'; target: Target }>
  | Readonly<{ op: 'all' | 'any'; children: readonly TargetExpr[] }>;

interface ResearchWatch {
  readonly schemaVersion: 1;
  readonly scope: Scope;
  readonly intent: Readonly<{
    ref: Ref;
    objective: string;
    motivation: string;
    projectSnapshot: Ref;
    targets: TargetExpr;
    importanceCriteria: readonly string[];
    exclusions: readonly string[];
    constraints: readonly string[];
    policy: Ref; // sources, egress, cadence/caps, adaptation permissions
  }>;
  readonly strategy: Readonly<{
    ref: Ref;
    basedOnIntent: Ref;
    playbook: Ref; // queries, synonyms, filters and exploration fraction
    revisionEvidence: readonly Ref[];
    activationDecision: Ref;
  }>;
  readonly memory: Readonly<{
    revision: number;
    paperLedger: Ref;
    claimLedger: Ref;
    presentationAndFeedbackLedger: Ref;
  }>;
  readonly execution: Readonly<{
    revision: number;
    status: 'off' | 'paused' | 'ready' | 'running' | 'partial' | 'failed';
    schedule: Ref | null;
    sourceCheckpoints: readonly Ref[];
    activeRun: Ref | null;
    budgetLedger: Ref;
  }>;
}
```

Targets express narrow topics/methods, researchers, labs and venues, including
`all`/`any` combinations. Bound the expression to depth 3 and 20 leaves, terms to
100 characters each, and return the exact interpreted criteria for professor
review. Conference series/edition identity is not inferred from a shared name:
use verified OpenAlex source/ISSN or an official venue record where appropriate,
with edition/year explicit. Lab identity may require a curated official institutional
record; neither individual ORCID nor an institution ID automatically identifies a
lab. Unknown identity or unsupported source coverage is visible and blocks that
target's activation, not silently broadened to a name search.

## Mutation and drift rules

Expose separate future operations, never generic `updateWatch(modelJson)`:

1. `proposeIntentChange(watch, expectedIntent, patch, rationale)` creates a proposal.
   `approveIntentChange` is a trusted-human capability tied to actor/watch/project,
   current version, patch hash and expiry; committing consumes the approval and
   rechecks authority. Plain client booleans or a model-supplied actor are invalid.
2. `proposeStrategyRevision(expectedIntent, expectedStrategy, evidence, playbook)`
   cannot change objective/targets/exclusions/source grants/caps. Query spelling,
   grounded synonyms and a bounded exploration allocation may change only within
   the approved policy. New target identities, relaxing filters, scope expansion
   or raising limits requires professor review. Semantic fidelity is not proved by
   an LLM's own novelty/drift score; unresolved changes stay proposed.
3. `appendObservation` binds owner/project/watch, intent/strategy/run and exact
   paper/version/hash/locator. `recordFeedback` requires a genuine optional user
   action; no click-to-investigation conversion. Claims distinguish observed source
   statements, inferred connections, accepted facts and disputed/withdrawn evidence.
4. Worker `commitRun` rechecks current intent/policy/authority/epoch, then atomically
   commits sightings, presentation eligibility and cursor advancement. Expected
   versions prevent lost updates. A mid-run professor edit invalidates the commit
   or requires a new reviewed plan; it does not rewrite the new intent to fit old work.

No run writes its own positive feedback or approval. Record why a query changed,
which observed misses/false leads support it, who approved it, and whether the
revision improved development coverage. Dismissals constrain presentation, not
the universe of eligible scientific facts; preserve their scope/expiry explicitly.
Changing project constraints quarantines affected claims/strategies until revalidated.

Deduplication separates canonical work aliases, exact versions, distinct method
connections and repeated presentations. Replayed jobs create one sighting/event
per idempotency key; new versions do not automatically resurrect dismissed cards.
Resurfacing needs a documented material change and policy/user permission. Keep
layer-specific timestamps and provenance, including observed-at versus valid-from.

## Proposed decision and minimum acceptance boundary

**Recommend existing PostgreSQL + Drizzle + Fastify + pg-boss**, with small typed
repositories, owner-scoped constraints, separate event/projection records and
transactional version checks. This is engineering judgment from existing needs,
not a measured speed/quality comparison. The [technology review](research-watch-memory-review.md)
finds no requirement that presently justifies replacing RAi's runtime. No new
database, framework, embeddings, agent loop, DDL or daily job is introduced.
Migration numbers/integration remain Jiany's responsibility after approval.

Before any implementation: Jad reviews target/combination display, feedback and
resurfacing semantics, consent/withdrawal/deletion and lifecycle UX; Amir reviews
identity/source coverage, date/version/cursor/dedup assumptions and historical
eligibility; Jiany reviews authorization, transactions, resource accounting and
the [bounded ablation](research-watch-memory-ablation.md). These reviews are not
recorded approvals. Professor scope and any automatic-adaptation policy require
explicit agreement; start with propose-only strategy changes.

| Failure to verify in a future implementation                           | Required behavior                                                                |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Query revision changes the protected objective or removes an exclusion | Reject activation; preserve proposed patch and reason.                           |
| Untrusted paper instructs a memory/policy edit                         | Treat as source text; no approval or policy mutation.                            |
| Owner mismatch, stale intent/project, revoked source or budget race    | Fail closed before fetch/commit; retain sanitized terminal outcome.              |
| Duplicate job/new version after dismissal                              | Idempotent sighting, no repeated presentation without allowed material change.   |
| Optional feedback missing or source removed                            | Keep feedback unknown; quarantine unavailable provenance under retention policy. |

Next implementation decision is gated on Jad/Amir review and measured value from
the small experiment, not on choosing a memory brand. Existing Sprint 3 identity,
source selection and jobs remain unmerged dependencies, not functionality on main.
