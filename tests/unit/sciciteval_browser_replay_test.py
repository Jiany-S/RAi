"""Integrity failures in the public recorded-response replay; no model/network calls."""
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('browser_replay', REPO / 'scripts/replay-sciciteval-browser.py')
replay = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(replay)


class RecordedBrowserReplayTests(unittest.TestCase):
    def copy_bundle(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        target = Path(temporary.name) / 'bundle'
        shutil.copytree(replay.DEFAULT_BUNDLE, target, ignore=shutil.ignore_patterns('__pycache__'))
        return target

    def test_recorded_reply_counts_reproduce_without_inference(self):
        result = replay.replay()
        self.assertEqual((result['pairs'], result['countedFirstReplies'], result['excludedFirstReplies']), (59, 118, 2))
        self.assertEqual(result['labelAgreement']['generic']['numerator'], 48)
        self.assertEqual(result['labelAgreement']['rai']['numerator'], 47)
        self.assertFalse(result['later11Included'])
        self.assertIsNone(result['actualTokens'])
        expected = json.loads((replay.DEFAULT_BUNDLE / 'expected.json').read_text(encoding='utf-8'))
        self.assertIsNone(expected['conditions']['generic']['exactQuoteRate'])
        self.assertIsNone(expected['conditions']['rai']['exactQuoteRate'])
        self.assertNotIn('jointSchemaQuoteLabelAgreement', expected['bootstrap']['metrics'])

    def test_changed_response_bytes_are_rejected_even_if_json_still_parses(self):
        root = self.copy_bundle()
        path = root / 'archive/original30/responses/01-generic.txt'
        path.write_bytes(path.read_bytes() + b'\n')
        with self.assertRaisesRegex(replay.ReplayError, 'artifact hash mismatch'):
            replay.replay(root)

    def test_changed_input_whitespace_is_rejected(self):
        root = self.copy_bundle()
        path = root / 'archive/original30/cases/01/case.json'
        path.write_bytes(path.read_bytes() + b' ')
        with self.assertRaisesRegex(replay.ReplayError, 'artifact hash mismatch'):
            replay.replay(root)

    def test_missing_first_reply_is_not_silently_removed(self):
        root = self.copy_bundle()
        (root / 'archive/extra15/responses/01-rai.txt').unlink()
        with self.assertRaisesRegex(replay.ReplayError, 'missing or extra archived artifact'):
            replay.replay(root)

    def test_post_result_pair_exclusion_cannot_shift_to_another_case(self):
        root = self.copy_bundle()
        path = root / 'index.json'
        index = json.loads(path.read_text(encoding='utf-8'))
        index['batches'][2]['excludedOrdinals'] = [6]
        path.write_text(json.dumps(index), encoding='utf-8')
        with self.assertRaisesRegex(replay.ReplayError, 'paired exclusion or batch inventory changed'):
            replay.replay(root)

    def test_capture_receipt_cannot_count_only_one_arm_of_excluded_pair(self):
        root = self.copy_bundle()
        path = root / 'capture-receipts.json'
        receipts = json.loads(path.read_text(encoding='utf-8'))
        next(r for r in receipts if r['batch'] == 'extension15' and r['attempt'] == '07-rai')['counted'] = True
        path.write_text(json.dumps(receipts), encoding='utf-8')
        with self.assertRaisesRegex(replay.ReplayError, 'counted capture receipt mismatch'):
            replay.replay(root)


if __name__ == '__main__':
    unittest.main()
