"""Synthetic scorer fixtures only. Never read browser responses or captures."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("frozen_final_score", Path(__file__).with_name("score.py"))
s = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(s)

CASE = {"id": "case_000000000001", "citationContext": "The trial did not improve survival.", "citedPassage": "No survival improvement was observed."}
GOLD = {"id": CASE["id"], "family": "fixture_1", "label": "Incorrect", "annotation": {"Twist_category": "Opposite"}}
ATTEMPT = {"attempt": "01-generic", "ordinal": 1, "arm": "generic"}


def response(verdict="unsupported", **changes):
    row = {"id": CASE["id"], "verdict": verdict, "claimQuote": "did not improve survival", "evidenceQuote": "No survival improvement", "reason": "Fixture explanation."}
    row.update(changes)
    return {"assessments": [row]}


def assessed(value=None, raw=None, gold=None, attempt=None):
    if raw is None:
        raw = s.encode(response() if value is None else value)
    return s.score_attempt(raw, CASE, GOLD if gold is None else gold, ATTEMPT if attempt is None else attempt)[0]


class FrozenScorerFixtures(unittest.TestCase):
    def test_exact_valid_flag_is_tp_and_joint_agreement(self):
        row = assessed()
        self.assertTrue(row["schema"] and row["quote"] and row["agreement"] and row["jointAgreement"])
        metrics = s.summarize([row])
        self.assertEqual((metrics["TP"], metrics["FN"], metrics["accuracy"]["value"], metrics["f1"]["value"]), (1, 0, 1, 1))

    def test_label_agreement_is_independent_of_quote_failure(self):
        row = assessed(response(evidenceQuote="Invented quote"))
        self.assertTrue(row["agreement"] and row["schema"])
        self.assertFalse(row["quote"] or row["jointAgreement"])
        self.assertEqual(s.summarize([row])["quoteErrorsAmongAssessed"], 1)

    def test_label_agreement_survives_extra_wrapper_or_row_fields(self):
        value = response()
        value["extra"] = "invalid wrapper"
        value["assessments"][0]["extra"] = "invalid row"
        row = assessed(value)
        self.assertTrue(row["agreement"] and row["quote"])
        self.assertFalse(row["schema"] or row["jointAgreement"])

    def test_unknown_extra_id_invalidates_schema_but_not_unique_expected_label(self):
        value = response()
        extra = copy.deepcopy(value["assessments"][0])
        extra["id"] = "case_ffffffffffff"
        value["assessments"].append(extra)
        row = assessed(value)
        self.assertTrue(row["agreement"])
        self.assertFalse(row["schema"])
        self.assertEqual(row["unknownIdRecords"], 1)

    def test_duplicate_expected_id_never_selects_a_convenient_row(self):
        value = response()
        value["assessments"].append(response("supported")["assessments"][0])
        row = assessed(value)
        self.assertTrue(row["duplicateExpectedId"])
        self.assertFalse(row["assessed"] or row["agreement"])

    def test_invalid_verdict_is_unassessed(self):
        row = assessed(response("Incorrect"))
        self.assertFalse(row["assessed"] or row["schema"] or row["agreement"])

    def test_fences_trailing_text_and_non_objects_are_parse_failures(self):
        for raw in (b"```json\n{}\n```", b"{} commentary", b"[]", b"null", b'"text"', b"1"):
            with self.subTest(raw=raw):
                row = assessed(raw=raw)
                self.assertIsNotNone(row["parseError"])
                self.assertFalse(row["assessed"] or row["agreement"])

    def test_duplicate_json_keys_at_every_depth_reject_whole_reply(self):
        for raw in (b'{"assessments":[],"assessments":[]}', b'{"assessments":[{"id":"one","id":"two"}]}'):
            with self.subTest(raw=raw):
                self.assertEqual(assessed(raw=raw)["parseError"], "duplicate-json-key")

    def test_non_json_numbers_utf8_and_surrogates_are_rejected(self):
        for raw in (b'{"x":NaN}', b'{"x":Infinity}', b'{"x":-Infinity}', b'{"x":1e999}', b'{"x":"\xff"}', b'{"x":"\\ud800"}'):
            with self.subTest(raw=raw):
                self.assertIsNotNone(assessed(raw=raw)["parseError"])

    def test_whitespace_around_valid_json_is_accepted_without_rewriting(self):
        raw = b" \r\n" + s.encode(response()) + b" \t"
        row = assessed(raw=raw)
        self.assertTrue(row["jointAgreement"])
        self.assertEqual(row["responseSha256"], s.digest(raw))

    def test_wrong_id_does_not_receive_label_credit(self):
        row = assessed(response(id="case_ffffffffffff"))
        self.assertFalse(row["agreement"] or row["assessed"])
        self.assertTrue(row["missingExpectedId"])

    def test_claim_and_evidence_are_exact_not_normalized(self):
        row = assessed(response(claimQuote="DID NOT IMPROVE SURVIVAL", evidenceQuote="No  survival improvement"))
        self.assertTrue(row["agreement"])
        self.assertFalse(row["claimQuoteValid"] or row["evidenceQuoteValid"])

    def test_abstention_is_not_agreement_and_empty_evidence_is_permitted(self):
        row = assessed(response("not-enough-evidence", evidenceQuote=""))
        metrics = s.summarize([row])
        self.assertTrue(row["assessed"] and row["schema"] and row["quote"] and row["abstained"])
        self.assertFalse(row["agreement"])
        self.assertEqual((metrics["FN"], metrics["abstentions"], metrics["coverage"]["value"], metrics["decisiveCoverage"]["value"]), (1, 1, 1, 0))

    def test_empty_evidence_not_allowed_for_decisive_verdict(self):
        row = assessed(response(evidenceQuote=""))
        self.assertTrue(row["schema"] and row["agreement"])
        self.assertFalse(row["quote"])

    def test_reason_schema_limit_and_instruction_limit_are_separate(self):
        row = assessed(response(reason="x" * 281))
        self.assertTrue(row["schema"] and row["jointAgreement"])
        self.assertFalse(row["reasonInstructionCompliant"])
        row = assessed(response(reason="x" * 1001))
        self.assertFalse(row["schema"])
        self.assertTrue(row["agreement"])

    def test_missing_replies_and_abstentions_remain_planned_denominator(self):
        gold_correct = {**GOLD, "label": "Correct"}
        rows = [assessed(), assessed(response("supported"), gold=gold_correct),
                s.score_attempt(None, CASE, GOLD, ATTEMPT)[0],
                assessed(response("not-enough-evidence", evidenceQuote=""), gold=gold_correct)]
        metrics = s.summarize(rows)
        self.assertEqual((metrics["plannedAttempts"], metrics["TP"], metrics["FP"], metrics["FN"], metrics["TN"]), (4, 1, 0, 1, 1))
        self.assertEqual(metrics["accuracy"]["value"], .5)
        self.assertEqual(metrics["specificity"]["value"], .5)
        self.assertEqual(metrics["precision"]["value"], 1)
        self.assertEqual(metrics["recall"]["value"], .5)
        self.assertAlmostEqual(metrics["f1"]["value"], 2 / 3)
        self.assertEqual(metrics["negativeUnresolved"], 1)

    def test_false_alarm_and_empty_denominator_semantics(self):
        rows = [assessed(response("unsupported"), gold={**GOLD, "label": "Correct"})]
        metrics = s.summarize(rows)
        self.assertEqual(metrics["falseAlarmRate"]["value"], 1)
        self.assertEqual(metrics["specificity"]["value"], 0)
        self.assertIsNone(metrics["recall"]["value"])
        self.assertIsNone(s.summarize([])["accuracy"]["value"])

    def test_oversized_reply_is_retained_hashed_but_unassessed(self):
        raw = b"x" * (s.MAX_RESPONSE_BYTES + 1)
        row = assessed(raw=raw)
        self.assertEqual(row["captureStatus"], "oversized")
        self.assertEqual(row["responseSha256"], s.digest(raw))
        self.assertIsNone(row["parseError"])
        self.assertFalse(row["assessed"])

    def test_exact_mcnemar_known_examples(self):
        self.assertEqual(s.exact_mcnemar(0, 0), 1)
        self.assertEqual(s.exact_mcnemar(0, 2), .5)
        self.assertEqual(s.exact_mcnemar(0, 5), .0625)
        self.assertEqual(s.exact_mcnemar(3, 3), 1)

    def test_bootstrap_preserves_paired_clusters_and_is_seeded(self):
        records = []
        for index in range(3):
            for arm in s.ARMS:
                row = assessed(attempt={"attempt": f"{index + 1:02d}-{arm}", "ordinal": index + 1, "arm": arm})
                row["family"] = f"fixture_{index}"
                row["id"] = f"case_{index:012x}"
                records.append(row)
        result = s.bootstrap(records, iterations=100, seed=6205)
        self.assertEqual(result, s.bootstrap(records, iterations=100, seed=6205))
        self.assertEqual(result["metrics"]["accuracy"]["raiMinusGeneric"], {"estimate": 0, "lower95": 0, "upper95": 0, "validResamples": 100, "undefinedResamples": 0})
        self.assertEqual(s.discordance(records)["bothAgree"], 3)
        self.assertEqual(s.quantile([0, 1], .25), .25)

    def test_undefined_bootstrap_precision_stays_unavailable(self):
        rows = []
        for arm in s.ARMS:
            rows.append(assessed(response("supported"), gold={**GOLD, "label": "Correct"}, attempt={"attempt": "01-" + arm, "ordinal": 1, "arm": arm}))
        result = s.bootstrap(rows, iterations=10)
        value = result["metrics"]["precision"]["raiMinusGeneric"]
        self.assertEqual(value["undefinedResamples"], 10)
        self.assertIsNone(value["estimate"])
        self.assertIsNone(value["lower95"])

    def test_real_frozen_input_verification_never_reads_responses(self):
        original = Path.read_bytes
        def guarded(path):
            self.assertNotIn("responses", path.parts)
            self.assertNotIn("captures", path.parts)
            return original(path)
        with patch.object(Path, "read_bytes", guarded):
            manifest, plan, cases, gold = s.frozen_bundle()
        self.assertEqual((len(plan), len(cases), len(gold), manifest["cases"]), (60, 30, 30, 30))

    def test_full_export_with_only_synthetic_temp_responses_retains_30_each(self):
        plan, cases, gold = [], {}, {}
        for ordinal in range(1, 31):
            identifier = f"case_{ordinal:012x}"
            cases[identifier] = {**CASE, "id": identifier}
            gold[identifier] = {**GOLD, "id": identifier, "family": f"fixture_{(ordinal + 1) // 2}", "label": "Correct" if ordinal % 2 else "Incorrect"}
            for arm in s.ARMS:
                plan.append({"attempt": f"{ordinal:02d}-{arm}", "ordinal": ordinal, "arm": arm, "id": identifier})
        manifest = {"scope": "synthetic fixture only", "modelObserved": "none", "remoteBackendCommit": None, "scoring": {"bootstrap": {"iterations": 5, "seed": 6205}}}
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "responses").mkdir()
            for arm in s.ARMS:
                value = response("supported")
                (root / "responses" / f"01-{arm}.txt").write_bytes(s.encode(value))
            with patch.object(s, "frozen_bundle", return_value=(manifest, plan, cases, gold)):
                report = s.write_outputs(root)
            self.assertEqual(report["plannedAttempts"], 60)
            for arm in s.ARMS:
                self.assertEqual(report["conditions"][arm]["overall"]["plannedAttempts"], 30)
                self.assertEqual(report["conditions"][arm]["overall"]["missingAttempts"], 29)
                self.assertEqual(report["conditions"][arm]["overall"]["accuracy"]["value"], 1 / 30)
            rows = list(__import__("csv").DictReader(io_text(root / "per-case.csv")))
            self.assertEqual(len(rows), 60)
            with self.assertRaisesRegex(s.ScoringError, "score-output-already-exists"):
                s.write_outputs(root)


def io_text(path):
    import io
    return io.StringIO(path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
