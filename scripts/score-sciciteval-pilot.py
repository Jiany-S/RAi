"""Predeclared paired development scoring; no model, repair or rationale adjudication."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys

SPEC = importlib.util.spec_from_file_location("pilot_preparation", Path(__file__).with_name("prepare-sciciteval-pilot.py"))
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)
VERSION = "sciciteval-passage-score@2"
FROZEN_MANIFEST_SHA256 = "0d7ff0533c454ce2680c0c0d48207252b3078f879383b708f9b35abe803ee20d"
FIELDS = {"id", "verdict", "claimQuote", "evidenceQuote", "reason"}


def bounded(path, limit):
    pilot.require(path.stat().st_size <= limit, "SCORING_FILE_SIZE_LIMIT")
    return path.read_bytes()


def load_bundle(directory=pilot.OUT, expected_manifest=FROZEN_MANIFEST_SHA256):
    manifest_raw = bounded(directory / "evaluator/manifest.json", 65536)
    pilot.require(pilot.digest(manifest_raw) == expected_manifest, "FROZEN_MANIFEST_MISMATCH")
    manifest = pilot.parse_json(manifest_raw)
    pilot.require(manifest["version"] == "sciciteval-passage-development@2" and manifest["cases"] == 12, "FROZEN_BUNDLE_INVALID")
    artifacts = {}
    for name, limit in [("reviewer/reviewer_packet.json", 28000), ("evaluator/gold.json", 256000), ("reviewer/output-schema.json", 16384),
                        ("reviewer/generic-prompt.txt", 8000), ("reviewer/rai-prompt.txt", 8000)]:
        raw = bounded(directory / name, limit)
        pin = manifest["artifacts"][name]
        pilot.require(len(raw) == pin["bytes"] and pilot.digest(raw) == pin["sha256"], "FROZEN_ARTIFACT_MISMATCH")
        artifacts[name] = raw if name.endswith("-prompt.txt") else pilot.parse_json(raw)
    inputs, gold = artifacts["reviewer/reviewer_packet.json"], artifacts["evaluator/gold.json"]
    pilot.require(type(inputs) is list and type(gold) is list and len(inputs) == len(gold) == 12, "FROZEN_BUNDLE_INVALID")
    cases = {row["id"]: row for row in inputs}
    pilot.require(len(cases) == 12 and {row["id"] for row in gold} == set(cases), "FROZEN_BUNDLE_INVALID")
    for row in gold:
        case = cases[row["id"]]
        pilot.require(row["label"] in ("Correct", "Incorrect") and row["family"] in pilot.FAMILIES and
                      row["contextSha256"] == pilot.digest(case["citationContext"].encode()) and
                      row["passageSha256"] == pilot.digest(case["citedPassage"].encode()), "FROZEN_BUNDLE_INVALID")
    for family in pilot.FAMILIES:
        pilot.require(all(sum(row["family"] == family and row["label"] == label for row in gold) == 2 for label in ("Correct", "Incorrect")), "FROZEN_BUNDLE_INVALID")
    return inputs, gold, {"manifestSha256": expected_manifest, "artifactSha256": {
        name: manifest["artifacts"][name]["sha256"] for name in artifacts}}


def row_schema(row):
    return (type(row) is dict and set(row) == FIELDS and all(type(row[key]) is str for key in FIELDS) and
            re.fullmatch(r"case_[0-9a-f]{12}", row["id"]) is not None and row["verdict"] in pilot.VERDICTS and
            0 < len(row["claimQuote"]) <= 4000 and len(row["evidenceQuote"]) <= 8000 and 0 < len(row["reason"]) <= 1000)


def quote_valid(row, case):
    claim, evidence = row.get("claimQuote"), row.get("evidenceQuote")
    return (type(claim) is str and bool(claim) and claim in case["citationContext"] and
            type(evidence) is str and ((bool(evidence) and evidence in case["citedPassage"]) or
                                     (evidence == "" and row["verdict"] == "not-enough-evidence")))


def ratio(numerator, denominator):
    return {"numerator": numerator, "denominator": denominator, "value": numerator / denominator if denominator else None}


def response_json(raw):
    # Keep the frozen packet preparer unchanged; responses need a strict JSON decoder.
    def unique(pairs):
        result = {}
        for key, value in pairs:
            pilot.require(key not in result, "DUPLICATE_JSON_KEY")
            result[key] = value
        return result
    def reject_constant(_value):
        raise pilot.PreparationError("NON_JSON_NUMERIC_CONSTANT")
    return json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=unique, parse_constant=reject_constant)


def summarize(records):
    # Internal records contain only booleans/labels, never source/response text.
    correct = sum(row["gold"] == "Correct" for row in records)
    incorrect = len(records) - correct
    tp = sum(row["gold"] == "Incorrect" and row["flagged"] for row in records)
    fp = sum(row["gold"] == "Correct" and row["flagged"] for row in records)
    tn = sum(row["gold"] == "Correct" and row["supported"] for row in records)
    return {"expectedCases": len(records), "goldCorrect": correct, "goldIncorrect": incorrect,
            "TP": tp, "FP": fp, "FN": incorrect - tp, "TN": tn,
            "unassessed": sum(row["unassessed"] for row in records), "abstentions": sum(row["abstained"] for row in records),
            "unresolved": sum(row["unassessed"] or row["abstained"] for row in records),
            "structurallyValidCases": sum(row["schema"] for row in records),
            "quoteValidCases": sum(row["quote"] for row in records), "quoteErrorCases": sum(row["quoteError"] for row in records),
            "jointValidCases": sum(row["schema"] and row["quote"] for row in records),
            "labelOnlyAgreement": ratio(tp + tn, len(records)),
            "detectedIncorrect": ratio(tp, incorrect), "falseAlarms": ratio(fp, correct),
            "jointSchemaQuoteLabelAgreement": ratio(sum(row["agreement"] and row["schema"] and row["quote"] for row in records), len(records))}


def score_condition(raw, inputs, gold):
    expected = {row["id"]: row for row in inputs}
    diagnostics = {"jsonParseErrors": 0, "wrapperSchemaErrors": 0, "arrayLengthErrors": 0,
                   "schemaErrorRecords": 0, "unknownIdRecords": 0, "invalidIdRecords": 0,
                   "duplicateExpectedIds": 0, "missingExpectedIds": 0, "invalidVerdictCases": 0}
    rows, wrapper_valid = [], False
    try:
        value = response_json(raw)
        if type(value) is dict and type(value.get("assessments")) is list:
            rows = value["assessments"]
            wrapper_valid = set(value) == {"assessments"}
        if not wrapper_valid:
            diagnostics["wrapperSchemaErrors"] = 1
    except (ValueError, UnicodeError):
        diagnostics["jsonParseErrors"] = 1
    diagnostics["arrayLengthErrors"] = int(len(rows) != len(expected))
    occurrences = {identifier: [] for identifier in expected}
    for row in rows:
        diagnostics["schemaErrorRecords"] += int(not row_schema(row))
        identifier = row.get("id") if type(row) is dict else None
        if type(identifier) is not str or re.fullmatch(r"case_[0-9a-f]{12}", identifier) is None:
            diagnostics["invalidIdRecords"] += 1
        elif identifier not in expected:
            diagnostics["unknownIdRecords"] += 1
        else:
            occurrences[identifier].append(row)
    records = []
    for label in gold:
        matches = occurrences[label["id"]]
        diagnostics["missingExpectedIds"] += int(not matches)
        diagnostics["duplicateExpectedIds"] += int(len(matches) > 1)
        row = matches[0] if len(matches) == 1 else None
        verdict = row.get("verdict") if row is not None else None
        assessed = type(verdict) is str and verdict in pilot.VERDICTS
        diagnostics["invalidVerdictCases"] += int(row is not None and not assessed)
        flagged = assessed and verdict in ("unsupported", "partially-supported")
        supported = assessed and verdict == "supported"
        quotes = assessed and quote_valid(row, expected[label["id"]])
        records.append({"family": label["family"], "gold": label["label"], "flagged": flagged, "supported": supported,
                        "unassessed": not assessed, "abstained": assessed and verdict == "not-enough-evidence",
                        "schema": wrapper_valid and assessed and row_schema(row), "quote": quotes,
                        "quoteError": assessed and not quotes,
                        "agreement": (label["label"] == "Correct" and supported) or (label["label"] == "Incorrect" and flagged)})
    return {"overall": summarize(records),
            "byFamily": {family: summarize([row for row in records if row["family"] == family]) for family in sorted({row["family"] for row in records})},
            "strictResponseSchemaValid": wrapper_valid and not any(diagnostics.values()), "diagnostics": diagnostics}


def paired_score(generic_raw, rai_raw, inputs, gold, bundle):
    return {"version": VERSION, "scope": "prompt-only passage-support development; 3 source-paper units",
            "preparationVersion": pilot.VERSION, "bundle": bundle,
            "scorerSha256": pilot.digest(pilot.canonical_source(Path(__file__).read_bytes())),
            "responseSha256": {"generic": pilot.digest(generic_raw), "rai": pilot.digest(rai_raw)},
            "conditions": {"generic": score_condition(generic_raw, inputs, gold), "rai": score_condition(rai_raw, inputs, gold)},
            "rationaleAdjudication": {"status": "PENDING", "unsupportedAssertionCount": None,
                                      "note": "Exact quote provenance and label agreement do not establish rationale correctness."}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generic", type=Path, required=True)
    parser.add_argument("--rai", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=pilot.OUT / "evaluator/paired-score-v2.json")
    args = parser.parse_args()
    output = args.output.resolve()
    pilot.require(output.is_relative_to((pilot.ROOT / "results").resolve()), "SCORING_OUTPUT_MUST_BE_IGNORED_RESULTS")
    pilot.require(output not in (args.generic.resolve(), args.rai.resolve()), "SCORING_OUTPUT_IS_RESPONSE")
    inputs, gold, bundle = load_bundle()
    report = paired_score(bounded(args.generic, 65536), bounded(args.rai, 65536), inputs, gold, bundle)
    raw = pilot.encode(report)
    pilot.require(not output.exists() or output.read_bytes() == raw, "FROZEN_SCORE_EXISTS")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(raw)
    print(json.dumps({"status": "scored", "aggregateSha256": pilot.digest(raw), "expectedCasesPerCondition": len(inputs)}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "error", "code": str(error) if isinstance(error, pilot.PreparationError) else "PILOT_SCORING_FAILED"}), file=sys.stderr)
        sys.exit(1)
