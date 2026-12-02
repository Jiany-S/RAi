"""Synthetic-only preparation tests; no downloads or inference."""
import copy
import csv
import importlib.util
import io
import json
from pathlib import Path
import unittest
import tempfile

SPEC = importlib.util.spec_from_file_location("pilot", Path(__file__).resolve().parents[2] / "scripts/prepare-sciciteval-pilot.py")
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)
SCORER_SPEC = importlib.util.spec_from_file_location("pilot_scoring", Path(__file__).resolve().parents[2] / "scripts/score-sciciteval-pilot.py")
scorer = importlib.util.module_from_spec(SCORER_SPEC)
SCORER_SPEC.loader.exec_module(scorer)


def fixture():
    annotations, experiment, metadata = [], [], {}
    families = {"paper_1": "1000.00001", "paper_3": "1000.00003"}
    for paper, arxiv in families.items():
        for number in range(2):
            qid = str(int(paper.split("_")[1]) * 10 + number)
            original = f'Paper {paper} method "{number}"\tworks 😀.\nNext line.'
            twisted = original.replace("works", "fails")
            evidence = f'Method "{number}" in {paper} works 😀.\nWith qualifications.'
            annotation = dict(Qasa_id=qid, Qasa_paper_id=paper, Question="EVALUATOR_ONLY_QUESTION", Composition=original,
                              Cited_content=evidence, Twisted_composition=twisted, Twist_category="Opposite",
                              Twist_reason="EVALUATOR_ONLY_REASON", Modified_composition=original)
            annotations.append(annotation)
            metadata[qid] = {"paper_id": paper, "arxiv_id": arxiv}
            for label, context in [("Correct", original), ("Incorrect", twisted)]:
                experiment.append(dict(Citation_context=context, Cited_content=evidence, Label=label, Twist_category="Opposite"))
    return experiment, annotations, metadata, families


class PilotTests(unittest.TestCase):
    def test_repository_line_endings_do_not_change_effective_prompts_or_source_hashes(self):
        exp, ann, meta, families = fixture()
        inputs, _, _ = pilot.select(exp, ann, meta, families, 2)
        paths = ["plugins/rai-citation-review/skills/review-citations/SKILL.md",
                 "plugins/rai-citation-review/skills/review-citations/references/policy.md", "docs/citation-review-research.md"]
        with tempfile.TemporaryDirectory() as directory:
            roots = [Path(directory) / name for name in ("lf", "crlf")]
            for path in paths:
                lf = pilot.canonical_source((pilot.ROOT / path).read_bytes())
                for root, raw in zip(roots, (lf, lf.replace(b"\n", b"\r\n"))):
                    target = root / path
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(raw)
            self.assertEqual(pilot.prompts(inputs, roots[0]), pilot.prompts(inputs, roots[1]))
        preparer_lf = pilot.canonical_source(Path(pilot.__file__).read_bytes())
        self.assertEqual(pilot.digest(preparer_lf), pilot.digest(pilot.canonical_source(preparer_lf.replace(b"\n", b"\r\n"))))

    def test_csv_preserves_tabs_quotes_newlines_and_unicode_exactly(self):
        stream = io.StringIO(newline="")
        writer = csv.DictWriter(stream, fieldnames=["first", "second"], delimiter="\t")
        writer.writeheader()
        record = {"first": 'a\t"b"\n😀', "second": "é\r\nnext"}
        writer.writerow(record)
        self.assertEqual(pilot.rows(stream.getvalue().encode(), ["first", "second"]), [record])
        with self.assertRaisesRegex(pilot.PreparationError, "HEADER"):
            pilot.rows(stream.getvalue().encode(), ["second", "first"])

    def test_deterministic_complete_families_and_no_gold_side_channels(self):
        exp, ann, meta, families = fixture()
        inputs, gold, selection = pilot.select(exp, ann, meta, families, 2)
        reversed_inputs, _, reversed_selection = pilot.select(list(reversed(exp)), ann, meta, families, 2)
        self.assertEqual((inputs, selection), (reversed_inputs, reversed_selection))
        self.assertEqual(len(inputs), 8)
        self.assertTrue(all(set(row) == {"id", "citationContext", "citedPassage"} for row in inputs))
        self.assertNotIn("EVALUATOR_ONLY", json.dumps(inputs))
        self.assertTrue(all(row["id"].startswith("case_") for row in inputs))
        for group in selection["selectedQasaGroups"]:
            siblings = [row for row in gold if row["family"] == group["family"] and row["qasaId"] == group["qasaId"]]
            self.assertEqual({row["label"] for row in siblings}, {"Correct", "Incorrect"})
        by_id = {row["id"]: row for row in inputs}
        for row in gold:
            self.assertEqual(pilot.digest(by_id[row["id"]]["citedPassage"].encode()), row["passageSha256"])

    def test_ambiguous_or_mismatched_families_cannot_publish_partial_selection(self):
        exp, ann, meta, families = fixture()
        ann.append(copy.deepcopy(ann[0]))
        with self.assertRaisesRegex(pilot.PreparationError, "INSUFFICIENT"):
            pilot.select(exp, ann, meta, families, 2)
        exp, ann, meta, families = fixture()
        meta[ann[0]["Qasa_id"]]["paper_id"] = "foreign"
        with self.assertRaisesRegex(pilot.PreparationError, "INSUFFICIENT"):
            pilot.select(exp, ann, meta, families, 2)

    def test_output_requires_every_id_once_strict_fields_and_exact_quotes(self):
        exp, ann, meta, families = fixture()
        inputs, _, _ = pilot.select(exp, ann, meta, families, 2)
        response = {"assessments": [{"id": row["id"], "verdict": "not-enough-evidence", "claimQuote": row["citationContext"],
                                    "evidenceQuote": "", "reason": "Synthetic abstention."} for row in inputs]}
        self.assertEqual(pilot.validate_response(response, inputs), {"assessments": 8, "abstentions": 8})
        for mutation in ("missing", "duplicate", "extra", "quote", "empty-supported"):
            changed = copy.deepcopy(response)
            if mutation == "missing": changed["assessments"].pop()
            if mutation == "duplicate": changed["assessments"].append(changed["assessments"][0])
            if mutation == "extra": changed["assessments"][0]["label"] = "Correct"
            if mutation == "quote": changed["assessments"][0]["evidenceQuote"] = "invented passage"
            if mutation == "empty-supported": changed["assessments"][0]["verdict"] = "supported"
            with self.assertRaises(pilot.PreparationError): pilot.validate_response(changed, inputs)
        with self.assertRaisesRegex(pilot.PreparationError, "DUPLICATE_JSON_KEY"):
            pilot.parse_json('{"assessments":[],"assessments":[]}')

    def test_conditions_share_identical_inputs_and_schema_without_unavailable_tools(self):
        exp, ann, meta, families = fixture()
        inputs, _, _ = pilot.select(exp, ann, meta, families, 2)
        conditions, provenance = pilot.prompts(inputs)
        self.assertEqual(conditions["generic"].split("Return only strict JSON", 1)[1], conditions["rai"].split("Return only strict JSON", 1)[1])
        self.assertNotIn("rai_review_", conditions["rai"])
        self.assertEqual(set(provenance["sourceSha256"]), {"skill", "policy", "research"})
        self.assertNotEqual(pilot.digest(conditions["generic"].encode()), pilot.digest(conditions["rai"].encode()))


class ScoringTests(unittest.TestCase):
    def setUp(self):
        exp, ann, meta, families = fixture()
        self.inputs, self.gold, _ = pilot.select(exp, ann, meta, families, 2)
        gold_by_id = {row["id"]: row for row in self.gold}
        self.response = {"assessments": [{"id": row["id"], "verdict": "supported" if gold_by_id[row["id"]]["label"] == "Correct" else "partially-supported",
            "claimQuote": row["citationContext"], "evidenceQuote": row["citedPassage"], "reason": "PRIVATE_RATIONALE_TEXT"} for row in self.inputs]}

    def score(self, response):
        return scorer.score_condition(pilot.encode(response), self.inputs, self.gold)

    def test_label_only_and_joint_metrics_separate_quote_and_schema_failures(self):
        base = self.score(self.response)
        self.assertEqual({key: base["overall"][key] for key in ("TP", "FP", "FN", "TN")}, {"TP": 4, "FP": 0, "FN": 0, "TN": 4})
        bad_quote = copy.deepcopy(self.response)
        bad_quote["assessments"][0]["evidenceQuote"] = "PRIVATE_INVENTED_QUOTE"
        quote_report = self.score(bad_quote)
        self.assertEqual(quote_report["overall"]["labelOnlyAgreement"], {"numerator": 8, "denominator": 8, "value": 1.0})
        self.assertEqual(quote_report["overall"]["jointSchemaQuoteLabelAgreement"]["numerator"], 7)
        self.assertEqual(quote_report["overall"]["quoteErrorCases"], 1)
        self.assertTrue(quote_report["strictResponseSchemaValid"])
        bad_schema = copy.deepcopy(self.response)
        bad_schema["assessments"][0]["extra"] = "PRIVATE_EXTRA_FIELD"
        schema_report = self.score(bad_schema)
        self.assertEqual(schema_report["overall"]["labelOnlyAgreement"]["numerator"], 8)
        self.assertEqual(schema_report["overall"]["jointSchemaQuoteLabelAgreement"]["numerator"], 7)
        self.assertFalse(schema_report["strictResponseSchemaValid"])
        self.assertEqual(schema_report["diagnostics"]["schemaErrorRecords"], 1)

    def test_duplicate_missing_invalid_and_abstained_cases_keep_full_denominators(self):
        incorrect = [row["id"] for row in self.gold if row["label"] == "Incorrect"]
        changed = copy.deepcopy(self.response)
        rows = changed["assessments"]
        rows.append(copy.deepcopy(next(row for row in rows if row["id"] == incorrect[0])))
        changed["assessments"] = [row for row in rows if row["id"] != incorrect[1]]
        for row in changed["assessments"]:
            if row["id"] == incorrect[2]: row.update(verdict="not-enough-evidence", evidenceQuote="")
            if row["id"] == incorrect[3]: row["verdict"] = "maybe"
        report = self.score(changed)
        totals = report["overall"]
        self.assertEqual((totals["expectedCases"], totals["TP"], totals["FN"], totals["unassessed"], totals["abstentions"], totals["unresolved"]), (8, 0, 4, 3, 1, 4))
        self.assertEqual(totals["labelOnlyAgreement"]["denominator"], 8)
        self.assertEqual(totals["detectedIncorrect"]["denominator"], 4)
        self.assertEqual(report["diagnostics"]["duplicateExpectedIds"], 1)
        self.assertEqual(report["diagnostics"]["missingExpectedIds"], 1)
        self.assertEqual(report["diagnostics"]["invalidVerdictCases"], 1)
        self.assertEqual(sum(row["expectedCases"] for row in report["byFamily"].values()), 8)

    def test_malformed_json_and_duplicate_json_keys_never_reparse_or_salvage(self):
        for raw in (b"```json\n{}\n```", b'{"assessments":[],"assessments":[]}', b"{broken"):
            report = scorer.score_condition(raw, self.inputs, self.gold)
            self.assertEqual(report["overall"]["unassessed"], 8)
            self.assertEqual(report["overall"]["FN"], 4)
            self.assertEqual(report["overall"]["labelOnlyAgreement"]["numerator"], 0)
            self.assertEqual(report["diagnostics"]["jsonParseErrors"], 1)

    def test_utf16_utf32_and_invalid_utf8_responses_are_wholly_unassessed(self):
        valid_json = json.dumps(self.response)
        for raw in (valid_json.encode("utf-16"), valid_json.encode("utf-32"), b'{"assessments":[],"notes":"\xff"}'):
            report = scorer.score_condition(raw, self.inputs, self.gold)
            self.assertEqual(report["overall"]["unassessed"], 8)
            self.assertEqual(report["overall"]["FN"], 4)
            self.assertEqual(report["overall"]["labelOnlyAgreement"]["numerator"], 0)
            self.assertEqual(report["diagnostics"]["jsonParseErrors"], 1)

    def test_non_json_numeric_constants_in_any_field_reject_the_entire_response(self):
        for constant in ("NaN", "Infinity", "-Infinity"):
            for placement in ("reason", "extra"):
                with self.subTest(constant=constant, placement=placement):
                    text = json.dumps(self.response)
                    if placement == "reason":
                        text = text.replace('"PRIVATE_RATIONALE_TEXT"', constant, 1)
                    else:
                        text = text[:-1] + ', "extra": ' + constant + '}'
                    report = scorer.score_condition(text.encode(), self.inputs, self.gold)
                    self.assertEqual(report["overall"]["unassessed"], 8)
                    self.assertEqual(report["overall"]["FN"], 4)
                    self.assertEqual(report["overall"]["labelOnlyAgreement"]["numerator"], 0)
                    self.assertEqual(report["diagnostics"]["jsonParseErrors"], 1)
        valid = copy.deepcopy(self.response)
        valid["assessments"][0]["reason"] = "NaN, Infinity and -Infinity inside a JSON string are data."
        self.assertTrue(self.score(valid)["strictResponseSchemaValid"])

    def test_false_alarms_unknown_ids_and_aggregate_privacy_are_explicit(self):
        changed = copy.deepcopy(self.response)
        correct_id = next(row["id"] for row in self.gold if row["label"] == "Correct")
        incorrect_id = next(row["id"] for row in self.gold if row["label"] == "Incorrect")
        for row in changed["assessments"]:
            if row["id"] == correct_id: row["verdict"] = "unsupported"
            if row["id"] == incorrect_id: row["verdict"] = "supported"
        unknown = copy.deepcopy(changed["assessments"][0])
        unknown["id"] = "case_ffffffffffff"
        changed["assessments"].append(unknown)
        result = scorer.paired_score(pilot.encode(changed), pilot.encode(self.response), self.inputs, self.gold, {"manifestSha256": "synthetic"})
        report = result["conditions"]["generic"]
        self.assertEqual((report["overall"]["TP"], report["overall"]["FP"], report["overall"]["FN"]), (3, 1, 1))
        self.assertEqual(report["overall"]["falseAlarms"]["denominator"], 4)
        self.assertEqual(report["diagnostics"]["unknownIdRecords"], 1)
        self.assertNotIn("PRIVATE_", json.dumps(result))
        for row in self.inputs:
            self.assertNotIn(row["citationContext"], json.dumps(result))
            self.assertNotIn(row["id"], json.dumps(result))
        self.assertIsNone(result["rationaleAdjudication"]["unsupportedAssertionCount"])
        self.assertEqual(result["rationaleAdjudication"]["status"], "PENDING")

    def test_frozen_bundle_hashes_reject_tampered_input_gold_prompts_and_manifest(self):
        inputs, gold = [], []
        for index in range(12):
            case = {"id": f"case_{index:012x}", "citationContext": f"SYNTHETIC_CONTEXT_{index}", "citedPassage": f"SYNTHETIC_PASSAGE_{index}"}
            inputs.append(case)
            gold.append({"id": case["id"], "label": "Correct" if index % 2 else "Incorrect", "family": list(pilot.FAMILIES)[index // 4],
                         "contextSha256": pilot.digest(case["citationContext"].encode()), "passageSha256": pilot.digest(case["citedPassage"].encode())})
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            artifacts = {"reviewer/reviewer_packet.json": pilot.encode(inputs), "evaluator/gold.json": pilot.encode(gold), "reviewer/output-schema.json": pilot.encode(pilot.schema(12)),
                         "reviewer/generic-prompt.txt": b"A competent synthetic generic prompt, not JSON.", "reviewer/rai-prompt.txt": b"A synthetic workflow prompt, not JSON."}
            manifest = {"version": pilot.VERSION, "cases": 12, "artifacts": {name: {"bytes": len(raw), "sha256": pilot.digest(raw)} for name, raw in artifacts.items()}}
            raw_manifest = pilot.encode(manifest)
            for name, raw in {**artifacts, "evaluator/manifest.json": raw_manifest}.items():
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(raw)
            manifest_hash = pilot.digest(raw_manifest)
            self.assertEqual(scorer.load_bundle(root, manifest_hash)[:2], (inputs, gold))
            packet = root / "reviewer/reviewer_packet.json"
            packet.write_bytes(packet.read_bytes() + b" ")
            with self.assertRaisesRegex(scorer.pilot.PreparationError, "ARTIFACT_MISMATCH"):
                scorer.load_bundle(root, manifest_hash)
            packet.write_bytes(artifacts["reviewer/reviewer_packet.json"])
            gold_path = root / "evaluator/gold.json"
            gold_path.write_bytes(gold_path.read_bytes() + b" ")
            with self.assertRaisesRegex(scorer.pilot.PreparationError, "ARTIFACT_MISMATCH"):
                scorer.load_bundle(root, manifest_hash)
            gold_path.write_bytes(artifacts["evaluator/gold.json"])
            for name in ("reviewer/generic-prompt.txt", "reviewer/rai-prompt.txt"):
                prompt_path = root / name
                prompt_path.write_bytes(artifacts[name] + b" ")
                with self.assertRaisesRegex(scorer.pilot.PreparationError, "ARTIFACT_MISMATCH"):
                    scorer.load_bundle(root, manifest_hash)
                prompt_path.write_bytes(artifacts[name])
            (root / "evaluator/manifest.json").write_bytes(raw_manifest + b" ")
            with self.assertRaisesRegex(scorer.pilot.PreparationError, "MANIFEST_MISMATCH"):
                scorer.load_bundle(root, manifest_hash)


if __name__ == "__main__":
    unittest.main()
