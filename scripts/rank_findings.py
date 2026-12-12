"""Rank measured typography and stroke findings by the percentage below their own threshold. Each item retains the SVG object and rule IDs so it can be located in the viewer."""
import argparse
import json
from pathlib import Path
import math
import heapq


def measured(data, rule, object_id):
    if not isinstance(data, dict) or type(data.get("schemaVersion")) is not int or data["schemaVersion"] != 1:
        raise ValueError("unsupported figure report")
    if not isinstance(data.get("findings"), list):
        raise ValueError("findings must be an array")
    for finding in data["findings"]:
        if not isinstance(finding, dict):
            raise ValueError("each finding must be an object")
        actual, threshold = finding.get("actualPt"), finding.get("thresholdPt")
        if actual is None or threshold is None:
            continue
        if not all(type(v) in (int, float) and math.isfinite(v) for v in (actual, threshold)) or threshold <= 0 or actual < 0:
            raise ValueError("invalid point measurement")
        if not all(isinstance(finding.get(key), str) and finding[key] for key in ("objectId", "ruleId")):
            raise ValueError("measured findings require objectId and ruleId strings")
        if rule and finding["ruleId"] != rule:
            continue
        if object_id is not None and finding["objectId"] != object_id:
            continue
        yield {"object": finding["objectId"], "rule": finding["ruleId"],
                     "actual_pt": actual, "threshold_pt": threshold,
                     "shortfall_percent": 100 * (max(0, threshold - actual) / threshold)}


def summarize(data, rule=None, top=None, object_id=None):
    def rank(row):
        return -row["shortfall_percent"], row["object"], row["rule"]

    stream = measured(data, rule, object_id)
    rows = sorted(stream, key=rank) if top is None else heapq.nsmallest(top, stream, key=rank)
    for row in rows:
        row["shortfall_percent"] = round(row["shortfall_percent"], 3)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="path to the saved input file")
    parser.add_argument("--rule", choices=("SMALL_TEXT", "THIN_STROKE"), help="rank only the selected rule")
    parser.add_argument("--top", type=int, help="show the first N matches after sorting")
    parser.add_argument("--object-id", help="exact SVG object ID")
    args = parser.parse_args()
    if args.object_id is not None and not args.object_id.strip():
        parser.error("--object-id cannot be blank")
    if args.top is not None and args.top <= 0:
        parser.error("--top must be positive")
    try:
        with args.input.open(encoding="utf-8-sig") as source:
            data = json.load(source)
        result = summarize(data, args.rule, args.top, args.object_id)
    except (OSError, ValueError, OverflowError) as exc:
        parser.exit(2, f"Invalid input: {exc}\n")
    print(json.dumps(result, ensure_ascii=True, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
