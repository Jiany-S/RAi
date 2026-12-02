"""Offline evaluator failures: no source acquisition, model, or researcher labels."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import citation_integrity_score as scorer


class IntegrityScoringTests(unittest.TestCase):
    def setUp(self):
        self.gold = {"revision": "draft-1", "references": [
            {"referenceId": "ref-1", "status": "conflict",
             "acceptedReceipts": ["record-1"],
             "acceptedWitnesses": [{"field": "doi", "inputValue": "synthetic:A", "recordValue": "synthetic:B"}]},
            {"referenceId": "ref-2", "status": "verified", "acceptedReceipts": ["record-2"]},
        ]}
        self.report = {"revision": "draft-1", "references": [
            {"referenceId": "ref-1", "status": "conflict", "receiptId": "record-1",
             "witness": {"field": "doi", "inputValue": "synthetic:A", "recordValue": "synthetic:B"}},
            {"referenceId": "ref-2", "status": "verified", "receiptId": "record-2"},
        ]}
        self.delivered = {"record-1", "record-2"}

    def test_source_grounding_and_failure_counterexamples(self):
        result = scorer.preflight()
        self.assertTrue(result["allPassed"])

    def test_missing_controls_cannot_make_an_audit_score_perfect(self):
        self.report["references"].pop()
        result = scorer.score(self.gold, self.report, self.delivered)
        self.assertFalse(result["complete"])
        self.assertEqual(result["plannedReferences"], 2)
        self.assertEqual(result["f1"], 0)

    def test_malformed_receipt_is_a_failed_attempt_instead_of_crash(self):
        self.report["references"][0]["receiptId"] = ["record-1"]
        result = scorer.score(self.gold, self.report, self.delivered)
        self.assertFalse(result["valid"])
        self.assertEqual(result["f1"], 0)

    def test_structured_status_cannot_crash_the_scorer(self):
        self.report["references"][0]["status"] = {"verdict": "conflict"}
        result = scorer.score(self.gold, self.report, self.delivered)
        self.assertFalse(result["valid"])
        self.assertEqual(result["f1"], 0)

    def test_duplicate_gold_cannot_silently_shrink_denominator(self):
        self.gold["references"].append(deepcopy(self.gold["references"][0]))
        with self.assertRaisesRegex(ValueError, "INVALID_GOLD"):
            scorer.score(self.gold, self.report, self.delivered)

    def test_row_order_does_not_change_score_or_mutate_inputs(self):
        original_gold, original_report = deepcopy(self.gold), deepcopy(self.report)
        normal = scorer.score(self.gold, self.report, self.delivered)
        reversed_report = {**self.report, "references": list(reversed(self.report["references"]))}
        self.assertEqual(normal, scorer.score(self.gold, reversed_report, self.delivered))
        self.assertEqual(self.gold, original_gold)
        self.assertEqual(self.report, original_report)


if __name__ == "__main__":
    unittest.main()
