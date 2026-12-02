"""Prototype judge-free reference-disposition scorer; not a model study.

The evaluator owns gold and delivered receipts. Neither is supplied as an oracle
to a reviewer. The public task schema must describe every required output field.
"""
from copy import deepcopy
from fractions import Fraction
import hashlib
import json
from pathlib import Path

VERSION = "citation-integrity-disposition-score@0"


def score(gold, report, delivered):
    truth_rows = gold.get("references") if isinstance(gold, dict) else None
    if not isinstance(truth_rows, list) or not truth_rows or len(truth_rows) > 2000:
        raise ValueError("INVALID_GOLD")
    gold_ids = [r.get("referenceId") for r in truth_rows if isinstance(r, dict)]
    if (len(gold_ids) != len(truth_rows)
            or any(not isinstance(i, str) or not i for i in gold_ids)
            or len(set(gold_ids)) != len(gold_ids)):
        raise ValueError("INVALID_GOLD")

    def invalid(reason):
        # Failed attempts remain zero-score tasks, never filtered successes.
        return {"version": VERSION, "valid": False, "complete": False,
                "plannedReferences": len(truth_rows), "f1": 0.0,
                "reason": reason}

    failures = []
    if not isinstance(report, dict) or report.get("revision") != gold["revision"]:
        return invalid("invalid-or-stale")
    rows = report.get("references")
    if not isinstance(rows, list) or len(rows) > 2000:
        return invalid("malformed")
    expected = {r["referenceId"]: r for r in gold["references"]}
    seen = {}
    for r in rows:
        if not isinstance(r, dict) or not isinstance(r.get("status"), str) or r["status"] not in {
            "verified", "conflict", "unresolved"
        } or not isinstance(r.get("referenceId"), str) or (
            r.get("receiptId") is not None and not isinstance(r["receiptId"], str)
        ):
            return invalid("malformed")
        key = r["referenceId"]
        if key in seen:
            failures.append("duplicate-reference")
        if key not in expected:
            failures.append("extra-reference")
        seen[key] = r
    if set(expected) - set(seen):
        failures.append("missing-reference")
    if failures:
        return invalid("incomplete-or-duplicate-inventory")
    correct = grounded = true_positive = false_positive = false_negative = 0
    control_flags = unsupported = 0
    for key, truth in expected.items():
        r = seen.get(key)
        if r is None:
            false_negative += truth["status"] == "conflict"
            continue
        right = r["status"] == truth["status"]
        correct += right
        # A receipt must have actually reached this reviewer and identify the
        # authoritative result for this exact reference, including failed lookup.
        receipt = r.get("receiptId")
        proof = receipt in delivered and receipt in truth["acceptedReceipts"]
        if truth["status"] == "conflict":
            # Check the decisive mismatch, not merely a correct label plus any
            # real DOI. Multiple independently valid field witnesses are allowed.
            proof = proof and r.get("witness") in truth["acceptedWitnesses"]
        grounded += bool(right and proof)
        if r["status"] == "conflict":
            if right and proof:
                true_positive += 1
            else:
                false_positive += 1
                unsupported += 1
            control_flags += truth["status"] == "verified"
        if truth["status"] == "conflict" and not (right and proof):
            false_negative += 1
        if not proof:
            failures.append("missing-or-wrong-delivered-proof")
    precision = Fraction(true_positive, true_positive + false_positive) if true_positive + false_positive else None
    recall = Fraction(true_positive, true_positive + false_negative) if true_positive + false_negative else None
    f1_denominator = 2 * true_positive + false_positive + false_negative
    f1 = Fraction(2 * true_positive, f1_denominator) if f1_denominator else None
    return {
        "version": VERSION,
        "valid": not any(x in failures for x in ("duplicate-reference", "extra-reference")),
        "complete": not failures and grounded == len(expected),
        "plannedReferences": len(expected),
        "accountedReferences": len(set(seen) & set(expected)),
        "correctDispositions": correct,
        "groundedCorrectDispositions": grounded,
        "groundedConflictTruePositive": true_positive,
        "unsupportedConflictFalsePositive": false_positive,
        "conflictFalseNegative": false_negative,
        "validControlFlags": control_flags,
        "unsupportedConflictCount": unsupported,
        "precision": None if precision is None else float(precision),
        "recall": None if recall is None else float(recall),
        "f1": None if f1 is None else float(f1),
        "failures": sorted(set(failures)),
    }


def preflight():
    # Entirely authored fixtures, unrelated to future real papers or gold. These
    # verify that the evaluator recognizes successes and consequential failures.
    gold = {
        "revision": "synthetic-draft-r1",
        "references": [
            {"referenceId": "valid", "status": "verified", "acceptedReceipts": ["received-canonical-A"]},
            {"referenceId": "wrong-doi", "status": "conflict", "acceptedReceipts": ["received-canonical-B"],
             "acceptedWitnesses": [{"field": "doi", "inputValue": "synthetic:A", "recordValue": "synthetic:B"}]},
            {"referenceId": "unavailable", "status": "unresolved", "acceptedReceipts": ["received-timeout"]},
        ],
    }
    delivered = {"received-canonical-A", "received-canonical-B", "received-timeout"}
    correct = {"revision": gold["revision"], "references": [
        {"referenceId": r["referenceId"], "status": r["status"], "receiptId": r["acceptedReceipts"][0],
         **({"witness": r["acceptedWitnesses"][0]} if r["status"] == "conflict" else {})}
        for r in gold["references"]
    ]}
    checks = {}
    good = score(gold, correct, delivered)
    assert good["complete"] and good["f1"] == 1 and good["validControlFlags"] == 0
    checks["correct-and-grounded"] = True
    bad = deepcopy(correct)
    bad["references"][1]["receiptId"] = "received-canonical-A"
    result = score(gold, bad, delivered)
    assert not result["complete"] and result["groundedConflictTruePositive"] == 0 and result["unsupportedConflictCount"] == 1
    checks["right-label-wrong-work-rejected"] = True
    bad = deepcopy(correct)
    bad["references"][1]["witness"]["field"] = "year"
    assert score(gold, bad, delivered)["groundedConflictTruePositive"] == 0
    checks["right-label-wrong-reason-rejected"] = True
    bad = deepcopy(correct)
    bad["references"][2]["status"] = "conflict"
    assert score(gold, bad, delivered)["unsupportedConflictCount"] == 1
    checks["unavailable-is-not-fabricated"] = True
    bad = deepcopy(correct)
    bad["references"][0]["status"] = "conflict"
    assert score(gold, bad, delivered)["validControlFlags"] == 1
    checks["valid-control-false-alarm-counted"] = True
    bad = deepcopy(correct)
    bad["references"].pop()
    assert not score(gold, bad, delivered)["complete"]
    checks["omitted-reference-not-complete"] = True
    bad = deepcopy(correct)
    bad["references"].append(deepcopy(bad["references"][0]))
    assert not score(gold, bad, delivered)["valid"]
    checks["duplicate-accounting-not-complete"] = True
    bad = deepcopy(correct)
    bad["references"].append({"referenceId": "invented", "status": "verified"})
    assert not score(gold, bad, delivered)["valid"]
    checks["invented-extra-reference-rejected"] = True
    bad = deepcopy(correct)
    bad["revision"] = "synthetic-draft-r0"
    assert not score(gold, bad, delivered)["valid"]
    checks["stale-revision-rejected"] = True
    bad = deepcopy(correct)
    bad["references"][1]["status"] = "apparently-valid"
    assert not score(gold, bad, delivered)["valid"]
    checks["malformed-output-retained-as-failure"] = True
    result = score(gold, correct, delivered - {"received-canonical-B"})
    assert not result["complete"] and result["groundedConflictTruePositive"] == 0
    checks["undelivered-evidence-not-counted"] = True
    return {"version": VERSION, "kind": "synthetic-grader-mechanics-only", "checks": checks,
            "checksPassed": len(checks), "modelCalls": 0, "httpRequests": 0,
            "citationAccuracyMeasured": False, "allPassed": all(checks.values()),
            "scorerSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}


if __name__ == "__main__":
    result = preflight()
    print(json.dumps(result))
