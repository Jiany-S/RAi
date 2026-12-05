"""Offline integrity checks and deterministic rescoring of recorded ChatGPT replies.

No network, account access, provider calls or new inference. Python standard library only.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path, PurePosixPath
import sys

DEFAULT_BUNDLE = Path(__file__).resolve().parents[1] / 'docs/evidence/sciciteval-browser-20261205'
SCORER_SHA256 = 'fcee5191d4630a28e747db36d011ca492bd414f41960aa1ed8d60cbafc178269'
QUOTE_FIELDS = ('claimQuoteValid', 'evidenceQuoteValid', 'quoteValid', 'quoteErrorsAmongAssessed',
                'jointSchemaQuoteValid', 'exactQuoteRate', 'jointSchemaQuoteLabelAgreement')


class ReplayError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise ReplayError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def local(root, name):
    require(isinstance(name, str) and '\\' not in name, 'unsafe artifact path')
    parts = PurePosixPath(name).parts
    require(parts and not PurePosixPath(name).is_absolute() and
            all(part not in ('.', '..') and ':' not in part for part in parts), 'unsafe artifact path')
    path = root.joinpath(*parts)
    require(path.resolve().is_relative_to(root.resolve()), 'artifact outside bundle')
    cursor = root
    for part in parts:
        cursor /= part
        require(not cursor.is_symlink(), 'symlinked artifact')
    return path


def load(path):
    def unique(pairs):
        value = {}
        for key, child in pairs:
            require(key not in value, 'duplicate JSON key')
            value[key] = child
        return value
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique)


def replay(root=DEFAULT_BUNDLE, bootstrap=False):
    root = Path(root)
    index = load(root / 'index.json')
    require(index['version'] == 'sciciteval-browser-public-export@1', 'unsupported export version')
    require(index['countedPairs'] == 59 and index['paperFamilies'] == 42, 'wrong report denominator')
    require(index['sourceScorerSha256'] == SCORER_SHA256, 'unexpected scorer pin')
    actual_files = {p.relative_to(root).as_posix() for p in (root / 'archive').rglob('*') if p.is_file() and '__pycache__' not in p.parts}
    require(actual_files == set(index['artifacts']), 'missing or extra archived artifact')
    for name, pin in index['artifacts'].items():
        raw = local(root, name).read_bytes()
        require(len(raw) == pin['bytes'] and digest(raw) == pin['sha256'], 'artifact hash mismatch: ' + name)
    scorer_path = root / 'archive/original30/score.py'
    require(digest(scorer_path.read_bytes()) == SCORER_SHA256, 'frozen scorer changed')
    spec = importlib.util.spec_from_file_location('frozen_browser59_scorer', scorer_path)
    scorer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scorer)
    scorer.frozen_bundle()  # Original pre-inference manifest/plan constants as well as export pins.
    receipts = load(root / 'capture-receipts.json')
    receipt_index = {(r['batch'], r['attempt']): r for r in receipts}
    require(len(receipt_index) == len(receipts) == 120, 'capture receipt denominator mismatch')
    require(sum(r['counted'] is True for r in receipts) == 118, 'counted capture receipt mismatch')
    expected_batches = [('original30', 30, 30, []), ('extra15', 15, 15, []), ('extension15', 15, 14, [7])]
    require([(b['name'], b['plannedPairs'], b['countedPairs'], b['excludedOrdinals']) for b in index['batches']] == expected_batches,
            'paired exclusion or batch inventory changed')
    all_records, batch_metrics, all_ids = [], {}, set()
    for batch in index['batches']:
        directory = local(root, batch['directory'])
        manifest_path = local(directory, batch['manifest'])
        require(digest(manifest_path.read_bytes()) == batch['manifestSha256'], 'frozen manifest changed')
        manifest = load(manifest_path)
        for name, pin in manifest['artifacts'].items():
            raw = local(directory, name).read_bytes()
            require(len(raw) == pin['bytes'] and digest(raw) == pin['sha256'], 'frozen input changed: ' + name)
        plan = load(directory / 'attempts-plan.json')
        require(len(plan) == batch['plannedPairs'] * 2, 'planned attempt count changed')
        labels = {row['id']: row for row in load(directory / 'evaluator/gold.json')}
        require(len(labels) == batch['plannedPairs'], 'gold case inventory changed')
        records, keys, pair_ids = [], set(), {}
        for attempt in plan:
            ordinal, arm, name = attempt['ordinal'], attempt['arm'], attempt['attempt']
            require(arm in scorer.ARMS and 1 <= ordinal <= batch['plannedPairs'], 'invalid planned attempt')
            require(name == f'{ordinal:02d}-{arm}' and (ordinal, arm) not in keys, 'duplicate or renamed attempt')
            keys.add((ordinal, arm))
            case = load(local(directory, attempt['input']))[0]
            require(case['id'] == attempt['id'], 'case identity mismatch')
            require(ordinal not in pair_ids or pair_ids[ordinal] == case['id'], 'mismatched pair inputs')
            pair_ids[ordinal] = case['id']
            label = labels[case['id']]
            require(label['contextSha256'] == digest(case['citationContext'].encode()) and
                    label['passageSha256'] == digest(case['citedPassage'].encode()), 'source/gold hash mismatch')
            raw = (directory / 'responses' / (name + '.txt')).read_bytes()
            receipt = receipt_index[(batch['name'], name)]
            counted = ordinal not in batch['excludedOrdinals']
            require(receipt['counted'] is counted and receipt['responseSha256'] == digest(raw) and
                    receipt['responseBytes'] == len(raw), 'response/capture receipt mismatch')
            require(receipt['mode'] == 'Chat' and receipt['effort'] == 'High', 'observed UI settings mismatch')
            record, _ = scorer.score_attempt(raw, case, label, attempt)
            if counted:
                record['attempt'] = batch['name'] + '/' + name
                records.append(record)
        require(len(records) == batch['countedPairs'] * 2, 'counted batch denominator mismatch')
        require(not all_ids.intersection(pair_ids.values()), 'cross-batch case overlap')
        all_ids.update(pair_ids.values())
        all_records.extend(records)
        batch_metrics[batch['name']] = {arm: scorer.summarize([r for r in records if r['arm'] == arm]) for arm in scorer.ARMS}
    require(len(all_records) == 118 and len({r['attempt'] for r in all_records}) == 118, 'combined attempt inventory mismatch')
    require(len({r['id'] for r in all_records}) == 59 and len({r['family'] for r in all_records}) == 42, 'combined case/family inventory mismatch')
    conditions = {arm: scorer.summarize([r for r in all_records if r['arm'] == arm]) for arm in scorer.ARMS}
    for condition in conditions.values():
        for key in QUOTE_FIELDS:
            condition[key] = None  # Do not pool different capture representations.
    paired = scorer.discordance(all_records)
    expected = load(root / 'expected.json')
    require(expected['pairs'] == 59 and expected['paperFamilies'] == 42, 'expected denominator mismatch')
    require(conditions == expected['conditions'], 'combined metric mismatch')
    require(batch_metrics == expected['batchMetrics'], 'batch metric mismatch')
    require(paired == expected['paired'], 'paired decision mismatch')
    if bootstrap:
        recomputed = scorer.bootstrap(all_records)
        # Original innerText and later textContent captures cannot support a pooled quote score.
        recomputed['metrics'].pop('jointSchemaQuoteLabelAgreement', None)
        require(recomputed == expected['bootstrap'], 'paper-family bootstrap mismatch')
    return {'status': 'verified', 'kind': 'offline recorded-response replay, no new inference',
            'pairs': 59, 'paperFamilies': 42, 'archivedFirstReplies': 120, 'countedFirstReplies': 118,
            'excludedFirstReplies': 2, 'later11Included': False,
            'labelAgreement': {arm: condition['accuracy'] for arm, condition in conditions.items()},
            'errorRecall': {arm: condition['recall'] for arm, condition in conditions.items()},
            'batchMetricsVerified': True, 'bootstrapRecomputed': bootstrap,
            'actualTokens': None, 'actualHttpRequests': None, 'internalProviderRounds': None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundle', type=Path, default=DEFAULT_BUNDLE)
    parser.add_argument('--bootstrap', action='store_true', help='also reproduce 10,000 paired paper-family draws')
    args = parser.parse_args()
    try:
        result = replay(args.bundle, args.bootstrap)
    except (ReplayError, OSError, ValueError, KeyError, TypeError) as error:
        print('Recorded-response verification failed: ' + str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, allow_nan=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
