# Claim-support judge (RC-29 / #104)

`createSupportJudge(paperModel).judge({sentence, abstract}, {signal?})` uses the
existing per-paper RC-15 model and its shared ledger, always at the mid tier.
Construction performs no inference. Credentials, transport, model selection and
funding belong to the caller. Do not create a fresh budget for each reference.

The versioned fixed prompt and strict JSON schema return supported, partially
supported, unsupported, or not enough evidence. Each decisive answer requires
exact quoted spans from both original strings. UTF-16 offsets and quote text are
checked locally. Responses with invented quotes, extra fields or invalid labels
are rejected. All successful answers explicitly carry `scope: abstract-only`,
prompt version and a SHA-256 binding the version to the exact input strings.
The explanation is untrusted model text; valid quotes do not prove the judgment.

Document instructions remain in a JSON user-data message. The system prompt is
constant; it permits no tool calls, outside evidence, fabrication inference or
full-text claim. An unavailable abstract, provider error, invalid response,
exhausted budget, cancellation or timeout is an unjudged result. Missing abstract
detail is not by itself contradiction. No automatic retry or source edit occurs.

Bounds: 8,000 sentence / 16,000 abstract UTF-16 units, 12,000 serialized input
UTF-8 bytes, 16,000 response bytes, 1,200 output tokens, three quotes per side
and eight active calls per instance. Oversized input is refused without silent
truncation. The default deadline is 60 seconds (1–120,000 ms override); it also
bounds a noncooperating injected model. A timeout does not reverse any provider
charge: the paper ledger remains authoritative.

Offline tests use explicitly synthetic completions. They cover the four labels,
quoted spans, hostile text isolation, Unicode offsets, missing abstracts, input
bounds, schema failures, budget exhaustion, cancellation, timeout and static
errors. No paid/model/provider call runs in tests.

Development E3/E4 scoring remains an acceptance gate. Funding and vendor/tier
selection were confirmed pending on November 22. No synthetic result is reported
as model quality, and no held-out source or label is used here.

| Failure boundary                              | Result                                          |
| --------------------------------------------- | ----------------------------------------------- |
| No abstract / excessive input                 | No model dispatch; explicit unjudged state      |
| Hostile text / malformed or invented evidence | Fixed instructions; invalid evidence rejected   |
| Model outage / exhausted paper budget         | Unjudged, never unsupported or fabricated       |
| Cancelled or stalled model                    | Bounded return; no retry or source modification |
