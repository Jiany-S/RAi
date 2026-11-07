# Rubric map

Current evidence is consolidated in the [Sprint 2 closeout](sprint-2-closeout.md).
Engineering checks, controlled synthetic judgments and real-paper retrieval scores
support different claims. None establishes earned credit, production security or
independent expert usefulness by itself.

| Grading area                       | Repository evidence now                                                                                                                                                                                                                 | Remaining evidence                                                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Idea/problem/agentic justification | [Charter](project-charter.md), [ADR-0008](adr/ADR-0008-primary-agentic-workflow.md), bounded evidence-dependent Scout                                                                                                                   | Independent PI scenarios and measured benefit from adaptive investigation                                                  |
| Agent performance/evaluation       | [Frozen RAi-Lab protocol](rai-lab-protocol.md), deterministic/single-pass/adaptive development replays, guarded identity/source/fit scoring; separate [paper pilot](paper-benchmark.md) and [SciFact supplement](scifact-supplement.md) | Real-model Scout comparisons, independent expert labels and larger samples; embedding/Jev/cascade remain future candidates |
| AgentOps/observability             | [Scout usage and durable records](scout-platform.md), attempt/step/terminal accounting, bounded budgets, explicit unknown usage and safe hashes                                                                                         | Measured real-model latency/token/cost distributions and deployment monitoring                                             |
| Reliability/QA/security            | [Failure matrix](failure-matrix.md), owner/version checks, PostgreSQL concurrency/reconnect tests, strict replay, cancellation, outage, injection and no-send checks                                                                    | Deployment-specific hardening and live-provider reliability evidence                                                       |
| Software engineering               | Strict TS, dependency injection, Drizzle migration metadata, REST/MCP parity, feature PRs with their recorded GitHub review history and locked CI                                                                                       | Continued regression coverage and operational review as scope expands                                                      |
| Demo/poster                        | [Presenter walkthrough](sprint-2-demo.md), compiled REST/MCP chain, durable presentation/feedback and explicit synthetic review                                                                                                         | Actual presenter delivery, course-required artifacts and any new human/expert assessment                                   |
| Documentation/reproducibility      | [Closeout](sprint-2-closeout.md), runtime/revision/hash evidence, acquisition protocols, lockfile and disposable rehearsal                                                                                                              | Independent clean-machine reproduction and any course-specific disclosure/submission requirements                          |
| Possible engineering bonus         | Durable idempotency, actual MCP process, bounded investigation and conservative usage accounting                                                                                                                                        | Any credit decision and measured usefulness/cost benefit; no cascade or training result is claimed                         |

Exact-main CI at `963e7c1` passed **915 tests** (857 default, 58 PostgreSQL), static
checks, strict formatting, synthetic smoke, build and compiled rehearsal. The
development comparison is recorded in [RAi-Lab results](rai-lab-results.md). See the
closeout for commands, dates and the distinction between baseline evidence and CI on
later documentation-only revisions. This map reflects the Sprint 2 baseline; Sprint 3
deliverables are planned in [sprint-3.md](sprint-3.md) and are not evidence here.

The [Sprint 1 closeout](sprint-1-closeout.md) retains its actual operator-review and
built-image evidence. Sprint 2's simulated presentation, feedback and trusted-human
fixture do not add a new real human approval or verified research outcome. Real-model
and expert-labeled Scout quality remain unmeasured; prepared responses and ratings
are recorded separately from verified outcomes.
