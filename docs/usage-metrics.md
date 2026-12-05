# Developer usage metrics

Status: opt-in developer telemetry for the hosted ChatGPT review connection. It is off unless an
operator sets `RAI_USAGE_METRICS_FILE`. It does not change any tool result, call a model, or send
data anywhere: events are appended to a local JSONL file and summarized offline.

## Why

The professor handoff gate and the pilot need evidence that researchers can finish a review without
coaching and come back to it. Tool results already prove correctness of single calls; they do not
say whether the journey is quick, how many round trips it takes, or whether anyone returns. The
metric set follows Google's HEART framework (Happiness, Engagement, Adoption, Retention, Task
success; Rodden, Hutchinson and Fu, CHI 2010) plus the acceptance-rate and time-to-action measures
common in AI-assistant evaluation.

## What is recorded

One event per hosted MCP tool call: ChatGPT review tools (`rai_review_*`), project tools
(`rai_project_*`, `rai_profile`) and owned-review tools (`rai_project_review_*`). Calls refused
before a tool handler runs are also recorded at the `/mcp` HTTP edge, so error rates are complete:
`UNAUTHORIZED`/`FORBIDDEN` (OAuth), `RATE_LIMITED`, `CAPACITY_LIMIT`, `INVALID_ARGUMENTS` (SDK
input-schema rejection) and `TOOL_NOT_FOUND` (unknown names are stored as `rai_unknown_tool`).

| Field                            | Meaning                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `schema`                         | `rai-usage@1`                                                                         |
| `at`                             | Call start, ISO-8601 UTC                                                              |
| `tool`                           | Tool name                                                                             |
| `outcome`, `errorCode`           | `success`/`failure` and the static safe error code already returned to the host       |
| `durationMs`                     | Server-side tool latency (excludes ChatGPT reasoning time)                            |
| `user`                           | Keyed pseudonym of the authenticated subject (HMAC-SHA256, 24 hex)                    |
| `review`                         | Keyed pseudonym of the review handle or owned `reviewId`                              |
| `format`, `state`                | Manuscript format (`pdf`/`latex`) and panel state                                     |
| `progress`, `counts`, `findings` | Assessed/prepared/total units, decision counts, number of findings after the call     |
| `batchUnits`                     | Units issued by a work packet                                                         |
| `decision`, `exportKind`         | Researcher action from `rai_review_decide`, requested kind from `rai_review_download` |

Never recorded: manuscript or evidence text, titles, filenames, queries, URLs, raw subjects,
handles, project/snapshot IDs, tokens or capabilities. The pseudonym key is derived with HKDF from
the active encryption key, so rotating `RAI_ACTIVE_KEY_ID` starts new pseudonyms (returning-user
history restarts at rotation). A write failure drops the event; it never fails the tool call.

## Metrics computed by `pnpm metrics:usage`

| Area (HEART)                 | Metric                                                                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engagement / usage           | Tool calls, active users, active users per day, sessions (30-minute inactivity gap), calls per tool                                                                          |
| Responsiveness               | Average, median and p95 server latency, overall and per tool                                                                                                                 |
| Reliability (quality)        | Error rate, errors by code, failures recovered by a later success of the same tool in the session                                                                            |
| Retention                    | Returning users (active on 2+ days), returning-user rate, average active days and sessions per user, return within 7 days                                                    |
| Back-and-forth               | Calls per session and per review, sessions per review, median gap between calls, extra `rai_review_work` calls per review                                                    |
| Task success                 | Reviews opened, fully assessed, completion rate, median minutes and calls to full coverage, reviews exported, abandoned reviews (no activity for 7 days, not fully assessed) |
| Acceptance (happiness proxy) | Decisions by action, accept rate (accept / accept+reject+unresolved), undo rate                                                                                              |
| Ease of use                  | Calls to full coverage, sessions per review, undo rate, recovered-failure rate, time to first decision                                                                       |

Reading the ease-of-use signal: fewer calls and sessions to reach full coverage, a low undo rate
and a high recovered-failure rate mean researchers get through the journey without stalls. Rising
gaps between calls with flat latency point to friction in the conversation rather than the server.

## Limits

- These are behaviour signals, not satisfaction. There is no in-product feedback control, so
  happiness is only approximated by acceptance and undo; do not report it as user satisfaction.
- Latency is server time only; ChatGPT model time and user think time appear only in call gaps.
- Coverage is not issue resolution or literature completeness; an accept rate is not semantic
  correctness. Fixture, rehearsal and developer traffic must be filtered out (use `--since`, or a
  separate file per run) before citing numbers as pilot evidence.
- Unauthenticated refusals (`UNAUTHORIZED`, which includes the normal OAuth sign-in challenge)
  count toward error rate but not toward users, sessions or retention.
- The local stdio/loopback evaluator and source profiles (`pnpm review:mcp`, `pnpm mcp:dev`) are
  deliberately not instrumented. They run fixtures, demos and held-out evaluations with no
  authenticated researcher, so recording them would mix evaluation traffic into user metrics.
  Measure those runs with the evaluation harness instead.

## Operating

```powershell
$env:RAI_USAGE_METRICS_FILE = ".rai-usage/usage.jsonl"   # gitignored; keep outside Git
pnpm projects:dev
pnpm metrics:usage .rai-usage/usage.jsonl                 # readable summary
pnpm metrics:usage .rai-usage/usage.jsonl --json --since=2026-12-01T00:00:00Z
pnpm metrics:usage .rai-usage/usage.jsonl --now=2026-12-05T00:00:00Z  # reproducible as-of report
```

Idle-based metrics (abandoned reviews, return within 7 days) are measured against the report time,
or `--now` when given, not against the newest event, so an inactive log still reports abandonment.
Events later than the as-of time are excluded from all report metrics. Review-level metrics use
the native `rai_review_*` stream; owned-review calls stay in tool usage and reliability but do not
enter native completion or abandonment denominators. Only successfully returned checkpoints can
establish full coverage. Tool labels use a fixed trusted allowlist, with all other names normalized
to `rai_unknown_tool` before recording; adding a hosted tool requires updating that allowlist.
