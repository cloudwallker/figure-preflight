import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "rank_findings.py"


class RankFindingsTest(unittest.TestCase):
    def test_select_object_before_limiting_but_after_validation(self):
        rows = [dict(objectId=k, ruleId="SMALL_TEXT", thresholdPt=6, actualPt=v)
                for k, v in [("axis", 5), ("title", 1), ("axis", 4)]]
        out = self.run_report(rows, "--object-id", "axis", "--top", "1")
        self.assertEqual([r["actual_pt"] for r in json.loads(out.stdout)], [4])
        rows[1]["actualPt"] = -1
        self.assertEqual(self.run_report(rows, "--object-id", "axis").returncode, 2)

    def run_report(self, findings, *args):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            path.write_text(json.dumps({"schemaVersion": 1, "findings": findings}), encoding="utf-8")
            return subprocess.run([sys.executable, str(SCRIPT), str(path), *args], capture_output=True, text=True)

    def test_rank_within_selected_rule_and_validate_before_filtering(self):
        rows = [
            {"objectId": "line", "ruleId": "THIN_STROKE", "actualPt": 0, "thresholdPt": 1},
            {"objectId": "label", "ruleId": "SMALL_TEXT", "actualPt": 3, "thresholdPt": 4},
            {"objectId": "title", "ruleId": "SMALL_TEXT", "actualPt": 2, "thresholdPt": 4},
        ]
        result = self.run_report(rows, "--top", "1", "--rule", "SMALL_TEXT")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([r["object"] for r in json.loads(result.stdout)], ["title"])
        self.assertEqual(self.run_report(rows, "--top", "0").returncode, 2)
        rows[0]["thresholdPt"] = -1
        self.assertEqual(self.run_report(rows, "--rule", "SMALL_TEXT").returncode, 2)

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

    def test_top_uses_full_precision_even_when_display_values_tie(self):
        rows = [{"objectId": name, "ruleId": "SMALL_TEXT", "actualPt": pt, "thresholdPt": 6}
                for name, pt in [("a", 5.99999), ("z", 5.99998)]]
        result = self.run_report(rows, "--top", "1")
        self.assertEqual(json.loads(result.stdout)[0]["object"], "z")
