"""Frozen first-response scoring. Offline only; never repair or select responses.

Importing this module or running --verify-inputs does not inspect responses.
Scoring requires the explicit `score` subcommand. Raw rendered first replies
remain untouched, including any Markdown wrappers that make JSON invalid.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
from pathlib import Path, PurePosixPath
import random
import re
import sys

VERSION = "rai-final-browser-score@1"
ROOT = Path(__file__).resolve().parent
MANIFEST_SHA256 = "651a58c8771fa1b245a16fa8c82c77fad07aa87ea67eba5f21615768a07fa660"
PLAN_SHA256 = "b8f08498e7b258c236ad102d8f40dd9307ef80d00df410fbd0602c2ac5569932"
FIELDS = {"id", "verdict", "claimQuote", "evidenceQuote", "reason"}
VERDICTS = ("supported", "partially-supported", "unsupported", "not-enough-evidence")
ARMS = ("generic", "rai")
MAX_RESPONSE_BYTES = 65_536
BOOTSTRAP_METRICS = ("accuracy", "jointSchemaQuoteLabelAgreement", "precision", "recall", "f1", "falseAlarmRate", "specificity", "coverage", "decisiveCoverage")


class ScoringError(ValueError):
    pass


def require(condition, code):
    if not condition:
        raise ScoringError(code)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def encode(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode("utf-8")


def strict_json(raw, object_only=False):
    def unique(pairs):
        value = {}
        for key, item in pairs:
            require(key not in value, "duplicate-json-key")
            value[key] = item
        return value

    def constant(_value):
        raise ScoringError("non-json-numeric-constant")

    def finite_float(value):
        parsed = float(value)
        require(math.isfinite(parsed), "non-finite-json-number")
        return parsed

    value = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=unique,
                       parse_constant=constant, parse_float=finite_float)
    if object_only:
        require(type(value) is dict, "response-must-be-object")
    # Refuse lone surrogate escapes rather than silently replacing them on export.
    def unicode_valid(item):
        if isinstance(item, str):
            item.encode("utf-8", errors="strict")
        elif isinstance(item, dict):
            for key, child in item.items():
                unicode_valid(key)
                unicode_valid(child)
        elif isinstance(item, list):
            for child in item:
                unicode_valid(child)
    unicode_valid(value)
    return value


def local_file(root, relative):
    require(type(relative) is str and "\\" not in relative, "unsafe-relative-path")
    parts = PurePosixPath(relative).parts
    require(parts and not PurePosixPath(relative).is_absolute()
            and all(part not in ("", ".", "..") and ":" not in part for part in parts), "unsafe-relative-path")
    result = root.joinpath(*parts)
    current = root
    for part in parts:
        current = current / part
        require(not current.is_symlink(), "symlinked-artifact")
    require(result.resolve().is_relative_to(root.resolve()), "artifact-outside-root")
    return result


def frozen_bundle(root=ROOT):
    """Read and verify frozen input artifacts only, never captures or responses."""
    raw = local_file(root, "manifest-inline.json").read_bytes()
    require(digest(raw) == MANIFEST_SHA256, "frozen-manifest-mismatch")
    manifest = strict_json(raw, object_only=True)
    require(manifest["version"] == "rai-final-browser@2" and manifest["cases"] == 30
            and manifest["plannedAttempts"] == 60 and manifest["families"] == 15
            and manifest["scoring"]["version"] == VERSION, "frozen-protocol-invalid")
    for name, pin in manifest["artifacts"].items():
        artifact = local_file(root, name).read_bytes()
        require(len(artifact) == pin["bytes"] and digest(artifact) == pin["sha256"], "frozen-artifact-mismatch:" + name)
    plan_raw = local_file(root, "attempts-plan.json").read_bytes()
    require(digest(plan_raw) == PLAN_SHA256, "frozen-plan-mismatch")
    plan = strict_json(plan_raw)
    gold_rows = strict_json(local_file(root, "evaluator/gold.json").read_bytes())
    require(type(plan) is list and len(plan) == 60 and type(gold_rows) is list and len(gold_rows) == 30, "frozen-count-mismatch")
    gold = {row["id"]: row for row in gold_rows}
    require(len(gold) == 30 and len({row["family"] for row in gold_rows}) == 15, "frozen-gold-invalid")
    require(all(sum(row["label"] == label for row in gold_rows) == 15 for label in ("Correct", "Incorrect")), "frozen-label-count-invalid")
    cases, keys, ids_by_ordinal = {}, set(), {}
    for attempt in plan:
        ordinal, arm, identifier = attempt["ordinal"], attempt["arm"], attempt["id"]
        require(type(ordinal) is int and 1 <= ordinal <= 30 and arm in ARMS and identifier in gold, "frozen-attempt-invalid")
        require(attempt["attempt"] == f"{ordinal:02d}-{arm}" and attempt["input"] == f"cases/{ordinal:02d}/case.json", "frozen-attempt-invalid")
        require((ordinal, arm) not in keys, "duplicate-planned-attempt")
        keys.add((ordinal, arm))
        if ordinal in ids_by_ordinal:
            require(ids_by_ordinal[ordinal] == identifier, "mismatched-paired-case")
        ids_by_ordinal[ordinal] = identifier
        content = strict_json(local_file(root, attempt["input"]).read_bytes())
        require(type(content) is list and len(content) == 1 and content[0]["id"] == identifier, "frozen-case-invalid")
        case = content[0]
        require(gold[identifier]["contextSha256"] == digest(case["citationContext"].encode("utf-8"))
                and gold[identifier]["passageSha256"] == digest(case["citedPassage"].encode("utf-8")), "frozen-case-gold-mismatch")
        cases[identifier] = case
    require(len(cases) == 30 and len(set(ids_by_ordinal.values())) == 30, "frozen-case-count-invalid")
    for family in {row["family"] for row in gold_rows}:
        require(sorted(row["label"] for row in gold_rows if row["family"] == family) == ["Correct", "Incorrect"], "frozen-family-label-invalid")
    return manifest, plan, cases, gold


def row_schema(row):
    # Preserve the existing pilot/output-schema limits, not the shorter instruction.
    return (type(row) is dict and set(row) == FIELDS
            and all(type(row[key]) is str for key in FIELDS)
            and re.fullmatch(r"case_[0-9a-f]{12}", row["id"]) is not None
            and row["verdict"] in VERDICTS
            and 0 < len(row["claimQuote"]) <= 4000
            and len(row["evidenceQuote"]) <= 8000
            and 0 < len(row["reason"]) <= 1000)


def score_attempt(raw, case, gold, attempt):
    """One planned first reply, with pilot-compatible label/schema separation."""
    record = {"attempt": attempt["attempt"], "ordinal": attempt["ordinal"], "arm": attempt["arm"],
              "id": case["id"], "family": gold["family"], "gold": gold["label"],
              "subtype": gold.get("annotation", {}).get("Twist_category", "unknown") if gold["label"] == "Incorrect" else "control",
              "pairedTwistCategory": gold.get("annotation", {}).get("Twist_category", "unknown"),
              "captureStatus": "missing" if raw is None else "captured",
              "responseSha256": None if raw is None else digest(raw), "responseBytes": 0 if raw is None else len(raw),
              "jsonParsed": False, "parseError": None, "wrapperValid": False, "arrayLengthValid": False,
              "unknownIdRecords": 0, "invalidIdRecords": 0, "duplicateExpectedId": False,
              "missingExpectedId": True, "verdict": None, "assessed": False, "abstained": False,
              "flagged": False, "supported": False, "schema": False, "claimQuoteValid": False,
              "evidenceQuoteValid": False, "quote": False, "quoteError": False, "agreement": False,
              "jointAgreement": False, "reasonCharacters": None, "reasonInstructionCompliant": False}
    selected = None
    if raw is not None and len(raw) > MAX_RESPONSE_BYTES:
        record["captureStatus"] = "oversized"
    elif raw is not None:
        try:
            value = strict_json(raw, object_only=True)
            record["jsonParsed"] = True
            record["wrapperValid"] = set(value) == {"assessments"} and type(value.get("assessments")) is list
            rows = value.get("assessments", [])
            rows = rows if type(rows) is list else []
            record["arrayLengthValid"] = len(rows) == 1
            matches = []
            for row in rows:
                identifier = row.get("id") if type(row) is dict else None
                if type(identifier) is not str or re.fullmatch(r"case_[0-9a-f]{12}", identifier) is None:
                    record["invalidIdRecords"] += 1
                elif identifier != case["id"]:
                    record["unknownIdRecords"] += 1
                else:
                    matches.append(row)
            record["missingExpectedId"] = not matches
            record["duplicateExpectedId"] = len(matches) > 1
            selected = matches[0] if len(matches) == 1 else None
        except (ValueError, UnicodeError, RecursionError) as error:
            record["parseError"] = str(error) if isinstance(error, ScoringError) else type(error).__name__
    if selected is not None:
        verdict = selected.get("verdict")
        assessed = type(verdict) is str and verdict in VERDICTS
        record["verdict"] = verdict if assessed else None
        record["assessed"] = assessed
        record["abstained"] = assessed and verdict == "not-enough-evidence"
        record["flagged"] = assessed and verdict in ("partially-supported", "unsupported")
        record["supported"] = assessed and verdict == "supported"
        claim, evidence, reason = (selected.get(name) for name in ("claimQuote", "evidenceQuote", "reason"))
        record["claimQuoteValid"] = assessed and type(claim) is str and bool(claim) and claim in case["citationContext"]
        record["evidenceQuoteValid"] = assessed and type(evidence) is str and ((bool(evidence) and evidence in case["citedPassage"]) or (evidence == "" and verdict == "not-enough-evidence"))
        record["quote"] = record["claimQuoteValid"] and record["evidenceQuoteValid"]
        record["quoteError"] = assessed and not record["quote"]
        record["schema"] = record["wrapperValid"] and record["arrayLengthValid"] and assessed and row_schema(selected)
        record["reasonCharacters"] = len(reason) if type(reason) is str else None
        record["reasonInstructionCompliant"] = type(reason) is str and 0 < len(reason) <= 280
        record["agreement"] = (gold["label"] == "Correct" and record["supported"]) or (gold["label"] == "Incorrect" and record["flagged"])
        record["jointAgreement"] = record["agreement"] and record["schema"] and record["quote"]
    return record, selected


def ratio(numerator, denominator):
    return {"numerator": numerator, "denominator": denominator, "value": numerator / denominator if denominator else None}


def summarize(records):
    n = len(records)
    positive = sum(row["gold"] == "Incorrect" for row in records)
    negative = n - positive
    tp = sum(row["gold"] == "Incorrect" and row["flagged"] for row in records)
    fp = sum(row["gold"] == "Correct" and row["flagged"] for row in records)
    tn = sum(row["gold"] == "Correct" and row["supported"] for row in records)
    fn = positive - tp  # Includes abstentions, invalid verdicts and missing replies.
    agreements = sum(row["agreement"] for row in records)
    assessed = sum(row["assessed"] for row in records)
    abstained = sum(row["abstained"] for row in records)
    schemas = sum(row["schema"] for row in records)
    return {"plannedAttempts": n, "goldCorrect": negative, "goldIncorrect": positive,
            "capturedAttempts": sum(row["captureStatus"] != "missing" for row in records),
            "missingAttempts": sum(row["captureStatus"] == "missing" for row in records),
            "oversizedAttempts": sum(row["captureStatus"] == "oversized" for row in records),
            "parseFailures": sum(row["parseError"] is not None for row in records),
            "parsedObjects": sum(row["jsonParsed"] for row in records),
            "TP": tp, "FP": fp, "FN": fn, "TN": tn,
            "unassessed": n - assessed, "abstentions": abstained, "unresolved": n - assessed + abstained,
            "negativeUnresolved": negative - fp - tn,
            "schemaValid": schemas, "schemaFailuresIncludingMissing": n - schemas,
            "claimQuoteValid": sum(row["claimQuoteValid"] for row in records),
            "evidenceQuoteValid": sum(row["evidenceQuoteValid"] for row in records),
            "quoteValid": sum(row["quote"] for row in records),
            "quoteErrorsAmongAssessed": sum(row["quoteError"] for row in records),
            "jointSchemaQuoteValid": sum(row["schema"] and row["quote"] for row in records),
            "reasonInstructionCompliant": sum(row["reasonInstructionCompliant"] for row in records),
            "verdictCounts": {verdict: sum(row["verdict"] == verdict for row in records) for verdict in VERDICTS},
            "accuracy": ratio(agreements, n), "labelOnlyAgreement": ratio(agreements, n),
            "precision": ratio(tp, tp + fp), "recall": ratio(tp, positive), "f1": ratio(2 * tp, 2 * tp + fp + fn),
            "falseAlarmRate": ratio(fp, negative), "specificity": ratio(tn, negative),
            "coverage": ratio(assessed, n), "decisiveCoverage": ratio(assessed - abstained, n),
            "schemaValidity": ratio(schemas, n), "exactQuoteRate": ratio(sum(row["quote"] for row in records), n),
            "jointSchemaQuoteLabelAgreement": ratio(sum(row["jointAgreement"] for row in records), n)}


def exact_mcnemar(generic_only, rai_only):
    discordant = generic_only + rai_only
    return 1.0 if not discordant else min(1.0, 2 * sum(math.comb(discordant, value) for value in range(min(generic_only, rai_only) + 1)) / 2 ** discordant)


def discordance(records, field="agreement"):
    index = {(row["id"], row["arm"]): row for row in records}
    ids = sorted({row["id"] for row in records})
    both, neither, generic_only, rai_only = 0, 0, 0, 0
    for identifier in ids:
        generic, rai = index[(identifier, "generic")][field], index[(identifier, "rai")][field]
        both += generic and rai
        neither += not generic and not rai
        generic_only += generic and not rai
        rai_only += rai and not generic
    return {"plannedPairs": len(ids), "bothAgree": both, "neitherAgrees": neither,
            "genericOnlyAgrees": generic_only, "raiOnlyAgrees": rai_only,
            "capturedPairs": sum(all(index[(identifier, arm)]["captureStatus"] == "captured" for arm in ARMS) for identifier in ids),
            "exactMcNemarP": exact_mcnemar(generic_only, rai_only),
            "note": "Two-sided exact binomial McNemar on case decisions is descriptive: sibling contexts share paper families. The paper-cluster bootstrap accounts for family clustering. Missing replies stay in planned pairs as nonagreement."}


def quantile(values, probability):
    values = sorted(values)
    if not values:
        return None
    position = (len(values) - 1) * probability
    lower, upper = math.floor(position), math.ceil(position)
    return values[lower] + (values[upper] - values[lower]) * (position - lower)


def bootstrap(records, iterations=10_000, seed=6205):
    families = sorted({row["family"] for row in records})
    groups = {(family, arm): [row for row in records if row["family"] == family and row["arm"] == arm] for family in families for arm in ARMS}
    observed = {arm: summarize([row for row in records if row["arm"] == arm]) for arm in ARMS}
    samples = {condition: {metric: [] for metric in BOOTSTRAP_METRICS} for condition in (*ARMS, "raiMinusGeneric")}
    rng = random.Random(seed)
    for _ in range(iterations):
        chosen = rng.choices(families, k=len(families))
        metrics = {arm: summarize([row for family in chosen for row in groups[(family, arm)]]) for arm in ARMS}
        for metric in BOOTSTRAP_METRICS:
            values = {arm: metrics[arm][metric]["value"] for arm in ARMS}
            for arm in ARMS:
                if values[arm] is not None:
                    samples[arm][metric].append(values[arm])
            if all(values[arm] is not None for arm in ARMS):
                samples["raiMinusGeneric"][metric].append(values["rai"] - values["generic"])
    output = {"unit": "paper family", "families": len(families), "iterations": iterations, "seed": seed,
              "method": "Paired family resampling with replacement; pool all sampled cases including missing attempts; percentile interval with linear interpolation; undefined resamples reported explicitly.", "metrics": {}}
    for metric in BOOTSTRAP_METRICS:
        output["metrics"][metric] = {}
        for condition in (*ARMS, "raiMinusGeneric"):
            values = samples[condition][metric]
            if condition in ARMS:
                point = observed[condition][metric]["value"]
            else:
                generic, rai = (observed[arm][metric]["value"] for arm in ARMS)
                point = None if generic is None or rai is None else rai - generic
            output["metrics"][metric][condition] = {"estimate": point, "lower95": quantile(values, .025), "upper95": quantile(values, .975), "validResamples": len(values), "undefinedResamples": iterations - len(values)}
    return output


def csv_bytes(rows, columns):
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=columns, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


def score_bundle(root=ROOT):
    manifest, plan, cases, gold = frozen_bundle(root)
    records, reviews = [], []
    for attempt in plan:
        path = local_file(root, f"responses/{attempt['attempt']}.txt")
        raw = path.read_bytes() if path.exists() else None
        record, selected = score_attempt(raw, cases[attempt["id"]], gold[attempt["id"]], attempt)
        metadata_path = local_file(root, f"captures/{attempt['attempt']}.json")
        metadata = None
        metadata_error = None
        if metadata_path.exists():
            try:
                metadata_raw = metadata_path.read_bytes()
                require(len(metadata_raw) <= 1_048_576, "capture-metadata-too-large")
                metadata = strict_json(metadata_raw, object_only=True)
            except (ValueError, UnicodeError, RecursionError):
                metadata_error = "invalid-optional-capture-metadata"
        record["captureMetadata"] = metadata
        record["captureMetadataError"] = metadata_error
        records.append(record)
        reviews.append({**record, "citationContext": cases[record["id"]]["citationContext"],
                        "citedPassage": cases[record["id"]]["citedPassage"],
                        "claimQuote": selected.get("claimQuote") if selected is not None else None,
                        "evidenceQuote": selected.get("evidenceQuote") if selected is not None else None,
                        "reason": selected.get("reason") if selected is not None else None,
                        "rawRenderedResponse": raw.decode("utf-8", errors="backslashreplace") if raw is not None else "",
                        "humanLabelDispute": "", "humanRationaleJudgment": "", "humanNotes": ""})
    conditions = {}
    for arm in ARMS:
        rows = [row for row in records if row["arm"] == arm]
        conditions[arm] = {"overall": summarize(rows)}
        for field, label in (("family", "byFamily"), ("subtype", "bySubtype"), ("pairedTwistCategory", "byPairedTwistCategory")):
            conditions[arm][label] = {key: summarize([row for row in rows if row[field] == key]) for key in sorted({row[field] for row in rows})}
    report = {"version": VERSION, "manifestSha256": MANIFEST_SHA256, "attemptsPlanSha256": PLAN_SHA256,
              "scorerSha256": digest(Path(__file__).read_bytes()), "plannedAttempts": 60, "plannedCasesPerArm": 30,
              "scope": manifest["scope"], "modelObserved": manifest["modelObserved"], "remoteBackendCommit": manifest["remoteBackendCommit"],
              "conditions": conditions, "pairedLabelAgreement": discordance(records),
              "pairedJointAgreement": discordance(records, "jointAgreement"),
              "pairedByFamily": {family: discordance([row for row in records if row["family"] == family]) for family in sorted({row["family"] for row in records})},
              "bootstrap": bootstrap(records, manifest["scoring"]["bootstrap"]["iterations"], manifest["scoring"]["bootstrap"]["seed"]),
              "attempts": records, "usage": {"tokens": None, "costUsd": None, "note": "Chat subscription usage is unobserved; synthetic software checks are separate."},
              "humanAdjudication": {"status": "PENDING", "note": "Dataset labels retained unchanged. Exact quotes and label agreement do not establish rationale correctness, source completeness or backend quote validation."},
              "definitions": {"coverage": "Known recognized verdict / all planned attempts, including abstentions.",
                              "decisiveCoverage": "Supported, partially-supported or unsupported / all planned attempts; excludes abstentions.",
                              "specificity": "Correct supported / all gold Correct; unresolved controls are neither TN nor FP, and remain denominator.",
                              "f1": "2TP/(2TP+FP+FN), where every gold Incorrect not flagged is FN.",
                              "schemaVsInstruction": "Frozen schema permits reason<=1000; separate instruction compliance requires reason<=280.",
                              "parseFailures": "Submitted non-JSON/non-object/invalid-UTF8 replies; missing and oversized captured replies reported separately."}}
    metric_columns = [key for key in records[0] if key not in ("captureMetadata",)]
    review_columns = ["attempt", "ordinal", "arm", "id", "family", "gold", "subtype", "pairedTwistCategory", "captureStatus", "parseError", "verdict", "agreement", "schema", "claimQuoteValid", "evidenceQuoteValid", "jointAgreement", "reasonCharacters", "reasonInstructionCompliant", "citationContext", "citedPassage", "claimQuote", "evidenceQuote", "reason", "rawRenderedResponse", "humanLabelDispute", "humanRationaleJudgment", "humanNotes"]
    return report, csv_bytes(records, metric_columns), csv_bytes(reviews, review_columns)


def write_outputs(root=ROOT):
    require(not any(local_file(root, name).exists() for name in ("score.json", "per-case.csv", "review.csv")), "score-output-already-exists")
    report, per_case, review = score_bundle(root)
    for name, raw in (("score.json", encode(report)), ("per-case.csv", per_case), ("review.csv", review)):
        with local_file(root, name).open("xb") as output:
            output.write(raw)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("verify-inputs", "score"))
    args = parser.parse_args()
    if args.command == "verify-inputs":
        _manifest, plan, cases, _gold = frozen_bundle()
        print(json.dumps({"status": "verified-frozen-inputs-only", "cases": len(cases), "attempts": len(plan), "manifestSha256": MANIFEST_SHA256, "scorerSha256": digest(Path(__file__).read_bytes()), "responsesInspected": False}))
    else:
        report = write_outputs()
        print(json.dumps({"status": "scored", "plannedAttempts": report["plannedAttempts"], "outputs": ["score.json", "per-case.csv", "review.csv"]}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "error", "code": str(error) if isinstance(error, ScoringError) else type(error).__name__}), file=sys.stderr)
        sys.exit(1)
