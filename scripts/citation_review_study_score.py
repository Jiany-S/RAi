"""Capture first replies and score every planned exploratory attempt, without model calls/repair."""
import argparse
import json
from pathlib import Path
import sys

import citation_review_study_data as data


pilot, strict, require = data.pilot, data.strict, data.require
VERSION = "sciciteval-prompt-study-score@1"
MAX_CAPTURE_BYTES = 1_048_576
MAX_SCORING_BYTES = 65_536


def assignments(values):
    result = {}
    for value in values:
        identifier, separator, item = value.partition("=")
        require(separator and item and identifier not in result, "STUDY_RESPONSE_ASSIGNMENT_INVALID")
        result[data.slug(identifier)] = item
    return result


def capture(directory, expected_manifest, responses, hashes, stage1_responses=None, stage1_hashes=None):
    manifest, _datasets = data.load_bundle(directory, expected_manifest)
    attempts = {row["id"]: row for row in manifest["attempts"]}
    conditions = {row["id"]: row for row in manifest["conditions"]}
    stage1_responses, stage1_hashes = stage1_responses or {}, stage1_hashes or {}
    require(responses or stage1_responses, "STUDY_CAPTURE_ATTEMPTS_INVALID")
    outputs, receipts = {}, []
    for stage, files, pins in (("final", responses, hashes), ("stage1", stage1_responses, stage1_hashes)):
        require(set(files) == set(pins) and set(files) <= set(attempts), "STUDY_CAPTURE_ATTEMPTS_INVALID")
        for identifier, path in files.items():
            require(stage == "final" or "stage1PromptFile" in conditions[attempts[identifier]["condition"]], "STUDY_STAGE_NOT_PLANNED")
            raw = data.bounded(Path(path), MAX_CAPTURE_BYTES)
            require(pilot.digest(raw) == pins[identifier], "STUDY_RESPONSE_HASH_MISMATCH")
            receipt = {"version": VERSION, "manifestSha256": expected_manifest, "attemptId": identifier,
                       "stage": stage, "bytes": len(raw), "sha256": pilot.digest(raw)}
            outputs[f"responses/{identifier}/{stage}.txt"] = raw
            outputs[f"observations/{identifier}/{stage}.json"] = pilot.encode(receipt)
            receipts.append(receipt)
    data.write_artifacts(directory, outputs)
    return {"status": "captured", "attempts": receipts}


def verdict_counts(raw, gold):
    """Use the frozen scorer's unique-ID/verdict semantics; schema and quotes stay separate."""
    occurrences = {row["id"]: [] for row in gold}
    try:
        value = strict.response_json(raw)
        rows = value.get("assessments", []) if type(value) is dict else []
        if type(rows) is list:
            for row in rows:
                if type(row) is dict and type(row.get("id")) is str and row["id"] in occurrences:
                    occurrences[row["id"]].append(row)
    except (ValueError, UnicodeError):
        pass
    counts = {verdict: 0 for verdict in pilot.VERDICTS}
    counts["unassessed"] = 0
    flags = {label: {verdict: 0 for verdict in ("partially-supported", "unsupported")} for label in ("Correct", "Incorrect")}
    for label in gold:
        matches = occurrences[label["id"]]
        verdict = matches[0].get("verdict") if len(matches) == 1 else None
        verdict = verdict if type(verdict) is str and verdict in pilot.VERDICTS else "unassessed"
        counts[verdict] += 1
        if verdict in flags[label["label"]]:
            flags[label["label"]][verdict] += 1
    return {"verdictCounts": counts, "flagsByGold": flags}


def score_attempt(raw, inputs, gold):
    report = strict.score_condition(raw, inputs, gold)
    report["overall"].update(verdict_counts(raw, gold))
    for family, summary in report["byFamily"].items():
        summary.update(verdict_counts(raw, [row for row in gold if row["family"] == family]))
    report["bySourceScope"] = {}
    for scope in sorted({row["sourceScope"] for row in gold}):
        labels = [row for row in gold if row["sourceScope"] == scope]
        ids = {row["id"] for row in labels}
        # Only aggregate metrics are retained; subset wrapper diagnostics would count other IDs.
        summary = strict.score_condition(raw, [row for row in inputs if row["id"] in ids], labels)["overall"]
        report["bySourceScope"][scope] = {**summary, **verdict_counts(raw, labels)}
    return report


def merge(values):
    require(bool(values), "STUDY_EMPTY_AGGREGATE")
    result = {}
    for key in values[0]:
        items = [value[key] for value in values]
        if type(items[0]) is dict and set(items[0]) == {"numerator", "denominator", "value"}:
            result[key] = strict.ratio(sum(item["numerator"] for item in items), sum(item["denominator"] for item in items))
        elif type(items[0]) is dict:
            result[key] = merge(items)
        else:
            require(all(type(item) is int for item in items), "STUDY_AGGREGATE_TYPE_INVALID")
            result[key] = sum(items)
    return result


def aggregate(attempts):
    return {"plannedAttempts": len(attempts), "capturedAttempts": sum(row["captureStatus"] != "missing" for row in attempts),
            "missingAttempts": sum(row["captureStatus"] == "missing" for row in attempts),
            "workflowErrorAttempts": sum(bool(row["workflowErrors"]) for row in attempts),
            "strictSchemaValidAttempts": sum(row["score"]["strictResponseSchemaValid"] for row in attempts),
            "sourcePaperFamilies": len({family for row in attempts for family in row["score"]["byFamily"]}),
            "overall": merge([row["score"]["overall"] for row in attempts]),
            "diagnostics": merge([row["score"]["diagnostics"] for row in attempts]),
            **{field: {key: merge([row["score"][field][key] for row in attempts if key in row["score"][field]])
                       for key in sorted({key for row in attempts for key in row["score"][field]})}
               for field in ("byFamily", "bySourceScope")}}


def captured(directory, expected_manifest, identifier, stage):
    response = directory / "responses" / identifier / (stage + ".txt")
    receipt_path = directory / "observations" / identifier / (stage + ".json")
    require(response.exists() == receipt_path.exists(), "STUDY_CAPTURE_INCOMPLETE")
    raw, receipt, status = b"", None, "missing"
    if response.exists():
        raw = data.bounded(response, MAX_CAPTURE_BYTES)
        receipt = strict.response_json(data.bounded(receipt_path, 4096))
        require(receipt == {"version": VERSION, "manifestSha256": expected_manifest, "attemptId": identifier,
                            "stage": stage, "bytes": len(raw), "sha256": pilot.digest(raw)}, "STUDY_CAPTURE_MISMATCH")
        status = "captured" if len(raw) <= MAX_SCORING_BYTES else "oversized"
    return raw, {"captureStatus": status, "responseSha256": receipt["sha256"] if receipt else None, "responseBytes": len(raw)}


def score(directory, expected_manifest):
    manifest, datasets = data.load_bundle(directory, expected_manifest)
    attempts = []
    conditions_by_id = {row["id"]: row for row in manifest["conditions"]}
    for attempt in manifest["attempts"]:
        identifier = attempt["id"]
        raw, final = captured(directory, expected_manifest, identifier, "final")
        stage1 = None
        workflow_errors = ["final-" + final["captureStatus"]] if final["captureStatus"] != "captured" else []
        if "stage1PromptFile" in conditions_by_id[attempt["condition"]]:
            stage1_raw, stage1 = captured(directory, expected_manifest, identifier, "stage1")
            if stage1["captureStatus"] != "captured":
                workflow_errors.append("stage1-" + stage1["captureStatus"])
            elif not stage1_raw:
                workflow_errors.append("stage1-empty")
            else:
                try:
                    stage1_raw.decode("utf-8", errors="strict")
                except UnicodeError:
                    workflow_errors.append("stage1-invalid-utf8")
        inputs, gold = datasets[attempt["dataset"]]
        attempts.append({**attempt, **final, "stage1": stage1, "workflowErrors": workflow_errors,
                         "score": score_attempt(raw if final["captureStatus"] != "oversized" else b"", inputs, gold)})
    conditions = {}
    for condition in manifest["conditions"]:
        rows = [row for row in attempts if row["condition"] == condition["id"]]
        conditions[condition["id"]] = {**aggregate(rows), "access": "tools" if condition["toolPacket"] else "passages",
            "byDataset": {dataset: aggregate([row for row in rows if row["dataset"] == dataset]) for dataset in data.DATASETS},
            "byPhase": {phase: aggregate([row for row in rows if (row["dataset"] != "validation") == development])
                        for phase, development in (("development", True), ("validation", False))}}
    return {"version": VERSION, "scope": "exploratory prompt-only passage-support development/validation; not held-out",
            "manifestSha256": expected_manifest, "scorerSha256": pilot.digest(pilot.canonical_source(Path(__file__).read_bytes())),
            "plannedAttempts": len(attempts), "expectedCaseJudgments": sum(row["score"]["overall"]["expectedCases"] for row in attempts),
            "conditions": conditions, "attempts": attempts,
            "rationaleAdjudication": {"status": "PENDING", "unsupportedAssertionCount": None,
                                      "note": "Exact quotes and label agreement do not establish semantic rationale correctness or researcher adjudication."}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, default=data.OUT)
    parser.add_argument("--manifest-sha256", required=True)
    sub = parser.add_subparsers(dest="command", required=True)
    take = sub.add_parser("capture")
    take.add_argument("--response", action="append", default=[], help="ATTEMPT_ID=PATH; repeat for multiple final first replies")
    take.add_argument("--sha256", action="append", default=[], help="ATTEMPT_ID=SHA256; exact final reply bytes")
    take.add_argument("--stage1-response", action="append", default=[])
    take.add_argument("--stage1-sha256", action="append", default=[])
    scoring = sub.add_parser("score")
    scoring.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "capture":
        report = capture(args.directory, args.manifest_sha256, assignments(args.response), assignments(args.sha256),
                         assignments(args.stage1_response), assignments(args.stage1_sha256))
        print(json.dumps(report))
    else:
        require(args.output.resolve().is_relative_to((args.directory / "evaluator").resolve()), "STUDY_SCORE_OUTPUT_INVALID")
        report = score(args.directory, args.manifest_sha256)
        raw = pilot.encode(report)
        data.exclusive(args.output, raw)
        print(json.dumps({"status": "scored", "sha256": pilot.digest(raw), "plannedAttempts": report["plannedAttempts"],
                          "expectedCaseJudgments": report["expectedCaseJudgments"]}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "error", "code": str(error) if isinstance(error, pilot.PreparationError) else "STUDY_SCORING_FAILED"}), file=sys.stderr)
        sys.exit(1)
