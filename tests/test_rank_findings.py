import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "rank_findings.py"


class RankFindingsTest(unittest.TestCase):
    def run_report(self, findings):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            path.write_text(json.dumps({"schemaVersion": 1, "findings": findings}), encoding="utf-8")
            return subprocess.run([sys.executable, str(SCRIPT), str(path)], capture_output=True, text=True)

    def test_rejects_invalid_findings_without_partial_output(self):
        for findings in ({}, [None], [7], [{"actualPt": 2, "thresholdPt": 5, "ruleId": "SMALL_TEXT"}]):
            with self.subTest(findings=findings):
                result = self.run_report(findings)
                self.assertEqual(result.returncode, 2)
                self.assertIn("Invalid input", result.stderr)
                self.assertNotIn("Traceback", result.stderr)
                self.assertEqual(result.stdout, "")

    def test_ranks_measurements_and_skips_unmeasured_rows(self):
        result = self.run_report([{}, {"objectId": "a", "ruleId": "SMALL_TEXT", "actualPt": 2, "thresholdPt": 4},
                                  {"objectId": "b", "ruleId": "THIN_STROKE", "actualPt": 0, "thresholdPt": 1e308}])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([(r["object"], r["shortfall_percent"]) for r in json.loads(result.stdout)],
                         [("b", 100.0), ("a", 50.0)])
