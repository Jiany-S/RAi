"""Offline exploratory study packets. Existing frozen pilot preparation stays unchanged."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "results/sciciteval-prompt-study-v1"
PILOT_DIR = ROOT.parents[1] / "rai-development-pilot/RAi/results/sciciteval-development-pilot-v2"
VERSION = "sciciteval-prompt-study@1"
CANDIDATES = (4, 5, 9, 10, 11, 12, 14, 15, 17, 18, 19, 20, 21, 22, 24)
PLAN_VERSION = "citation-review-study-plan@1"
DATASETS = ("dev_a", "dev_b", "validation")
MAX_PACKET_BYTES = 40_000
SOURCE_SCOPE = "supplied-cited-passage-only"
CODE = ("scripts/citation_review_study_data.py", "scripts/citation_review_study_score.py",
        "scripts/prepare-sciciteval-pilot.py", "scripts/score-sciciteval-pilot.py")
POLICY = ("plugins/rai-citation-review/skills/review-citations/SKILL.md",
          "plugins/rai-citation-review/skills/review-citations/references/policy.md", "docs/citation-review-research.md")


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded


pilot = module("study_pilot_preparation", "prepare-sciciteval-pilot.py")
strict = module("study_pilot_scoring", "score-sciciteval-pilot.py")
require = pilot.require


def bounded(path, limit):
    require(path.is_file() and not path.is_symlink(), "STUDY_FILE_REQUIRED")
    return strict.bounded(path, limit)


def sources(directory):
    """Use already acquired, license-checked pinned bytes; never download or change them."""
    result = {}
    for name, (_url, limit, expected) in pilot.ASSETS.items():
        raw = bounded(directory / "upstream" / name, limit)
        require(pilot.digest(raw) == expected, "STUDY_SOURCE_HASH_MISMATCH")
        result[name] = raw
    require("license: cc-by-4.0" in result["README.md"].decode("utf-8"), "LICENSE_MISMATCH")
    require("MIT License" in result["QASA-LICENSE"].decode("utf-8"), "LICENSE_MISMATCH")
    return result


def source_rows(raw):
    return (
        pilot.rows(raw["experiment.tsv"], ["Citation_context", "Cited_content", "Label", "Twist_category"]),
        pilot.rows(raw["annotations.tsv"], ["Qasa_id", "Qasa_paper_id", "Question", "Composition", "Cited_content", "Twisted_composition", "Twist_category", "Twist_reason", "Modified_composition"]),
        pilot.parse_json(raw["qasa.json"]),
    )


def inventory(experiment, annotations, metadata, candidates=CANDIDATES):
    """Return identity metadata/counts only; do not expose contexts, labels or individual rows."""
    records = []
    for number in candidates:
        family = f"paper_{number}"
        rows = [row for row in metadata.values() if row.get("paper_id") == family]
        arxiv_ids = sorted({row["arxiv_id"] for row in rows})
        titles = sorted({row["title"] for row in rows})
        require(len(arxiv_ids) == len(titles) == 1, "STUDY_FAMILY_METADATA_AMBIGUOUS")
        _inputs, _gold, selection = pilot.select(
            experiment, annotations, metadata, {family: arxiv_ids[0]}, per_family=0
        )
        records.append({"family": family, "arxivId": arxiv_ids[0], "title": titles[0],
                        "qasaRecords": len(rows), "eligibleCompleteGroups": selection["eligibleGroupsByFamily"][family]})
    return {"version": VERSION, "scope": "metadata-only; ML eligibility requires operator identity verification",
            "maxCaseBytes": pilot.MAX_CASE_BYTES, "upstreamRevisions": {"sciciteval": pilot.HF_REV, "qasa": pilot.QASA_REV},
            "families": records}


def exclusive(path, raw):
    require(path.resolve().is_relative_to((ROOT / "results").resolve()), "STUDY_OUTPUT_MUST_BE_IGNORED_RESULTS")
    require(not path.exists(), "STUDY_OUTPUT_EXISTS")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as output:
        output.write(raw)


def slug(value):
    require(type(value) is str and re.fullmatch(r"[a-z][a-z0-9_-]{0,63}", value), "STUDY_ID_INVALID")
    return value


def source_path(value):
    require(type(value) is str, "STUDY_SOURCE_PATH_INVALID")
    path = ROOT / value
    require(path.resolve().is_relative_to(ROOT.resolve()), "STUDY_SOURCE_PATH_INVALID")
    return path


def pinned(reference, limit):
    require(type(reference) is dict and set(reference) == {"path", "bytes", "sha256"}, "STUDY_PIN_INVALID")
    raw = bounded(source_path(reference["path"]), limit)
    require(type(reference["bytes"]) is int and len(raw) == reference["bytes"] and
            pilot.digest(raw) == reference["sha256"], "STUDY_PIN_MISMATCH")
    return raw


def plan(path):
    raw = bounded(path, 131072)
    value = strict.response_json(raw)
    require(type(value) is dict and set(value) <= {"version", "validationFamilies", "conditions", "attempts", "toolPackets", "toolSources"} and
            {"version", "validationFamilies", "conditions", "attempts"} <= set(value) and value["version"] == PLAN_VERSION, "STUDY_PLAN_INVALID")
    families = value["validationFamilies"]
    require(type(families) is dict and len(families) == 3 and all(re.fullmatch(r"paper_[0-9]+", key) and
            type(arxiv) is str and re.fullmatch(r"[0-9]{4}\.[0-9]{4,5}", arxiv) for key, arxiv in families.items()) and
            not set(families).intersection(pilot.FAMILIES), "STUDY_FAMILIES_INVALID")
    require(type(value["conditions"]) is list and 1 <= len(value["conditions"]) <= 16, "STUDY_CONDITIONS_INVALID")
    ids = set()
    for condition in value["conditions"]:
        require(type(condition) is dict and {"id", "promptFile", "toolPacket"} <= set(condition) and
                set(condition) <= {"id", "promptFile", "toolPacket", "stage1PromptFile", "stage1Input"}, "STUDY_CONDITIONS_INVALID")
        identifier = slug(condition["id"])
        require(identifier not in ids and type(condition["toolPacket"]) is bool, "STUDY_CONDITIONS_INVALID")
        ids.add(identifier)
        pinned(condition["promptFile"], 16384).decode("utf-8", errors="strict")
        require(("stage1PromptFile" in condition) == ("stage1Input" in condition), "STUDY_STAGE_PLAN_INVALID")
        if "stage1PromptFile" in condition:
            require(condition["stage1Input"] in ("evidence", "claim"), "STUDY_STAGE_PLAN_INVALID")
            pinned(condition["stage1PromptFile"], 16384).decode("utf-8", errors="strict")
    require(type(value["attempts"]) is list and 1 <= len(value["attempts"]) <= 256, "STUDY_ATTEMPTS_INVALID")
    seen = set()
    for attempt in value["attempts"]:
        require(type(attempt) is dict and set(attempt) == {"id", "condition", "dataset"}, "STUDY_ATTEMPTS_INVALID")
        identifier = slug(attempt["id"])
        require(identifier not in seen and attempt["condition"] in ids and attempt["dataset"] in DATASETS, "STUDY_ATTEMPTS_INVALID")
        seen.add(identifier)
    # Missing planned packets remain scoreable failures, but accidentally unplanned packets are refused.
    require(all({row["dataset"] for row in value["attempts"] if row["condition"] == identifier} == set(DATASETS)
                for identifier in ids), "STUDY_DATASET_PLAN_INCOMPLETE")
    return value, raw


def design(value):
    return {key: item for key, item in value.items() if key not in ("toolPackets", "toolSources")}


def development_packets(inputs, gold):
    groups = {}
    for row in gold:
        labels = groups.setdefault((row["family"], row["qasaId"]), {})
        require(row["label"] not in labels, "STUDY_DEVELOPMENT_GROUPS_INVALID")
        labels[row["label"]] = row["id"]
    by_id = {row["id"]: row for row in gold}
    require(len(inputs) == len(gold) == 12 and len(groups) == 6 and
            all(set(labels) == {"Correct", "Incorrect"} for labels in groups.values()), "STUDY_DEVELOPMENT_GROUPS_INVALID")
    partitions = {"dev_a": set(), "dev_b": set()}
    ordered = sorted(groups, key=lambda key: (int(key[0].split("_")[1]), int(key[1])))
    for index, key in enumerate(ordered):
        first = "Correct" if index % 2 == 0 else "Incorrect"
        partitions["dev_a"].add(groups[key][first])
        partitions["dev_b"].add(groups[key]["Incorrect" if first == "Correct" else "Correct"])
    return {name: ([row for row in inputs if row["id"] in selected],
                   [{**by_id[row["id"]], "sourceScope": SOURCE_SCOPE} for row in inputs if row["id"] in selected])
            for name, selected in partitions.items()}


def validation_packet(experiment, annotations, metadata, families):
    inputs, gold, counts = [], [], {}
    for family in sorted(families, key=lambda value: int(value.split("_")[1])):
        cases, labels, selection = pilot.select(experiment, annotations, metadata, {family: families[family]}, per_family=4)
        counts.update(selection["eligibleGroupsByFamily"])
        groups = sorted({row["qasaId"] for row in labels}, key=int)
        selected = {row["id"] for row in labels if row["label"] == ("Correct" if groups.index(row["qasaId"]) % 2 == 0 else "Incorrect")}
        inputs.extend(row for row in cases if row["id"] in selected)
        gold.extend({**row, "sourceScope": SOURCE_SCOPE} for row in labels if row["id"] in selected)
    inputs.sort(key=lambda row: pilot.digest((VERSION + row["id"]).encode()))
    require(len(inputs) == len(gold) == 12 and len({row["qasaId"] for row in gold}) == 12, "STUDY_VALIDATION_GROUPS_INVALID")
    require(len(pilot.encode(inputs)) <= MAX_PACKET_BYTES, "STUDY_PACKET_SIZE_LIMIT")
    return inputs, gold, counts


def code_pins(extra=()):
    paths = sorted(set(CODE + POLICY + tuple(extra)))
    return {name: pilot.digest(pilot.canonical_source(bounded(source_path(name), 1_000_000))) for name in paths}


def write_artifacts(directory, outputs):
    require(all(not (directory / name).exists() for name in outputs), "STUDY_OUTPUT_EXISTS")
    for name, raw in outputs.items():
        exclusive(directory / name, raw)


def prepare(plan_path, pilot_dir, directory):
    specification, _raw_plan = plan(plan_path)  # Verify predeclared prompt hashes before reading validation content.
    raw_sources = sources(pilot_dir)
    old_inputs, old_gold, old_binding = strict.load_bundle(pilot_dir)
    packets = development_packets(old_inputs, old_gold)
    inputs, gold, counts = validation_packet(*source_rows(raw_sources), specification["validationFamilies"])
    packets["validation"] = (inputs, gold)
    outputs = {f"upstream/{name}": raw for name, raw in raw_sources.items()}
    datasets = {}
    for name, (inputs, gold) in packets.items():
        prefix = f"datasets/{name}"
        outputs[prefix + "/reviewer_packet.json"] = pilot.encode(inputs)
        outputs[prefix + "/evidence_packet.json"] = pilot.encode([{key: row[key] for key in ("id", "citedPassage")} for row in inputs])
        outputs[prefix + "/claim_packet.json"] = pilot.encode([{key: row[key] for key in ("id", "citationContext")} for row in inputs])
        outputs[prefix + "/schema.json"] = pilot.encode(pilot.schema(len(inputs)))
        outputs[f"evaluator/{name}-gold.json"] = pilot.encode(gold)
        datasets[name] = {"cases": len(inputs), "families": sorted({row["family"] for row in gold}),
                          "scope": SOURCE_SCOPE, "gold": f"evaluator/{name}-gold.json",
                          "input": prefix + "/reviewer_packet.json", "schema": prefix + "/schema.json",
                          "evidenceInput": prefix + "/evidence_packet.json", "claimInput": prefix + "/claim_packet.json"}
    for condition in specification["conditions"]:
        outputs[f"prompts/{condition['id']}.txt"] = pinned(condition["promptFile"], 16384)
        if "stage1PromptFile" in condition:
            outputs[f"prompts/{condition['id']}-stage1.txt"] = pinned(condition["stage1PromptFile"], 16384)
    manifest = {"version": VERSION, "scope": "exploratory development/validation; not held-out or researcher-adjudicated",
                "designSha256": pilot.digest(pilot.encode(design(specification))), "datasets": datasets,
                "eligibleCompleteGroups": counts, "historicalPilot": old_binding,
                "batching": "Old12 repartitioned into complementary dev_a/dev_b calls; changed batching from original pilot.",
                "sourceCode": code_pins(), "repositoryHashPolicy": "CRLF/lone CR normalized to LF; effective artifacts exact bytes",
                "artifacts": {name: {"bytes": len(raw), "sha256": pilot.digest(raw)} for name, raw in outputs.items()},
                "attribution": "SciCiteVal: Liu, Zhou and Labbe (LREC 2026), CC BY 4.0; QASA: Lee et al. (ICML 2023), MIT. Selected opaque-ID passage packets; source text unchanged."}
    outputs["evaluator/data-manifest.json"] = pilot.encode(manifest)
    write_artifacts(directory, outputs)
    return {"status": "prepared", "datasets": {name: item["cases"] for name, item in datasets.items()},
            "dataManifestSha256": pilot.digest(outputs["evaluator/data-manifest.json"])}


def verified_artifacts(directory, manifest):
    require(set(CODE + POLICY) <= set(manifest["sourceCode"]), "STUDY_CODE_PINS_REQUIRED")
    values = {}
    for name, pin in manifest["artifacts"].items():
        path = directory / name
        require(path.resolve().is_relative_to(directory.resolve()), "STUDY_ARTIFACT_PATH_INVALID")
        raw = bounded(path, 5_000_000)
        require(len(raw) == pin["bytes"] and pilot.digest(raw) == pin["sha256"], "STUDY_ARTIFACT_MISMATCH")
        values[name] = raw
    for name, expected in manifest["sourceCode"].items():
        require(pilot.digest(pilot.canonical_source(bounded(source_path(name), 1_000_000))) == expected, "STUDY_CODE_MISMATCH")
    return values


def verify_tool_packet(raw, reviewer_raw):
    packet, cases = strict.response_json(raw), strict.response_json(reviewer_raw)
    corpus = json.dumps(cases, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    require(packet.get("schemaVersion") == "rai-passage-study-tools@1" and packet.get("inputSha256") == pilot.digest(reviewer_raw) and
            packet.get("corpusSha256") == pilot.digest(corpus) and packet.get("caseIds") == [row["id"] for row in cases] and
            type(packet.get("limits")) is dict and type(packet.get("policy")) is dict and
            packet["policy"].get("version") == "context-prefix-search-and-ledger@1", "STUDY_TOOL_INPUT_MISMATCH")


def freeze(plan_path, directory):
    specification, raw_plan = plan(plan_path)
    data_raw = bounded(directory / "evaluator/data-manifest.json", 131072)
    data = strict.response_json(data_raw)
    require(data["version"] == VERSION and data["designSha256"] == pilot.digest(pilot.encode(design(specification))), "STUDY_DESIGN_CHANGED")
    frozen_inputs = verified_artifacts(directory, data)
    require(data["sourceCode"] == code_pins(), "STUDY_CODE_MISMATCH")
    outputs = {"evaluator/frozen-plan.json": raw_plan}
    tool_packets = specification.get("toolPackets", {})
    require(type(tool_packets) is dict and set(tool_packets) <= set(DATASETS), "STUDY_TOOL_PACKET_INVALID")
    if any(row["toolPacket"] for row in specification["conditions"]):
        require(set(tool_packets) == set(DATASETS) and specification.get("toolSources"), "STUDY_TOOL_PINS_REQUIRED")
    tool_artifacts = {}
    for name, reference in tool_packets.items():
        destination = f"datasets/{name}/tool_packet.json"
        raw = pinned(reference, 256000)
        verify_tool_packet(raw, frozen_inputs[data["datasets"][name]["input"]])
        tool_artifacts[destination] = {"bytes": len(raw), "sha256": pilot.digest(raw)}
        if source_path(reference["path"]).resolve() != (directory / destination).resolve():
            outputs[destination] = raw
    source_code = code_pins(specification.get("toolSources", ()))
    manifest = {**data, "sourceCode": source_code, "dataManifestSha256": pilot.digest(data_raw),
                "conditions": specification["conditions"], "attempts": specification["attempts"],
                "toolPacketDatasets": sorted(tool_packets),
                "artifacts": {**data["artifacts"], **tool_artifacts, **{name: {"bytes": len(raw), "sha256": pilot.digest(raw)} for name, raw in outputs.items()}}}
    outputs["evaluator/manifest.json"] = pilot.encode(manifest)
    write_artifacts(directory, outputs)
    return {"status": "frozen", "manifestSha256": pilot.digest(outputs["evaluator/manifest.json"]), "plannedAttempts": len(specification["attempts"])}


def load_bundle(directory, expected_manifest):
    raw = bounded(directory / "evaluator/manifest.json", 131072)
    require(pilot.digest(raw) == expected_manifest, "STUDY_MANIFEST_MISMATCH")
    manifest = strict.response_json(raw)
    require(manifest["version"] == VERSION, "STUDY_VERSION_INVALID")
    artifacts = verified_artifacts(directory, manifest)
    data_raw = bounded(directory / "evaluator/data-manifest.json", 131072)
    require(pilot.digest(data_raw) == manifest["dataManifestSha256"], "STUDY_DATA_MANIFEST_MISMATCH")
    specification = strict.response_json(artifacts["evaluator/frozen-plan.json"])
    require(manifest["conditions"] == specification["conditions"] and manifest["attempts"] == specification["attempts"] and
            manifest["designSha256"] == pilot.digest(pilot.encode(design(specification))), "STUDY_FROZEN_PLAN_MISMATCH")
    for condition in manifest["conditions"]:
        for field, suffix in (("promptFile", ""), ("stage1PromptFile", "-stage1")):
            if field in condition:
                raw_prompt = artifacts[f"prompts/{condition['id']}{suffix}.txt"]
                reference = condition[field]
                require(len(raw_prompt) == reference["bytes"] and pilot.digest(raw_prompt) == reference["sha256"], "STUDY_PROMPT_MISMATCH")
    datasets = {}
    for name, description in manifest["datasets"].items():
        inputs, gold = (strict.response_json(artifacts[description[field]]) for field in ("input", "gold"))
        require(type(inputs) is list and type(gold) is list and len(inputs) == len(gold) == description["cases"] > 0, "STUDY_DATASET_INVALID")
        cases = {row["id"]: row for row in inputs}
        require(len(cases) == len(inputs) and len({row["id"] for row in gold}) == len(gold) and
                set(cases) == {row["id"] for row in gold}, "STUDY_DATASET_INVALID")
        for row in inputs:
            require(set(row) == {"id", "citationContext", "citedPassage"} and re.fullmatch(r"case_[0-9a-f]{12}", row["id"]) and
                    all(type(value) is str for value in row.values()), "STUDY_REVIEWER_LEAKAGE")
        for row in gold:
            case = cases[row["id"]]
            require(row["label"] in ("Correct", "Incorrect") and row["family"] in description["families"] and
                    row["sourceScope"] == SOURCE_SCOPE and row["contextSha256"] == pilot.digest(case["citationContext"].encode()) and
                    row["passageSha256"] == pilot.digest(case["citedPassage"].encode()), "STUDY_GOLD_BINDING_INVALID")
        require(strict.response_json(artifacts[description["schema"]]) == pilot.schema(len(inputs)), "STUDY_OUTPUT_SCHEMA_MISMATCH")
        for field, keys in (("evidenceInput", ("id", "citedPassage")), ("claimInput", ("id", "citationContext"))):
            require(strict.response_json(artifacts[description[field]]) == [{key: row[key] for key in keys} for row in inputs], "STUDY_STAGE_INPUT_MISMATCH")
        datasets[name] = (inputs, gold)
        require(len({(row["family"], row["qasaId"]) for row in gold}) == len(gold), "STUDY_SIBLING_PAIR_IN_PACKET")
        if name in manifest["toolPacketDatasets"]:
            verify_tool_packet(artifacts[f"datasets/{name}/tool_packet.json"], artifacts[description["input"]])
    require(set(datasets) == set(DATASETS), "STUDY_DATASETS_INVALID")
    development_families = {row["family"] for name in ("dev_a", "dev_b") for row in datasets[name][1]}
    require(not development_families.intersection(row["family"] for row in datasets["validation"][1]), "STUDY_FAMILY_SPLIT_LEAKAGE")
    return manifest, datasets


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    candidate = sub.add_parser("inventory")
    candidate.add_argument("--pilot-dir", type=Path, default=PILOT_DIR)
    candidate.add_argument("--output", type=Path, default=OUT / "evaluator/family-inventory.json")
    for command in ("prepare", "freeze"):
        action = sub.add_parser(command)
        action.add_argument("--plan", type=Path, required=True)
        action.add_argument("--directory", type=Path, default=OUT)
        if command == "prepare":
            action.add_argument("--pilot-dir", type=Path, default=PILOT_DIR)
    verify = sub.add_parser("verify")
    verify.add_argument("--directory", type=Path, default=OUT)
    verify.add_argument("--manifest-sha256", required=True)
    args = parser.parse_args()
    if args.command == "inventory":
        report = inventory(*source_rows(sources(args.pilot_dir)))
        raw = pilot.encode(report)
        exclusive(args.output, raw)
        # Only compact identity metadata is emitted, never broad upstream JSON.
        for row in report["families"]:
            print(json.dumps(row, ensure_ascii=False))
    elif args.command == "prepare":
        print(json.dumps(prepare(args.plan, args.pilot_dir, args.directory)))
    elif args.command == "freeze":
        print(json.dumps(freeze(args.plan, args.directory)))
    else:
        manifest, datasets = load_bundle(args.directory, args.manifest_sha256)
        print(json.dumps({"status": "verified", "datasets": {name: len(inputs) for name, (inputs, _gold) in datasets.items()},
                          "plannedAttempts": len(manifest["attempts"])}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "error", "code": str(error) if isinstance(error, pilot.PreparationError) else "STUDY_DATA_FAILED"}), file=sys.stderr)
        sys.exit(1)
