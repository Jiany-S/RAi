"""Synthetic-only study preparation/capture/scoring tests; no downloads or model calls."""
import copy
import csv
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import citation_review_study_data as data
import citation_review_study_score as scorer

pilot = data.pilot


def fixture(families, groups):
    experiment, annotations, metadata = [], [], {}
    for family, arxiv in families.items():
        for number in range(groups):
            qid = str(int(family.split("_")[1]) * 100 + number)
            original = f'PRIVATE_CONTEXT {family} {number}: "works" 😀.\nWith bounds.'
            twisted = original.replace("works", "fails")
            passage = f'PRIVATE_PASSAGE {family} {number}: works 😀, with qualifications.'
            annotations.append(dict(Qasa_id=qid, Qasa_paper_id=family, Question="EVALUATOR_ONLY_QUESTION", Composition=original,
                                    Cited_content=passage, Twisted_composition=twisted, Twist_category="Opposite",
                                    Twist_reason="EVALUATOR_ONLY_REASON", Modified_composition=original))
            metadata[qid] = {"paper_id": family, "arxiv_id": arxiv, "title": "Synthetic ML " + family}
            for label, context in (("Correct", original), ("Incorrect", twisted)):
                experiment.append(dict(Citation_context=context, Cited_content=passage, Label=label, Twist_category="Opposite"))
    return experiment, annotations, metadata


def tsv(rows):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]), delimiter="\t")
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode()


NEW = {"paper_10": "1506.06579", "paper_11": "1602.07360", "paper_12": "1511.07247"}


def response(inputs, gold):
    labels = {row["id"]: row for row in gold}
    return {"assessments": [{"id": row["id"], "verdict": "supported" if labels[row["id"]]["label"] == "Correct" else "partially-supported",
                            "claimQuote": row["citationContext"], "evidenceQuote": row["citedPassage"], "reason": "PRIVATE_REASON"}
                           for row in inputs]}


class StudyTests(unittest.TestCase):
    def setUp(self):
        (ROOT / "results").mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=ROOT / "results", prefix="synthetic-study-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.bundle = self.root / "bundle"

    def make_bundle(self, tools=False):
        old_exp, old_ann, old_meta = fixture(pilot.FAMILIES, 2)
        old_inputs, old_gold, _ = pilot.select(old_exp, old_ann, old_meta, pilot.FAMILIES, 2)
        exp, ann, meta = fixture(NEW, 4)
        raw_sources = {"experiment.tsv": tsv(exp), "annotations.tsv": tsv(ann), "qasa.json": pilot.encode(meta),
                       "README.md": b"license: cc-by-4.0", "QASA-LICENSE": b"MIT License"}
        def prompt(name):
            path = self.root / (name + ".txt")
            raw = ("Synthetic " + name + " prompt. No model call.").encode()
            path.write_bytes(raw)
            return {"path": path.relative_to(ROOT).as_posix(), "bytes": len(raw), "sha256": pilot.digest(raw)}
        specification = {"version": data.PLAN_VERSION, "validationFamilies": NEW,
            "conditions": [{"id": "generic", "promptFile": prompt("generic"), "toolPacket": tools},
                           {"id": "staged", "promptFile": prompt("staged"), "toolPacket": False,
                            "stage1PromptFile": prompt("stage1"), "stage1Input": "evidence"}],
            "attempts": [{"id": condition + "-" + dataset, "condition": condition, "dataset": dataset}
                         for condition in ("generic", "staged") for dataset in data.DATASETS]}
        plan_path = self.root / "plan.json"
        plan_path.write_bytes(pilot.encode(specification))
        with mock.patch.object(data, "sources", return_value=raw_sources), mock.patch.object(data.strict, "load_bundle", return_value=(old_inputs, old_gold, {"manifestSha256": "synthetic"})):
            prepared = data.prepare(plan_path, self.root / "unused-pilot", self.bundle)
        if tools:
            specification["toolPackets"] = {}
            specification["toolSources"] = ["scripts/prepare-sciciteval-pilot.py"]
            for name in data.DATASETS:
                path = self.bundle / "datasets" / name / "tool_packet.json"
                reviewer_raw = path.with_name("reviewer_packet.json").read_bytes()
                cases = data.strict.response_json(reviewer_raw)
                packet = {"schemaVersion": "rai-passage-study-tools@1", "inputSha256": pilot.digest(reviewer_raw),
                          "corpusSha256": pilot.digest(json.dumps(cases, ensure_ascii=False, separators=(",", ":")).encode()),
                          "caseIds": [row["id"] for row in cases], "limits": {}, "policy": {"version": "context-prefix-search-and-ledger@1"}}
                raw = pilot.encode(packet)
                path.write_bytes(raw)
                specification["toolPackets"][name] = {"path": path.relative_to(ROOT).as_posix(), "bytes": len(raw), "sha256": pilot.digest(raw)}
            plan_path.write_bytes(pilot.encode(specification))
        frozen = data.freeze(plan_path, self.bundle)
        return specification, plan_path, frozen["manifestSha256"], prepared

    def test_inventory_counts_exact_bounded_complete_groups_without_text_or_gold(self):
        exp, ann, meta = fixture(NEW, 4)
        exp[0]["Citation_context"] += " "  # No fuzzy join; first group becomes incomplete.
        ann[1]["Cited_content"] = "X" * 4000
        for row in exp:
            if row["Citation_context"] in (ann[1]["Composition"], ann[1]["Twisted_composition"]):
                row["Cited_content"] = ann[1]["Cited_content"]
        report = data.inventory(exp, ann, meta, (10, 11, 12))
        self.assertEqual([row["eligibleCompleteGroups"] for row in report["families"]], [2, 4, 4])
        self.assertNotIn("PRIVATE_", json.dumps(report))
        self.assertNotIn("Correct", json.dumps(report))

    def test_development_partition_is_complementary_balanced_and_preserves_exact_text_ids(self):
        exp, ann, meta = fixture(pilot.FAMILIES, 2)
        inputs, gold, _ = pilot.select(exp, ann, meta, pilot.FAMILIES, 2)
        packets = data.development_packets(inputs, gold)
        self.assertEqual(packets, data.development_packets(inputs, list(reversed(gold))))
        self.assertEqual({row["id"] for row in inputs}, {row["id"] for cases, _ in packets.values() for row in cases})
        for cases, labels in packets.values():
            self.assertEqual(len(cases), 6)
            self.assertEqual(sum(row["label"] == "Correct" for row in labels), 3)
            self.assertEqual(len({(row["family"], row["qasaId"]) for row in labels}), 6)
            self.assertEqual(cases, [row for row in inputs if row["id"] in {label["id"] for label in labels}])

    def test_validation_chooses_first_four_numeric_groups_one_alternating_record_each(self):
        exp, ann, meta = fixture(NEW, 5)
        inputs, gold, counts = data.validation_packet(exp, ann, meta, dict(reversed(list(NEW.items()))))
        self.assertEqual(counts, {family: 5 for family in NEW})
        self.assertEqual(len(inputs), 12)
        self.assertEqual(sum(row["label"] == "Correct" for row in gold), 6)
        self.assertEqual(len({row["qasaId"] for row in gold}), 12)
        self.assertTrue(all(int(row["qasaId"]) % 100 < 4 for row in gold))
        self.assertNotIn("EVALUATOR_ONLY", json.dumps(inputs))
        self.assertTrue(all(set(row) == {"id", "citationContext", "citedPassage"} for row in inputs))

    def test_two_phase_bundle_verifies_stage_withholding_and_refuses_any_overwrite(self):
        _plan, plan_path, manifest_hash, _prepared = self.make_bundle()
        manifest, datasets = data.load_bundle(self.bundle, manifest_hash)
        self.assertEqual([len(datasets[name][0]) for name in data.DATASETS], [6, 6, 12])
        for name in data.DATASETS:
            source = self.bundle / "datasets" / name
            evidence = data.strict.response_json((source / "evidence_packet.json").read_bytes())
            claims = data.strict.response_json((source / "claim_packet.json").read_bytes())
            self.assertTrue(all(set(row) == {"id", "citedPassage"} for row in evidence))
            self.assertTrue(all(set(row) == {"id", "citationContext"} for row in claims))
            self.assertEqual(data.strict.response_json((source / "schema.json").read_bytes()), pilot.schema(len(datasets[name][0])))
        with self.assertRaisesRegex(pilot.PreparationError, "STUDY_OUTPUT_EXISTS"):
            data.freeze(plan_path, self.bundle)
        self.assertEqual(len(manifest["attempts"]), 6)

    def test_tampered_prompt_tool_input_schema_source_or_manifest_is_refused(self):
        _plan, _path, manifest_hash, _prepared = self.make_bundle(tools=True)
        manifest, _datasets = data.load_bundle(self.bundle, manifest_hash)
        paths = ["prompts/generic.txt", "datasets/dev_a/reviewer_packet.json", "datasets/dev_a/claim_packet.json",
                 "datasets/dev_a/schema.json", "datasets/dev_a/tool_packet.json", "upstream/qasa.json", "evaluator/frozen-plan.json"]
        for name in paths:
            path = self.bundle / name
            original = path.read_bytes()
            path.write_bytes(original + b" ")
            with self.assertRaisesRegex(pilot.PreparationError, "STUDY_ARTIFACT_MISMATCH"):
                data.load_bundle(self.bundle, manifest_hash)
            path.write_bytes(original)
        with self.assertRaisesRegex(pilot.PreparationError, "STUDY_MANIFEST_MISMATCH"):
            data.load_bundle(self.bundle, "0" * 64)
        # Verify source/code pins without editing any real source file.
        with mock.patch.object(data.pilot, "canonical_source", return_value=b"different code"):
            with self.assertRaisesRegex(pilot.PreparationError, "STUDY_CODE_MISMATCH"):
                data.load_bundle(self.bundle, manifest_hash)

    def test_tool_packets_cannot_bind_a_different_reviewer_corpus_or_order(self):
        _plan, _path, manifest_hash, _prepared = self.make_bundle(tools=True)
        manifest, _datasets = data.load_bundle(self.bundle, manifest_hash)
        raw = (self.bundle / "datasets/dev_a/reviewer_packet.json").read_bytes()
        packet = data.strict.response_json((self.bundle / "datasets/dev_a/tool_packet.json").read_bytes())
        for field, value in (("inputSha256", "0" * 64), ("corpusSha256", "0" * 64), ("caseIds", list(reversed(packet["caseIds"])))):
            changed = {**packet, field: value}
            with self.assertRaisesRegex(pilot.PreparationError, "STUDY_TOOL_INPUT_MISMATCH"):
                data.verify_tool_packet(pilot.encode(changed), raw)
        self.assertEqual(manifest["toolPacketDatasets"], sorted(data.DATASETS))

    def test_every_missing_attempt_and_stage_stays_in_development_and_validation_denominators(self):
        _plan, _path, manifest_hash, _prepared = self.make_bundle()
        _manifest, datasets = data.load_bundle(self.bundle, manifest_hash)
        inputs, gold = datasets["dev_a"]
        raw_path = self.root / "first.txt"
        raw = pilot.encode(response(inputs, gold))
        raw_path.write_bytes(raw)
        scorer.capture(self.bundle, manifest_hash, {"staged-dev_a": raw_path}, {"staged-dev_a": pilot.digest(raw)})
        report = scorer.score(self.bundle, manifest_hash)
        self.assertEqual(report["expectedCaseJudgments"], 48)
        self.assertEqual(report["conditions"]["generic"]["byPhase"]["development"]["overall"]["expectedCases"], 12)
        self.assertEqual(report["conditions"]["generic"]["overall"]["unassessed"], 24)
        staged = report["conditions"]["staged"]
        self.assertEqual(staged["byPhase"]["development"]["overall"]["labelOnlyAgreement"], data.strict.ratio(6, 12))
        self.assertEqual(staged["byPhase"]["validation"]["overall"]["expectedCases"], 12)
        self.assertEqual(staged["workflowErrorAttempts"], 3)
        self.assertIn("stage1-missing", next(row for row in report["attempts"] if row["id"] == "staged-dev_a")["workflowErrors"])
        self.assertNotIn("PRIVATE_", json.dumps(report))
        self.assertEqual(report["rationaleAdjudication"]["status"], "PENDING")

    def test_first_capture_preserves_malformed_bytes_and_both_stages_without_repair_or_overwrite(self):
        _plan, _path, manifest_hash, _prepared = self.make_bundle()
        final, first = self.root / "final.txt", self.root / "stage1.txt"
        final.write_bytes(b'```json\n{}\n```\xff')
        first.write_bytes(b"Synthetic source-only notes")
        hashes = {"staged-validation": pilot.digest(final.read_bytes())}
        scorer.capture(self.bundle, manifest_hash, {"staged-validation": final}, hashes,
                       {"staged-validation": first}, {"staged-validation": pilot.digest(first.read_bytes())})
        self.assertEqual((self.bundle / "responses/staged-validation/final.txt").read_bytes(), final.read_bytes())
        with self.assertRaisesRegex(pilot.PreparationError, "STUDY_OUTPUT_EXISTS"):
            scorer.capture(self.bundle, manifest_hash, {"staged-validation": final}, hashes)
        report = scorer.score(self.bundle, manifest_hash)
        attempt = next(row for row in report["attempts"] if row["id"] == "staged-validation")
        self.assertEqual(attempt["workflowErrors"], [])
        self.assertEqual(attempt["score"]["overall"]["unassessed"], 12)
        self.assertEqual(attempt["score"]["diagnostics"]["jsonParseErrors"], 1)
        captured = self.bundle / "responses/staged-validation/final.txt"
        captured.write_bytes(captured.read_bytes() + b" ")
        with self.assertRaisesRegex(pilot.PreparationError, "STUDY_CAPTURE_MISMATCH"):
            scorer.score(self.bundle, manifest_hash)

    def test_partial_unsupported_abstention_duplicates_quotes_and_schema_are_separate_for_any_n(self):
        exp, ann, meta = fixture(NEW, 4)
        inputs, gold, _counts = data.validation_packet(exp, ann, meta, NEW)
        value = response(inputs, gold)
        rows = value["assessments"]
        rows[0]["verdict"] = "unsupported"
        rows[1].update(verdict="not-enough-evidence", evidenceQuote="")
        rows[2]["evidenceQuote"] = "PRIVATE_INVENTED_QUOTE"
        rows[3]["extra"] = "PRIVATE_EXTRA"
        rows.append(copy.deepcopy(rows[4]))
        rows[5]["verdict"] = "invalid"
        del rows[6]
        report = scorer.score_attempt(pilot.encode(value), inputs, gold)
        self.assertEqual(report["overall"]["expectedCases"], 12)
        self.assertEqual(report["overall"]["unassessed"], 3)
        self.assertEqual(report["overall"]["abstentions"], 1)
        self.assertEqual(report["overall"]["quoteErrorCases"], 1)
        self.assertEqual(report["overall"]["verdictCounts"]["unsupported"], 1)
        self.assertGreater(report["overall"]["verdictCounts"]["partially-supported"], 0)
        self.assertEqual(sum(report["overall"]["verdictCounts"].values()), 12)
        self.assertEqual(report["overall"]["labelOnlyAgreement"]["denominator"], 12)
        self.assertLess(report["overall"]["jointSchemaQuoteLabelAgreement"]["numerator"], report["overall"]["labelOnlyAgreement"]["numerator"])
        self.assertEqual(report["bySourceScope"][data.SOURCE_SCOPE]["expectedCases"], 12)
        self.assertNotIn("PRIVATE_", json.dumps(report))


if __name__ == "__main__":
    unittest.main()
